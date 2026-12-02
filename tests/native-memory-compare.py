import argparse
import ctypes
import ctypes.wintypes as wt
import http.server
import json
import os
from pathlib import Path
import queue
import statistics
import subprocess
import tempfile
import threading
import time
import uuid

ROOT = Path(__file__).resolve().parents[1]
MIB = 1024 * 1024
PROMPT = 'Reply with the memory fixture response.'
ANSWER = 'Rune memory fixture response. 中文流式回复正常。'


class MockModel(http.server.BaseHTTPRequestHandler):
    requests = []

    def log_message(self, *_):
        pass

    def do_POST(self):
        length = int(self.headers.get('Content-Length', '0'))
        body = json.loads(self.rfile.read(length))
        type(self).requests.append(body)
        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream')
        self.end_headers()
        model = body.get('model', 'fixture-model')
        for part in [ANSWER[i:i+3] for i in range(0, len(ANSWER), 3)]:
            chunk = {'id': 'chatcmpl-fixture', 'object': 'chat.completion.chunk', 'created': int(time.time()), 'model': model,
                     'choices': [{'index': 0, 'delta': {'content': part}, 'finish_reason': None}]}
            self.wfile.write(('data: ' + json.dumps(chunk) + '\n\n').encode())
            self.wfile.flush()
            time.sleep(0.08)
        final = {'id': 'chatcmpl-fixture', 'object': 'chat.completion.chunk', 'created': int(time.time()), 'model': model,
                 'choices': [{'index': 0, 'delta': {}, 'finish_reason': 'stop'}],
                 'usage': {'prompt_tokens': 20, 'completion_tokens': 20, 'total_tokens': 40}}
        self.wfile.write(('data: ' + json.dumps(final) + '\n\ndata: [DONE]\n\n').encode())
        self.wfile.flush()


def fixture(directory, project, port, history=False):
    directory.mkdir(parents=True)
    (directory / 'settings.json').write_text(json.dumps({'packages': [], 'defaultProvider': 'memory-fixture', 'defaultModel': 'fixture-model', 'enabledModels': ['memory-fixture/*']}))
    (directory / 'models.json').write_text(json.dumps({'providers': {'memory-fixture': {
        'baseUrl': f'http://127.0.0.1:{port}/v1', 'api': 'openai-completions', 'apiKey': 'local-fixture-key',
        'models': [{'id': 'fixture-model', 'name': 'Memory fixture', 'reasoning': False, 'input': ['text'], 'contextWindow': 128000, 'maxTokens': 4096}],
    }}}))
    if not history:
        return None
    session = str(uuid.uuid4())
    now = '2026-01-01T00:00:00.000Z'
    entries = [{'type': 'session', 'version': 3, 'id': session, 'cwd': str(project), 'timestamp': now},
               {'type': 'model_change', 'id': 'model', 'parentId': None, 'timestamp': now, 'provider': 'memory-fixture', 'modelId': 'fixture-model'}]
    parent = 'model'
    for i in range(160):
        entry_id = f'entry-{i}'
        content = f'Memory comparison history {i}.\n' + ('A deterministic paragraph for native and Electron comparison.\n' * 12)
        message = {'role': 'user' if i % 2 == 0 else 'assistant', 'content': [{'type': 'text', 'text': content}], 'timestamp': 1767225600000 + i}
        if i % 2:
            message.update(api='openai-completions', provider='memory-fixture', model='fixture-model', stopReason='stop', usage={'input': 10, 'output': 10, 'totalTokens': 20, 'cacheRead': 0, 'cacheWrite': 0, 'cost': {'input': 0, 'output': 0, 'cacheRead': 0, 'cacheWrite': 0, 'total': 0}})
        entries.append({'type': 'message', 'id': entry_id, 'parentId': parent, 'timestamp': now, 'message': message})
        parent = entry_id
    folder = directory / 'sessions' / 'memory-fixture'
    folder.mkdir(parents=True)
    (folder / 'history.jsonl').write_text(''.join(json.dumps(entry) + '\n' for entry in entries), encoding='utf8')
    return session


