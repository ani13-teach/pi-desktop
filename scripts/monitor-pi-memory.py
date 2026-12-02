import argparse
import base64
import ctypes
from ctypes import wintypes
from datetime import datetime
import json
import math
import os
from pathlib import Path
import subprocess
import sys
import time
import uuid


# Windows counters separate resident private pages from private committed bytes.
SNAPSHOT = r"""
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$processes = @(Get-CimInstance Win32_Process | ForEach-Object {
    [pscustomobject]@{
        pid = [int]$_.ProcessId; ppid = [int]$_.ParentProcessId
        name = $_.Name; path = $_.ExecutablePath; command = $_.CommandLine
        created = if ($_.CreationDate) { $_.CreationDate.ToFileTimeUtc().ToString() } else { '' }
    }
})
$memory = @(Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | ForEach-Object {
    [pscustomobject]@{
        pid = [int]$_.IDProcess; private_ws = [long]$_.WorkingSetPrivate
        private_commit = [long]$_.PrivateBytes; working_set = [long]$_.WorkingSet
    }
})
[pscustomobject]@{ processes = $processes; memory = $memory } | ConvertTo-Json -Depth 4 -Compress
"""
ENCODED_SNAPSHOT = base64.b64encode(SNAPSHOT.encode('utf-16le')).decode('ascii')
MIB = 1024 * 1024


class MemoryRegion(ctypes.Structure):
    _fields_ = [
        ('BaseAddress', ctypes.c_void_p), ('AllocationBase', ctypes.c_void_p),
        ('AllocationProtect', wintypes.DWORD), ('PartitionId', wintypes.WORD),
        ('RegionSize', ctypes.c_size_t), ('State', wintypes.DWORD),
        ('Protect', wintypes.DWORD), ('Type', wintypes.DWORD),
    ]


class NativeMemory:
    def __init__(self):
        self.kernel = ctypes.WinDLL('kernel32', use_last_error=True)
        self.psapi = ctypes.WinDLL('psapi', use_last_error=True)
        self.kernel.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
        self.kernel.OpenProcess.restype = wintypes.HANDLE
        self.kernel.CloseHandle.argtypes = [wintypes.HANDLE]
        self.kernel.CloseHandle.restype = wintypes.BOOL
        self.kernel.GetProcessTimes.argtypes = [wintypes.HANDLE] + [ctypes.POINTER(wintypes.FILETIME)] * 4
        self.kernel.GetProcessTimes.restype = wintypes.BOOL
        self.kernel.VirtualQueryEx.argtypes = [wintypes.HANDLE, ctypes.c_void_p, ctypes.POINTER(MemoryRegion), ctypes.c_size_t]
        self.kernel.VirtualQueryEx.restype = ctypes.c_size_t
        self.psapi.GetMappedFileNameW.argtypes = [wintypes.HANDLE, ctypes.c_void_p, wintypes.LPWSTR, wintypes.DWORD]
        self.psapi.GetMappedFileNameW.restype = wintypes.DWORD

    def inspect(self, process):
        handle = self.kernel.OpenProcess(0x0400, False, process['pid'])
        if not handle:
            return {'error': f'无法读取进程，Windows 错误 {ctypes.get_last_error()}'}
        try:
            clocks = [wintypes.FILETIME() for _ in range(4)]
            if not self.kernel.GetProcessTimes(handle, *[ctypes.byref(c) for c in clocks]):
                return {'error': f'读取进程身份失败，Windows 错误 {ctypes.get_last_error()}'}
            created = (clocks[0].dwHighDateTime << 32) | clocks[0].dwLowDateTime
            # CIM creation dates retain microseconds; FILETIME retains 100 ns.
            if created // 10 != int(process['created']) // 10:
                return {'error': '进程已退出或 PID 已重用'}
            totals = dict(private=0, private_executable=0, mapped=0, image=0, reserved=0)
            files = {}
            address = 0
            names = {}
            while True:
                region = MemoryRegion()
                read = self.kernel.VirtualQueryEx(handle, address, ctypes.byref(region), ctypes.sizeof(region))
                if not read:
                    error = ctypes.get_last_error()
                    if error != 87:
                        return {'error': f'内存区域读取中断，Windows 错误 {error}'}
                    break
                size = region.RegionSize
                if region.State == 0x2000:
                    totals['reserved'] += size
                elif region.State == 0x1000:
                    if region.Type == 0x20000:
                        totals['private'] += size
                        if region.Protect & 0xF0:
                            totals['private_executable'] += size
                    elif region.Type in (0x40000, 0x1000000):
                        key = 'mapped' if region.Type == 0x40000 else 'image'
                        totals[key] += size
                        if key == 'mapped':
                            allocation = region.AllocationBase or region.BaseAddress
                            if allocation not in names:
                                buffer = ctypes.create_unicode_buffer(32768)
                                length = self.psapi.GetMappedFileNameW(handle, region.BaseAddress, buffer, len(buffer))
                                names[allocation] = buffer.value if length else '未命名映射（共享内存或页文件）'
                            name = names[allocation]
                            files[name] = files.get(name, 0) + size
                next_address = (region.BaseAddress or 0) + size
                if next_address <= address:
                    return {'error': '内存区域地址未前进'}
                address = next_address
            totals['files'] = [dict(path=p, committed=n) for p, n in sorted(files.items(), key=lambda item: item[1], reverse=True)[:3]]
            return totals
        finally:
            self.kernel.CloseHandle(handle)


