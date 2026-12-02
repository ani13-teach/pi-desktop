import argparse
import ctypes
import hashlib
import http.server
import importlib.util
import io
import json
import os
from pathlib import Path
import subprocess
import tarfile
import tempfile
import threading
import time
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('registry_helpers', ROOT / 'tests/native-status-window.py')
helpers = importlib.util.module_from_spec(spec)
spec.loader.exec_module(helpers)
resources = helpers.resources
NAME = 'pi-native-registry-fixture'
SOURCE = 'npm:' + NAME


def package(version):
    output = io.BytesIO()
    files = {
        'package.json': json.dumps({'name': NAME, 'version': version, 'pi': {'skills': ['./skills']}}),
        'skills/registry-fixture/SKILL.md': '---\nname: registry-fixture\ndescription: Registry fixture\n---\nRegistry skill ' + version + '\n',
    }
    with tarfile.open(fileobj=output, mode='w:gz') as archive:
        for name, value in files.items():
            data = value.encode('utf8')
            entry = tarfile.TarInfo('package/' + name)
            entry.size = len(data)
            entry.mode = 0o644
            archive.addfile(entry, io.BytesIO(data))
    return output.getvalue()


class Registry(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        state = self.server.state
        path = unquote(urlsplit(self.path).path)
        state['requests'].append({'path': path, 'failed': state['fail']})
        if state['fail']:
            data = json.dumps({'error': 'registry fixture unavailable'}).encode()
            self.send_response(503)
        elif '/-/' in path:
            data = state['archives'][path.rsplit('-', 1)[-1].removesuffix('.tgz')]
            self.send_response(200)
        elif path.startswith('/' + NAME):
            base = 'http://127.0.0.1:' + str(self.server.server_port)
            versions = {version: {'name': NAME, 'version': version, 'pi': {'skills': ['./skills']}, 'dist': {'tarball': base + '/' + NAME + '/-/' + NAME + '-' + version + '.tgz', 'shasum': hashlib.sha1(data).hexdigest()}} for version, data in state['archives'].items()}
            manifest = {'name': NAME, 'dist-tags': {'latest': state['latest']}, 'versions': versions}
            suffix = path.removeprefix('/' + NAME).strip('/')
            if suffix:
                manifest = versions[state['latest'] if suffix == 'latest' else suffix]
            data = json.dumps(manifest).encode()
            self.send_response(200)
        else:
            data = b'{"error":"not found"}'
            self.send_response(404)
        self.send_header('Content-Type', 'application/octet-stream' if '/-/' in path else 'application/json')
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(data)


def until(check, seconds=40):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if check():
            return
        time.sleep(.1)
    raise RuntimeError('Registry window condition timed out')


def scroll_detail(ui, process, delta):
    resources.helpers.position_native_window(process)
    rect = ui.command(role="Button", name="刷新", enabled=True)["rect"]
    user = ctypes.windll.user32
    user.SetCursorPos(round(rect[0] - 100), round(rect[1] - 200))
    time.sleep(.1)
    user.mouse_event(0x0800, 0, 0, delta, 0)
    time.sleep(.4)


def run(binary, output, size, isolated_path=False, reference=False):
    work = Path(tempfile.mkdtemp(prefix='pi-native-plugin-registry-'))
    project, agent, home = work / '中文项目', work / 'agent', work / 'home'
    for path in [project, home / 'roaming', home / 'local']:
        path.mkdir(parents=True, exist_ok=True)
    session = resources.helpers.fixture(agent, project, 9, history=True)
    history = agent / 'sessions/memory-fixture/history.jsonl'
    history.write_text('\n'.join(history.read_text(encoding='utf8').splitlines()[:4]) + '\n', encoding='utf8')
    settings = agent / 'settings.json'
    saved = json.loads(settings.read_text(encoding='utf8'))
    saved['nativeFixture'] = {'preserved': True}
    settings.write_text(json.dumps(saved), encoding='utf8')
    (agent / 'native-ui.json').write_text('{"version":1,"theme":"light","locale":"zh-CN"}', encoding='utf8')
    registry = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Registry)
    registry.state = {'latest': '1.0.0', 'fail': False, 'archives': {version: package(version) for version in ['1.0.0', '1.1.0']}, 'requests': []}
    threading.Thread(target=registry.serve_forever, daemon=True).start()
    env = dict(os.environ)
    for name in list(env):
        if name.upper().startswith(('PI_', 'XDG_', 'WEBVIEW2_')) or any(word in name.upper() for word in ['API_KEY', 'TOKEN', 'SECRET', 'PASSWORD', 'CREDENTIAL', 'ELECTRON_RUN_AS_NODE']):
            env.pop(name, None)
    env.pop('NODE_PATH', None)
    env.pop('NODE_OPTIONS', None)
    env.update(HOME=str(home), USERPROFILE=str(home), APPDATA=str(home / 'roaming'), LOCALAPPDATA=str(home / 'local'), PI_CODING_AGENT_DIR=str(agent), PI_NATIVE_CWD=str(project), PI_NATIVE_SESSION=session, PI_OFFLINE='0', PI_TELEMETRY='0', npm_config_registry='http://127.0.0.1:' + str(registry.server_port), npm_config_cache=str(work / 'npm-cache'), npm_config_audit='false', npm_config_fund='false', npm_config_ignore_scripts='true', npm_config_fetch_retries='0')
    if isolated_path:
        env['PATH'] = str(Path(os.environ['SystemRoot']) / 'System32')
    installed = agent / 'npm/node_modules' / NAME
    manifest = installed / 'package.json'
    version = lambda: json.loads(manifest.read_text(encoding='utf8'))['version'] if manifest.exists() else None
    process = None
    ui = None
    electron = None
    log = output / (size + '-registry.log')
    try:
        with log.open('w', encoding='utf8') as handle:
            process = subprocess.Popen([str(binary), '--size', size], cwd=project, env=env, stdout=handle, stderr=subprocess.STDOUT)
            ui = helpers.NativeUi(process)
            time.sleep(4)
            ui.command('invoke', role='Button', name='设置')
            ui.command('invoke', role='TabItem', name='插件')
            ui.command(role='Text', contains='官方插件 (')
            ui.command(role='Button', name='刷新', enabled=True)
            ui.command('invoke', role='Button', name='添加插件', enabled=True)
            time.sleep(.3)
            ui.command('value', role='Edit', name='来自', enabled=True, value=SOURCE)
            ui.command('invoke', role='Button', name='安装', enabled=True)
            until(lambda: version() == '1.0.0')
            ui.command(role='Button', name='检查', enabled=True)
            resources.helpers.capture_native(process, output / (size + '-installed.png'))
            registry.state['latest'] = '1.1.0'
            ui.command('invoke', role='Button', name='检查', enabled=True)
            ui.command('invoke', role='Button', name='更新', enabled=True)
            until(lambda: version() == '1.1.0')
            ui.command(role='Button', name='检查', enabled=True)
            resources.helpers.capture_native(process, output / (size + '-updated.png'))
            registry.state['fail'] = True
            ui.command('invoke', role='Button', name='检查', enabled=True)
            until(lambda: any(request['failed'] for request in registry.state['requests']))
            time.sleep(.3)
            scroll_detail(ui, process, -720)
            snapshot=ui.command('snapshot',pattern='503|npm|failed|检查|最新|registry');(output/(size+'-failure-state.json')).write_text(json.dumps(snapshot,ensure_ascii=False,indent=2),encoding='utf8')
            ui.command(contains='503')
            assert version() == '1.1.0'
            resources.helpers.capture_native(process, output / (size + '-check-error.png'))
            registry.state['fail'] = False
            scroll_detail(ui, process, 2400)
            ui.command('invoke', role='Button', name='检查', enabled=True)
            time.sleep(.4)
            ui.command(role='Button', name='检查', enabled=True)
            scroll_detail(ui, process, -720)
            ui.command(role='Text', name='已是最新')
            scroll_detail(ui, process, 2400)
            ui.command('invoke', role='Button', name='重新加载会话', enabled=True)
            time.sleep(.5)
            ui.command(role='Button', name='重新加载会话', enabled=True)
            assert (installed / 'skills/registry-fixture/SKILL.md').read_text(encoding='utf8').endswith('1.1.0\n')
            saved = json.loads(settings.read_text(encoding='utf8'))
            assert saved['nativeFixture'] == {'preserved': True} and SOURCE in saved['packages'], saved
            ui.command('invoke', role='Button', name='移除', enabled=True)
            ui.command('invoke', role='Button', name='移除', enabled=True)
            until(lambda: not installed.exists() and SOURCE not in json.loads(settings.read_text(encoding='utf8'))['packages'])
            saved = json.loads(settings.read_text(encoding='utf8'))
            assert SOURCE not in saved['packages'] and saved['nativeFixture'] == {'preserved': True}, saved
            assert any(request['failed'] for request in registry.state['requests'])
            resources.helpers.capture_native(process, output / (size + '-removed.png'))
            if reference:
                registry.state['latest']='1.0.0';registry.state['fail']=False
                reference_env=dict(env,PATH=os.environ['PATH'])
                electron=resources.helpers.Electron(reference_env,work)
                width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);electron.command('settings-nav-open');electron.command('settings-nav-section',label='插件')
                electron.command('plugin-registry',action='install',source=SOURCE,label='安装');until(lambda:version()=='1.0.0');electron.command('plugin-registry',contains=NAME)
                registry.state['latest']='1.1.0';electron.command('plugin-registry',label='检查');electron.command('plugin-registry',label='更新');until(lambda:version()=='1.1.0')
                registry.state['fail']=True;electron.command('plugin-registry',label='检查',contains='503');assert version()=='1.1.0';electron.command('capture',path=str(output/(size+'-electron-check-error.png')))
                registry.state['fail']=False;electron.command('plugin-registry',label='检查',contains='已是最新');electron.command('plugin-registry',label='移除',source=SOURCE);until(lambda:not installed.exists());electron.command('capture',path=str(output/(size+'-electron-removed.png')));electron.close();electron=None
            print(json.dumps({'size': size, 'passed': ['real-npm-install', 'version-update', 'registry-error-keeps-installed', 'retry', 'reload', 'uninstall', 'unknown-settings-preserved'], 'fixture': str(work)}, ensure_ascii=False), flush=True)
    except Exception:
        print('Retained fixture: ' + str(work), flush=True)
        if process is not None and process.poll() is None:
            resources.helpers.capture_native(process, output / (size + '-failure.png'))
        raise
    finally:
        if electron:
            electron.close()
        if ui:
            ui.close()
        if process is not None:
            resources.helpers.close_window(process)
        registry.shutdown()
        registry.server_close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--native-exe', type=lambda value: Path(value).resolve(), default=ROOT / 'release/rust-pi/Rust Pi.exe')
    parser.add_argument('--size', default='900x650')
    parser.add_argument('--isolated-path', action='store_true')
    parser.add_argument('--reference', action='store_true')
    parser.add_argument('--output', type=lambda value: Path(value).resolve(), default=ROOT / 'artifacts/native-validation/plugin-registry')
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    run(args.native_exe, args.output, args.size, args.isolated_path, args.reference)
