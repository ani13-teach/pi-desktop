import argparse
import ctypes
from ctypes import wintypes
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('resources', ROOT/'tests/native-resource-window.py')
resources = importlib.util.module_from_spec(spec)
spec.loader.exec_module(resources)
user32 = ctypes.WinDLL('user32', use_last_error=True)
user32.SendMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
user32.SendMessageW.restype = ctypes.c_ssize_t
user32.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
user32.GetClassNameW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
user32.GetDlgItem.argtypes = [wintypes.HWND, ctypes.c_int]
user32.GetDlgItem.restype = wintypes.HWND
CALLBACK = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)


def pick_files(process, paths):
    end = time.monotonic()+12
    while time.monotonic() < end:
        dialogs = []
        @CALLBACK
        def find(hwnd, _):
            pid = wintypes.DWORD()
            user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
            name = ctypes.create_unicode_buffer(256)
            user32.GetClassNameW(hwnd, name, 256)
            if pid.value == process.pid and name.value == '#32770' and user32.IsWindowVisible(hwnd):
                dialogs.append(hwnd)
            return True
        user32.EnumWindows(find, 0)
        if dialogs:
            dialog = dialogs[0]
            edits = []
            @CALLBACK
            def find_edit(hwnd, _):
                name = ctypes.create_unicode_buffer(256)
                user32.GetClassNameW(hwnd, name, 256)
                if name.value == 'Edit':
                    edits.append(hwnd)
                return True
            user32.EnumChildWindows(dialog, find_edit, 0)
            if edits:
                chosen = next((h for h in edits if user32.GetDlgCtrlID(h) == 1148 or user32.GetDlgCtrlID(user32.GetParent(h)) == 1148), edits[0])
                value = ctypes.create_unicode_buffer(' '.join('"'+str(p)+'"' for p in paths))
                user32.SendMessageW(chosen, 0x000C, 0, ctypes.cast(value, ctypes.c_void_p).value)
                button = user32.GetDlgItem(dialog, 1)
                assert button, 'File picker Open button missing'
                user32.SendMessageW(button, 0x00F5, 0, 0)
                return
        time.sleep(0.1)
    raise RuntimeError('Native upload file picker did not open')


def run(binary, output, size):
    work = Path(tempfile.mkdtemp(prefix='pi-native-upload-'))
    project, source, agent, home = work/'project', work/'source', work/'agent', work/'home'
    for p in [project, source, agent, home/'roaming', home/'local', home/'Desktop', home/'Documents', home/'Downloads']:
        p.mkdir(parents=True, exist_ok=True)
    (agent/'settings.json').write_text(json.dumps({'packages': []}), encoding='utf8')
    upload = source/'中文 上传.bin'
    upload.write_bytes(b'new-content'+bytes([0x6A])*(17*1024*1024))
    target = project/upload.name
    target.write_bytes(b'original')
    events = [
        {'t': 4, 'type': 'tap', 'key': 'upload-files'},
        {'t': 5, 'type': 'mark', 'name': 'upload-picker'},
        {'t': 10, 'type': 'mark', 'name': 'upload-conflict'},
        {'t': 11, 'type': 'tap', 'key': 'upload-skip'},
        {'t': 15, 'type': 'mark', 'name': 'upload-skipped'},
        {'t': 16, 'type': 'tap', 'key': 'upload-files'},
        {'t': 17, 'type': 'mark', 'name': 'replace-picker'},
        {'t': 22, 'type': 'tap', 'key': 'upload-replace'},
        {'t': 28, 'type': 'mark', 'name': 'upload-replaced'},
        {'t': 29, 'type': 'tap', 'key': 'mention-uploaded'},
        {'t': 32, 'type': 'mark', 'name': 'upload-mentioned'},
        {'t': 33, 'type': 'tap', 'key': 'upload-dismiss'},
        {'t': 35, 'type': 'mark', 'name': 'upload-dismissed'},
    ]
    script = work/'actions.json'
    script.write_text(json.dumps({'events': events}), encoding='utf8')
    env = dict(os.environ)
    for key in list(env):
        if key.upper().startswith(('PI_', 'XDG_')) or any(word in key.upper() for word in ['API_KEY', 'TOKEN', 'SECRET', 'PASSWORD', 'CREDENTIAL', 'ELECTRON_RUN_AS_NODE']):
            env.pop(key, None)
    env.pop('NODE_PATH', None)
    env.pop('NODE_OPTIONS', None)
    env.update(HOME=str(home), USERPROFILE=str(home), APPDATA=str(home/'roaming'), LOCALAPPDATA=str(home/'local'), PI_CODING_AGENT_DIR=str(agent), PI_OFFLINE='1', PI_TELEMETRY='0', PI_NATIVE_CWD=str(project), PI_NATIVE_THEME='light')
    launch = binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe', ROOT/'native/target/release/rust-pi.exe']:
        env.update(PI_NATIVE_ROOT=str(ROOT), PI_NATIVE_NODE=subprocess.check_output(['where.exe', 'node'], text=True).splitlines()[0])
        launch = work/'rust-pi.exe'
        shutil.copy2(binary, launch)
        for dll in binary.parent.glob("*.dll"):
            shutil.copy2(dll, launch.parent/dll.name)
    log = output/f'{size}-upload.log'
    with log.open('w', encoding='utf8') as handle:
        process = subprocess.Popen([str(launch), '--window-script', str(script), '--size', size], env=env, cwd=project, stdout=handle, stderr=subprocess.STDOUT)
        try:
            for marker in ['upload-picker', 'upload-conflict', 'upload-skipped', 'replace-picker', 'upload-replaced', 'upload-mentioned', 'upload-dismissed']:
                resources.wait_for(process, log, marker)
                if marker in ['upload-picker', 'replace-picker']:
                    pick_files(process, [upload])
                else:
                    resources.helpers.capture_native(process, output/f'{size}-{marker}.png')
                if marker in ['upload-conflict', 'upload-skipped']:
                    assert target.read_bytes() == b'original', 'Upload replaced without explicit confirmation'
                if marker == 'upload-replaced':
                    assert target.read_bytes() == upload.read_bytes(), 'Upload content mismatch'
                print(json.dumps({'size': size, 'step': marker}), flush=True)
        except Exception:
            if process.poll() is None:
                resources.helpers.capture_native(process, output/f'{size}-failure.png')
            print('Retained fixture: '+str(work), flush=True)
            raise
        finally:
            resources.helpers.close_window(process)
    print(json.dumps({'size': size, 'passed': ['native-file-picker', 'explicit-conflict-confirmation', 'skip-preserves-original', '17MiB-upload', 'replace-content', 'mention-uploaded', 'dismiss'], 'workspace': str(work)}, ensure_ascii=False), flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--native-exe', type=lambda value: Path(value).resolve(), default=ROOT/'native/target/release/rust-pi.exe')
    parser.add_argument('--size', default='1100x650')
    parser.add_argument('--output', type=lambda value: Path(value).resolve(), default=ROOT/'artifacts/native-validation/uploads')
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    run(args.native_exe, args.output, args.size)