def snapshot():
    result = subprocess.run(
        ['powershell.exe', '-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', ENCODED_SNAPSHOT],
        capture_output=True, timeout=25, creationflags=subprocess.CREATE_NO_WINDOW,
    )
    if result.returncode:
        error = result.stderr.decode('utf-8', errors='replace').strip()
        raise RuntimeError(f'Windows 进程采样失败：{error}')
    return json.loads(result.stdout.decode('utf-8-sig'))


def identity(process):
    return process['pid'], process['created']


def is_app(process):
    name = process['name'].lower()
    command = (process.get('command') or '').lower()
    return name == 'pi desktop.exe' or (
        name == 'electron.exe' and 'pi-web' in command and '--type=' not in command
    )


def find_roots(processes, root_pid=None):
    if root_pid is not None:
        if root_pid not in processes:
            raise RuntimeError(f'指定的根进程 {root_pid} 已退出')
        return [processes[root_pid]]
    candidates = [p for p in processes.values() if is_app(p)]
    roots = [p for p in candidates if p['ppid'] not in {c['pid'] for c in candidates}
             and '--type=' not in (p.get('command') or '')
             and 'backend.mjs' not in (p.get('command') or '').lower()]
    return roots


def descendants(processes, roots):
    selected = {p['pid']: p for p in roots}
    while True:
        added = {pid: p for pid, p in processes.items() if pid not in selected and p['ppid'] in selected
                 and p['created'] and int(p['created']) >= int(selected[p['ppid']]['created'])}
        if not added:
            return selected
        selected.update(added)


def observer_ids(processes):
    # Exclude the monitor and its launching shell, never the application/backend.
    current = os.getpid()
    excluded = []
    shells = {'bash.exe', 'sh.exe', 'cmd.exe', 'powershell.exe', 'pwsh.exe', 'python.exe', 'python3.exe', 'py.exe'}
    while current in processes:
        process = processes[current]
        if current != os.getpid() and process['name'].lower() not in shells:
            break
        excluded.append(process)
        current = process['ppid']
    return set(descendants(processes, excluded))


def role(process, root_ids):
    command = (process.get('command') or '').lower()
    name = process['name'].lower()
    if process['pid'] in root_ids:
        return '桌面主进程'
    if 'backend.mjs' in command:
        return '业务后台（Node）'
    engine = 'WebView2' if name == 'msedgewebview2.exe' else 'Electron'
    if '--type=gpu-process' in command:
        return f'{engine} GPU'
    if '--type=renderer' in command:
        return '托盘页面' if '--pi-tray-theme=' in command else f'{engine} 页面'
    if '--utility-sub-type=network.' in command:
        return f'{engine} 网络'
    if '--utility-sub-type=storage.' in command:
        return f'{engine} 存储'
    if '--type=utility' in command:
        return f'{engine} 辅助服务'
    if 'crashpad' in command:
        return f'{engine} 崩溃报告'
    if name == 'msedgewebview2.exe':
        return 'WebView2 浏览器'
    if name in {'conhost.exe', 'openconsole.exe'}:
        return '终端宿主'
    if name in {'node.exe', 'python.exe', 'python3.exe', 'uv.exe', 'uvx.exe'}:
        return f'工具/服务（{name}）'
    return f'子进程（{name}）'


def collect(data, roots, retained, native, deep=True):
    processes = {p['pid']: p for p in data['processes']}
    seeds = [p for p in roots if p['pid'] in processes and identity(processes[p['pid']]) == identity(p)]
    seeds += [p for p in processes.values() if identity(p) in retained]
    selected = descendants(processes, seeds)
    excluded = observer_ids(processes)
    selected = {pid: p for pid, p in selected.items() if pid not in excluded}
    memory = {m['pid']: m for m in data['memory'] if m['pid']}
    rows = []
    for pid, process in selected.items():
        row = dict(process, role=role(process, {p['pid'] for p in roots}))
        row['memory'] = memory.get(pid)
        row['regions'] = native.inspect(process) if deep else None
        if row['regions'] and row['regions'].get('error') == '进程已退出或 PID 已重用':
            row['memory'] = None
        rows.append(row)
    return rows, {identity(p) for p in selected.values()}