def cleanup_test_program(process):
    if process.poll() is None or not isinstance(process.args,(list,tuple)) or not process.args:
        return
    program=Path(process.args[0]);temporary=Path(tempfile.gettempdir()).resolve()
    if program.is_symlink() or program.parent.is_symlink():return
    parent=program.parent.resolve()
    if parent.parent!=temporary or not parent.name.startswith("pi-native-") or program.name.casefold() not in ("rust-pi.exe","rust pi.exe"):
        return
    for path in [program,*parent.glob("*.dll")]:
        if path.is_symlink():continue
        path.unlink(missing_ok=True)


def close_window(process):
    try:
        _close_window(process)
    finally:
        cleanup_test_program(process)


def _close_window(process):
    if process.poll() is not None:
        return
    user = ctypes.WinDLL('user32', use_last_error=True)
    callback_type = ctypes.WINFUNCTYPE(wt.BOOL, wt.HWND, wt.LPARAM)
    user.GetWindowThreadProcessId.argtypes = [wt.HWND, ctypes.POINTER(wt.DWORD)]
    user.PostMessageW.argtypes = [wt.HWND, wt.UINT, wt.WPARAM, wt.LPARAM]
    user.GetClassNameW.argtypes=[wt.HWND,wt.LPWSTR,ctypes.c_int]
    trays=[]
    @callback_type
    def find_tray(hwnd,_):
        pid=wt.DWORD();user.GetWindowThreadProcessId(hwnd,ctypes.byref(pid));kind=ctypes.create_unicode_buffer(128)
        if pid.value==process.pid:
            user.GetClassNameW(hwnd,kind,128)
            if kind.value=='pi-desktop-native-tray':trays.append(hwnd)
        return True
    user.EnumWindows(find_tray,0)
    if trays:
        user.PostMessageW(trays[0],0x8000+71,0,0x401)
        script=f'''Add-Type -AssemblyName UIAutomationClient; Add-Type -AssemblyName UIAutomationTypes; $end=[DateTime]::UtcNow.AddSeconds(8); do {{$roots=[System.Windows.Automation.AutomationElement]::RootElement.FindAll([System.Windows.Automation.TreeScope]::Children,[System.Windows.Automation.Condition]::TrueCondition); foreach($root in $roots) {{if($root.Current.ProcessId -ne {process.pid} -or $root.Current.Name -notin @('Pi Desktop','pi-desktop')){{continue}}; foreach($button in $root.FindAll([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.Condition]::TrueCondition)){{if($button.Current.Name -in @('退出','結束','Quit') -and !$button.Current.IsOffscreen){{$button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke();exit 0}}}}}};Start-Sleep -Milliseconds 100}}while([DateTime]::UtcNow -lt $end);exit 1'''
        result=subprocess.run(['powershell.exe','-NoProfile','-MTA','-Command',script],capture_output=True,timeout=12)
        if result.returncode==0:
            try:process.wait(timeout=25);return
            except subprocess.TimeoutExpired:pass

    @callback_type
    def callback(hwnd, _):
        pid = wt.DWORD()
        user.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        if pid.value == process.pid:
            user.PostMessageW(hwnd, 0x0010, 0, 0)
        return True
    user.EnumWindows(callback, 0)
    try:
        process.wait(timeout=25)
    except subprocess.TimeoutExpired:
        subprocess.run(['taskkill.exe', '/PID', str(process.pid), '/T', '/F'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        process.wait(timeout=10)


def position_native_window(process):
    user=ctypes.WinDLL("user32",use_last_error=True)
    user.SetThreadDpiAwarenessContext.argtypes=[wt.HANDLE];user.SetThreadDpiAwarenessContext.restype=wt.HANDLE;user.SetThreadDpiAwarenessContext(wt.HANDLE(-4))
    user.GetWindowThreadProcessId.argtypes=[wt.HWND,ctypes.POINTER(wt.DWORD)];user.GetClientRect.argtypes=[wt.HWND,ctypes.POINTER(wt.RECT)];user.IsWindowVisible.argtypes=[wt.HWND]
    user.SetWindowPos.argtypes=[wt.HWND,wt.HWND,ctypes.c_int,ctypes.c_int,ctypes.c_int,ctypes.c_int,wt.UINT];user.SetForegroundWindow.argtypes=[wt.HWND]
    found=[]
    @ctypes.WINFUNCTYPE(wt.BOOL,wt.HWND,wt.LPARAM)
    def each(hwnd,_):
        pid=wt.DWORD();user.GetWindowThreadProcessId(hwnd,ctypes.byref(pid));rect=wt.RECT()
        if pid.value==process.pid and user.IsWindowVisible(hwnd) and user.GetClientRect(hwnd,ctypes.byref(rect)) and rect.right>600:found.append(hwnd)
        return True
    deadline=time.monotonic()+20
    while not found:
        user.EnumWindows(each,0)
        if found:break
        if process.poll() is not None or time.monotonic()>=deadline:raise RuntimeError("Native window unavailable for positioning")
        time.sleep(.08)
    if not user.SetWindowPos(found[0],None,8,8,0,0,0x0041):raise ctypes.WinError(ctypes.get_last_error())
    user.SetForegroundWindow(found[0]);time.sleep(.15)

def capture_native(process, path):
    from PIL import Image
    user = ctypes.WinDLL('user32', use_last_error=True)
    gdi = ctypes.WinDLL('gdi32', use_last_error=True)
    user.SetThreadDpiAwarenessContext.argtypes = [wt.HANDLE]
    user.SetThreadDpiAwarenessContext.restype = wt.HANDLE
    user.SetThreadDpiAwarenessContext(wt.HANDLE(-4))
    user.GetWindowThreadProcessId.argtypes = [wt.HWND, ctypes.POINTER(wt.DWORD)]
    user.GetClientRect.argtypes = [wt.HWND, ctypes.POINTER(wt.RECT)]
    user.IsWindowVisible.argtypes = [wt.HWND]
    user.IsIconic.argtypes=[wt.HWND]
    user.ShowWindow.argtypes=[wt.HWND,ctypes.c_int]
    user.GetWindowTextW.argtypes=[wt.HWND,wt.LPWSTR,ctypes.c_int]
    user.GetDC.argtypes = [wt.HWND]
    user.GetDC.restype = wt.HDC
    user.ReleaseDC.argtypes = [wt.HWND, wt.HDC]
    user.PrintWindow.argtypes = [wt.HWND, wt.HDC, wt.UINT]
    gdi.CreateCompatibleDC.argtypes = [wt.HDC]
    gdi.CreateCompatibleDC.restype = wt.HDC
    gdi.CreateCompatibleBitmap.argtypes = [wt.HDC, ctypes.c_int, ctypes.c_int]
    gdi.CreateCompatibleBitmap.restype = wt.HBITMAP
    gdi.SelectObject.argtypes = [wt.HDC, wt.HANDLE]
    gdi.SelectObject.restype = wt.HANDLE
    gdi.DeleteObject.argtypes = [wt.HANDLE]
    gdi.DeleteDC.argtypes = [wt.HDC]
    gdi.GetDIBits.argtypes = [wt.HDC, wt.HBITMAP, wt.UINT, wt.UINT, ctypes.c_void_p, ctypes.c_void_p, wt.UINT]
    candidates = []
    inspected = []
    @ctypes.WINFUNCTYPE(wt.BOOL, wt.HWND, wt.LPARAM)
    def each(hwnd, _):
        pid = wt.DWORD()
        user.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        rect = wt.RECT()
        if pid.value == process.pid:
            visible=bool(user.IsWindowVisible(hwnd))
            found=bool(user.GetClientRect(hwnd,ctypes.byref(rect)))
            title=ctypes.create_unicode_buffer(256)
            user.GetWindowTextW(hwnd,title,len(title))
            iconic=bool(user.IsIconic(hwnd))
            inspected.append({"visible":visible,"size":[rect.right,rect.bottom],"rect":found,"title":title.value,"minimized":iconic})
            if iconic:
                user.ShowWindow(hwnd,9)
            if visible and found and rect.right>600:
                candidates.append((hwnd,rect.right,rect.bottom))
        return True
    deadline=time.monotonic()+3
    while True:
        candidates.clear()
        inspected.clear()
        user.EnumWindows(each,0)
        if candidates or process.poll() is not None or time.monotonic()>=deadline:
            break
        time.sleep(0.1)
    if not candidates:
        raise RuntimeError(f'Native window not available for capture: pid={process.pid}, exit={process.poll()}, windows={inspected}')
    hwnd, width, height = candidates[0]
    screen = user.GetDC(hwnd)
    dc = gdi.CreateCompatibleDC(screen)
    bitmap = gdi.CreateCompatibleBitmap(screen, width, height)
    previous = gdi.SelectObject(dc, bitmap)
    try:
        if not user.PrintWindow(hwnd, dc, 3):
            raise ctypes.WinError(ctypes.get_last_error())
        class Header(ctypes.Structure):
            _fields_ = [('size', wt.DWORD), ('width', wt.LONG), ('height', wt.LONG), ('planes', wt.WORD), ('bits', wt.WORD), ('compression', wt.DWORD), ('imageSize', wt.DWORD), ('x', wt.LONG), ('y', wt.LONG), ('colors', wt.DWORD), ('important', wt.DWORD)]
        header = Header(size=40, width=width, height=-height, planes=1, bits=32)
        pixels = ctypes.create_string_buffer(width * height * 4)
        if gdi.GetDIBits(dc, bitmap, 0, height, pixels, ctypes.byref(header), 0) != height:
            raise RuntimeError('Native window capture failed')
        image = Image.frombytes('RGB', (width, height), pixels.raw, 'raw', 'BGRX')
        if image.getbbox() is None:
            raise RuntimeError('Native window capture is blank')
        image.save(path)
    finally:
        gdi.SelectObject(dc, previous)
        gdi.DeleteObject(bitmap)
        gdi.DeleteDC(dc)
        user.ReleaseDC(hwnd, screen)


def sample(pids, samples=9):
    expression = '& ./scripts/measure-native-memory.ps1 -RootIds @(' + ','.join(map(str, pids)) + f') -Samples {samples} -IntervalSeconds 1'
    result = subprocess.run(['powershell.exe', '-NoProfile', '-Command', expression], cwd=ROOT, capture_output=True, timeout=samples*5+20)
    if result.returncode:
        raise RuntimeError(result.stderr.decode('utf8', errors='replace'))
    return json.loads(result.stdout.decode('utf-8-sig'))


class Electron:
    def __init__(self, env, directory):
        self.messages = queue.Queue()
        self.command_file = directory / "electron-command.json"
        self.command_file.unlink(missing_ok=True)
        env = dict(env, PI_COMPARE_COMMAND_FILE=str(self.command_file))
        self.process = subprocess.Popen([str(ROOT / 'node_modules/electron/dist/electron.exe'), str(ROOT / 'tests/native-electron-driver.cjs'), '--user-data-dir=' + str(directory / 'electron-profile')], cwd=ROOT, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=open(directory / 'electron.log', 'w'), text=True, encoding='utf8')
        def read():
            for line in self.process.stdout:
                if line.startswith('PI_COMPARE '):
                    self.messages.put(json.loads(line[11:]))
        threading.Thread(target=read, daemon=True).start()
        ready = self.messages.get(timeout=40)
        if not ready.get('ready'):
            raise RuntimeError(ready)

    def command(self, kind, **args):
        request_id = str(uuid.uuid4())
        temporary = self.command_file.with_suffix(".tmp")
        temporary.write_text(json.dumps({"type": kind, "id": request_id, **args}), encoding="utf8")
        deadline = time.monotonic() + 2
        while True:
            try:
                temporary.replace(self.command_file)
                break
            except PermissionError:
                if time.monotonic() >= deadline:
                    raise
                time.sleep(0.02)
        if kind == 'quit':
            return
        while True:
            reply = self.messages.get(timeout=30)
            if reply.get('id') == request_id:
                if not reply.get('ok'):
                    raise RuntimeError(reply)
                return reply.get('value')

    def close(self):
        if self.process.poll() is None:
            self.command('quit')
            try:
                self.process.wait(timeout=25)
            except subprocess.TimeoutExpired:
                close_window(self.process)


def run(scenario, output, port, binary=None):
    work = Path(tempfile.mkdtemp(prefix='pi-native-compare-'))
    project = work / 'project'
    project.mkdir()
    native_agent = work / 'native-agent'
    electron_agent = work / 'electron-agent'
    native_session = fixture(native_agent, project, port, scenario == 'history')
    electron_session = fixture(electron_agent, project, port, scenario == 'history')
    base = dict(os.environ)
    base.pop('ELECTRON_RUN_AS_NODE', None)
    base.pop('PI_DESKTOP_SMOKE', None)
    base.pop('PI_DESKTOP_SCENARIO', None)
    base.update(PI_OFFLINE='1', PI_TELEMETRY='0', PI_NATIVE_ROOT=str(ROOT), PI_NATIVE_NODE=subprocess.check_output(['where.exe', 'node'], text=True).splitlines()[0], PI_NATIVE_CWD=str(project), PI_NATIVE_THEME='light', NO_PROXY='127.0.0.1,localhost', no_proxy='127.0.0.1,localhost')
    native_env = dict(base, PI_CODING_AGENT_DIR=str(native_agent))
    electron_env = dict(base, PI_CODING_AGENT_DIR=str(electron_agent))
    if native_session:
        native_env['PI_NATIVE_SESSION'] = native_session
        electron_env['PI_NATIVE_SESSION'] = electron_session
    script = work / 'input.json'
    script.write_text(json.dumps({'events': [
        {'t': 8, 'type': 'tap', 'key': 'composer'},
        {'t': 8.2, 'type': 'type', 'text': PROMPT, 'every': 0.002},
        {'t': 8.6, 'type': 'tap', 'key': 'send'},
        {'t': 12, 'type': 'mark', 'name': 'prompt-submitted'},
    ]}))
    if binary:
        native_env.pop("PI_NATIVE_ROOT", None)
        native_env.pop("PI_NATIVE_NODE", None)
    native_args = [str(binary or ROOT / "native/target/release/rust-pi.exe")]
    if scenario == 'chat':
        native_args += ['--window-script', str(script)]
    native_log = output / f'{scenario}-native.log'
    native = subprocess.Popen(native_args, cwd=project, env=native_env, stdout=open(native_log, 'w', encoding='utf8'), stderr=subprocess.STDOUT)
    electron = None
    try:
        electron = Electron(electron_env, work)
        time.sleep(12 if scenario == 'chat' else 5)
        if scenario == 'chat':
            electron.command('prompt', message=PROMPT)
            end = time.monotonic()+30
            while time.monotonic() < end:
                texts=[]
                for agent in [native_agent, electron_agent]:
                    texts.append('\n'.join(p.read_text(encoding='utf8') for p in agent.glob('sessions/**/*.jsonl')))
                if all(ANSWER in text for text in texts):
                    break
                time.sleep(0.2)
            else:
                raise RuntimeError('Both apps must persist the expected model response before memory comparison: '+native_log.read_text(encoding='utf8'))
        if 'rune-script-error' in native_log.read_text(encoding='utf8'):
            raise RuntimeError('Native input script failed')
        status = electron.command('status')
        if scenario == 'history' and 'Memory comparison history' not in status['text']:
            raise RuntimeError('Electron history did not render')
        rows=sample([native.pid, electron.process.pid])
        native_rows=[row for row in rows if row['root']==native.pid]
        if not all(any(d['name'].split('#')[0]=='node' for d in row['detail']) for row in native_rows):
            raise RuntimeError('Native backend is missing from process tree')
        medians={pid:statistics.median(row['privateWorkingSet'] for row in rows if row['root']==pid) for pid in [native.pid,electron.process.pid]}
        new,old=medians[native.pid],medians[electron.process.pid]
        result={'scenario':scenario,'nativeMiB':new/MIB,'electronMiB':old/MIB,'savedMiB':(old-new)/MIB,'savedPercent':100*(old-new)/old,'samples':rows,'workspace':str(work)}
        (output / f'{scenario}.json').write_text(json.dumps(result,indent=2),encoding='utf8')
        capture_native(native, output / f'{scenario}-native.png')
        electron.command('capture',path=str(output / f'{scenario}-electron.png'))
        print(json.dumps({k:v for k,v in result.items() if k not in ['samples','workspace']}),flush=True)
        return result
    finally:
        close_window(native)
        if electron:
            electron.close()


if __name__ == '__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--scenario',choices=['idle','history','chat','all'],default='all')
    parser.add_argument('--output',default=str(ROOT / 'artifacts/native-validation/compare'))
    parser.add_argument("--native-exe",type=lambda value:Path(value).resolve())
    args=parser.parse_args()
    output=Path(args.output).resolve()
    output.mkdir(parents=True,exist_ok=True)
    server=http.server.ThreadingHTTPServer(('127.0.0.1',0),MockModel)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    try:
        for scenario in ['idle','history','chat'] if args.scenario=='all' else [args.scenario]:
            run(scenario,output,server.server_port,args.native_exe)
    finally:
        server.shutdown()