def mb(value, signed=False):
    return f'{value / MIB:+.1f}' if signed else f'{value / MIB:.1f}'


def render(rows, previous, peaks, total_peak, sequence, elapsed, cost):
    valid = [r for r in rows if r['memory'] is not None]
    totals = {key: sum(r['memory'][key] for r in valid) for key in ('private_ws', 'private_commit', 'working_set')}
    total_peak = max(total_peak, totals['private_ws'])
    print(f'\n[{datetime.now():%Y-%m-%d %H:%M:%S}] 第 {sequence} 次｜已运行 {elapsed:.1f}s｜采样耗时 {cost:.2f}s', flush=True)
    print(f'Pi 进程树：{len(rows)} 个进程，成功读取 {len(valid)} 个；单位 MiB')
    webviews = [r for r in rows if r['name'].lower() == 'msedgewebview2.exe']
    print(f'Pi 子树中的 WebView2：{len(webviews)} 个进程')
    print(f"专用工作集 {mb(totals['private_ws'])}｜专用提交 {mb(totals['private_commit'])}｜总工作集 {mb(totals['working_set'])}｜专用工作集峰值 {mb(total_peak)}")
    print('PID / 父PID  | 类别 | 专用工作集 | 较上次 | 进程峰值 | 专用提交 | 总工作集')
    for row in sorted(rows, key=lambda r: (r['memory'] or {}).get('private_ws', -1), reverse=True):
        memory = row['memory']
        key = identity(row)
        prefix = f"{row['pid']} / {row['ppid']} | {row['role']}"
        if memory is None:
            print(f'{prefix} | 本轮计数器缺失或进程已退出')
            continue
        peaks[key] = max(peaks.get(key, 0), memory['private_ws'])
        delta = mb(memory['private_ws'] - previous[key]['private_ws'], True) if key in previous else '首次'
        print(f"{prefix} | {mb(memory['private_ws'])} | {delta} | {mb(peaks[key])} | {mb(memory['private_commit'])} | {mb(memory['working_set'])}")
    categories = {}
    for row in valid:
        categories[row['role']] = categories.get(row['role'], 0) + row['memory']['private_ws']
    print('按用途汇总（专用工作集）：')
    for category, size in sorted(categories.items(), key=lambda item: item[1], reverse=True):
        share = size / totals['private_ws'] * 100 if totals['private_ws'] else 0
        print(f'  {category}：{mb(size)} MiB（{share:.1f}%）')
    if categories and len(valid) == len(rows):
        largest = max(categories, key=categories.get)
        print(f'当前最大占用：{largest}，{mb(categories[largest])} MiB。')
    elif len(valid) != len(rows):
        print('本轮部分进程计数器缺失，汇总为已读取部分；下轮重新采样。')
    if any(r['regions'] is not None for r in rows):
        print('已提交的地址区域（非实际驻留量；可执行私有区包含在私有区中）：')
        print('PID | 私有区 | 其中可执行 | 文件/共享映射 | 程序/DLL 映像')
        for row in sorted(rows, key=lambda r: r['pid']):
            regions = row['regions']
            if not regions:
                continue
            if 'error' in regions:
                print(f"  {row['pid']} | {regions['error']}")
                continue
            print(f"  {row['pid']} | {mb(regions['private'])} | {mb(regions['private_executable'])} | {mb(regions['mapped'])} | {mb(regions['image'])}")
            for file in regions['files']:
                print(f"    映射：{mb(file['committed'])} MiB  {file['path']}")
    current = {identity(r): r['memory'] for r in valid}
    disappeared = set(previous) - {identity(r) for r in rows}
    if disappeared:
        print('已退出：' + '、'.join(str(key[0]) for key in sorted(disappeared)))
    print('', flush=True)
    return current, total_peak, totals


def positive_seconds(value):
    number = float(value)
    if not math.isfinite(number) or number <= 0:
        raise argparse.ArgumentTypeError('间隔必须是大于 0 的秒数')
    return number


def nonnegative_int(value):
    number = int(value)
    if number < 0:
        raise argparse.ArgumentTypeError('采样次数必须大于或等于 0')
    return number


def downloads_directory():
    shell = ctypes.WinDLL('shell32', use_last_error=True)
    ole = ctypes.WinDLL('ole32', use_last_error=True)
    shell.SHGetKnownFolderPath.argtypes = [ctypes.c_void_p, wintypes.DWORD, wintypes.HANDLE, ctypes.POINTER(ctypes.c_void_p)]
    shell.SHGetKnownFolderPath.restype = ctypes.c_long
    ole.CoTaskMemFree.argtypes = [ctypes.c_void_p]
    ole.CoTaskMemFree.restype = None
    folder_id = ctypes.create_string_buffer(uuid.UUID('374DE290-123F-4565-9164-39C4925E467B').bytes_le)
    pointer = ctypes.c_void_p()
    result = shell.SHGetKnownFolderPath(folder_id, 0, None, ctypes.byref(pointer))
    if result != 0:
        raise OSError(f'读取 Windows 下载目录失败，HRESULT {result:#x}')
    try:
        return Path(ctypes.wstring_at(pointer))
    finally:
        ole.CoTaskMemFree(pointer)


class Tee:
    def __init__(self, console, log):
        self.console = console
        self.log = log

    def write(self, value):
        self.console.write(value)
        self.log.write(value)
        self.log.flush()
        return len(value)

    def flush(self):
        self.console.flush()
        self.log.flush()


def run(args):
    native = NativeMemory()
    roots, retained, previous, peaks = [], set(), {}, {}
    total_peak = 0
    started = time.monotonic()
    deadline = started
    sequence = 0
    print(f'日志：{args.log}', flush=True)
    print(f'每 {args.interval:g} 秒采样一次；Ctrl+C 停止。首轮立即采样。', flush=True)
    print('专用工作集＝进程独占的物理内存；专用提交＝进程申请的私有内存（含已换出的页面）。')
    print('总工作集包含共享页，多个进程相加会重复计入共享页；GPU 行是 CPU 侧进程内存。')
    print('地址区域展示私有分配、文件/共享映射与程序映像；JS 对象、DOM、图片缓存需另采堆数据。')
    print('仅统计 Pi 的进程树，排除监控脚本及启动它的命令行；后台工具进程单独列出。', flush=True)
    try:
        while True:
            time.sleep(max(0, deadline - time.monotonic()))
            sample_start = time.monotonic()
            data = snapshot()
            processes = {p['pid']: p for p in data['processes']}
            if not roots:
                roots = find_roots(processes, args.pid)
                if roots:
                    print('根进程：' + '、'.join(f"{p['pid']}（{p['path'] or p['name']}）" for p in roots), flush=True)
            rows, retained = collect(data, roots, retained, native, not args.no_regions)
            sequence += 1
            previous, total_peak, totals = render(rows, previous, peaks, total_peak, sequence,
                                                  sample_start - started, time.monotonic() - sample_start)
            if not rows:
                print('未发现运行中的 Pi Desktop，继续等待下一次采样。', flush=True)
                roots = []
            if args.samples and sequence >= args.samples:
                break
            deadline += args.interval
            if deadline < time.monotonic():
                deadline += (int((time.monotonic() - deadline) // args.interval) + 1) * args.interval
    except KeyboardInterrupt:
        print(f'\n监控已停止。完成 {sequence} 次采样，专用工作集峰值 {mb(total_peak)} MiB。', flush=True)
    except (OSError, RuntimeError, subprocess.TimeoutExpired, ValueError) as error:
        print(f'采样失败：{error}', file=sys.stderr)
        return 1
    return 0


def main():
    parser = argparse.ArgumentParser(description='Pi Desktop 内存分析：默认每 30 秒采样，按 Ctrl+C 停止，日志保存在下载目录。')
    parser.add_argument('--interval', type=positive_seconds, default=30, metavar='秒', help='采样开始时间间隔，默认 30')
    parser.add_argument('--pid', type=int, help='指定根进程 PID；默认自动查找 Pi Desktop')
    parser.add_argument('--samples', type=nonnegative_int, default=0, help='采样次数，默认 0 表示持续运行')
    parser.add_argument('--no-regions', action='store_true', help='跳过地址区域分析，仅显示进程计数器')
    parser.add_argument('--log', type=Path, help='指定 UTF-8 文本日志；默认在 Windows 下载目录新建带时间的 .log')
    args = parser.parse_args()
    if sys.platform != 'win32' or ctypes.sizeof(ctypes.c_void_p) != 8:
        parser.error('请使用 Windows 64 位 Python 运行')
    try:
        args.log = args.log or downloads_directory() / f'pi-desktop-memory-{datetime.now():%Y%m%d-%H%M%S}-{os.getpid()}.log'
        args.log = args.log.resolve()
        with args.log.open('a', encoding='utf-8', buffering=1) as log:
            stdout, stderr = sys.stdout, sys.stderr
            sys.stdout, sys.stderr = Tee(stdout, log), Tee(stderr, log)
            try:
                return run(args)
            finally:
                sys.stdout, sys.stderr = stdout, stderr
    except OSError as error:
        print(f'日志打开或写入失败：{error}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8', errors='replace')
        sys.stderr.reconfigure(encoding='utf-8', errors='replace')
    sys.exit(main())
