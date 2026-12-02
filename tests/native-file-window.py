import argparse
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import shutil
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('resources', ROOT/'tests/native-resource-window.py')
resources = importlib.util.module_from_spec(spec)
spec.loader.exec_module(resources)


def run(binary, output, size, reference=False, state_test=False, state_only=False):
    work = Path(tempfile.mkdtemp(prefix='pi-native-files-'))
    project, agent, home = work/'中文项目', work/'agent', work/'home'
    for path in [project, agent, home/'roaming', home/'local']:
        path.mkdir(parents=True, exist_ok=True)
    (agent/'settings.json').write_text(json.dumps({'packages': []}), encoding='utf8')
    readme = project/'说明.md'
    readme.write_text('# 文件工作区\n\n中文 Markdown 正常。\n\n- 多标签\n- 实时同步\n\n```js\nconst value = 42;\n```\n', encoding='utf8')
    text_file = project/'正文.txt'
    text_file.write_text('FIRST LINE\n' + ''.join(f'第 {i:03d} 行，中文内容与很长的路径，检查自动换行和浏览位置。\n' for i in range(1, 121)), encoding='utf8')
    subprocess.run(['git', 'init', '-q', str(project)], check=True)
    subprocess.run(['git', '-C', str(project), 'add', '.'], check=True)
    subprocess.run(['git', '-C', str(project), '-c', 'user.name=Native Fixture', '-c', 'user.email=fixture@localhost', 'commit', '-qm', 'fixture'], check=True)
    readme.write_text(readme.read_text(encoding='utf8').replace('中文 Markdown 正常。', '中文 Markdown 已更新。'), encoding='utf8')
    path = lambda file: str(project)+'/'+file.name
    events = [
        {'t': 4, 'type': 'tap', 'key': path(readme)},
        {'t': 7, 'type': 'mark', 'name': 'markdown-preview'},
        {'t': 8, 'type': 'tap', 'key': 'file-mode-source'},
        {'t': 10, 'type': 'mark', 'name': 'markdown-source'},
        {'t': 11, 'type': 'tap', 'key': 'file-mode-diff'},
        {'t': 13, 'type': 'mark', 'name': 'git-diff'},
        {'t': 14, 'type': 'tap', 'key': path(text_file)},
        {'t': 17, 'type': 'mark', 'name': 'two-tabs'},
        {'t': 18, 'type': 'tap', 'key': 'file-wrap'},
        {'t': 19, 'type': 'wheel', 'key': 'file-scroll', 'dy': -750},
        {'t': 21, 'type': 'mark', 'name': 'text-scrolled'},
        {'t': 22, 'type': 'tap', 'key': 'file-tab-0'},
        {'t': 24, 'type': 'mark', 'name': 'diff-restored'},
        {'t': 25, 'type': 'tap', 'key': 'file-tab-1'},
        {'t': 28, 'type': 'mark', 'name': 'scroll-restored'},
        {'t': 29, 'type': 'tap', 'key': 'file-tab-0'},
        {'t': 30, 'type': 'tap', 'key': 'file-mode-source'},
        {'t': 32, 'type': 'mark', 'name': 'watch-ready'},
        {'t': 36, 'type': 'mark', 'name': 'live-change'},
        {'t': 37, 'type': 'tap', 'key': 'mention-file'},
        {'t': 39, 'type': 'mark', 'name': 'file-mentioned'},
        {'t': 40, 'type': 'tap', 'key': 'hide-workspace'},
        {'t': 42, 'type': 'mark', 'name': 'files-hidden'},
        {'t': 43, 'type': 'tap', 'key': 'file-toggle'},
        {'t': 46, 'type': 'mark', 'name': 'files-reopened'},
        {'t': 47, 'type': 'tap', 'key': 'open-terminal'},
        {'t': 50, 'type': 'mark', 'name': 'mixed-terminal'},
        {'t': 51, 'type': 'tap', 'key': 'file-tab-0'},
        {'t': 54, 'type': 'mark', 'name': 'mixed-file'},
        {'t': 55, 'type': 'tap', 'key': 'file-tab-1', 'button': 'middle'},
        {'t': 57, 'type': 'mark', 'name': 'middle-closed'},
        {'t': 58, 'type': 'tap', 'key': 'close-file'},
        {'t': 61, 'type': 'mark', 'name': 'terminal-survives'},
        {'t': 62, 'type': 'tap', 'key': 'close-terminal-0'},
        {'t': 65, 'type': 'mark', 'name': 'all-closed'},
        {'t': 66, 'type': 'tap', 'key': 'file-search'},
        {'t': 67, 'paste': '正文'},
        {'t': 70, 'type': 'mark', 'name': 'file-search-results'},
        {'t': 71, 'type': 'tap', 'key': path(text_file)},
        {'t': 74, 'type': 'mark', 'name': 'search-result-opened'},
        {'t': 75, 'type': 'tap', 'key': 'hide-workspace'},
        {'t': 76, 'type': 'tap', 'key': 'clear-file-search'},
        {'t': 77, 'type': 'tap', 'key': 'file-search'},
        {'t': 78, 'type': 'tap', 'key': 'refresh-files'},
        {'t': 79, 'type': 'tap', 'key': 'file-changes'},
        {'t': 81, 'type': 'mark', 'name': 'git-changes-list'},
        {'t': 82, 'type': 'tap', 'key': 'change-'+str(readme)},
        {'t': 85, 'type': 'mark', 'name': 'git-change-opened'},
    ]
    if int(size.split('x')[0]) < 960:
        events.extend([{'t': 13.5, 'type': 'tap', 'key': 'hide-workspace'}, {'t': 46.5, 'type': 'tap', 'key': 'hide-workspace'}])
        events.sort(key=lambda event: event['t'])
    script = work/'actions.json'
    script.write_text(json.dumps({'events': events}, ensure_ascii=False), encoding='utf8')
    env = dict(os.environ)
    for key in list(env):
        if key.upper().startswith(('PI_', 'XDG_')) or any(word in key.upper() for word in ['API_KEY', 'TOKEN', 'SECRET', 'PASSWORD', 'CREDENTIAL', 'ELECTRON_RUN_AS_NODE']):
            env.pop(key, None)
    env.pop('NODE_PATH', None)
    env.pop('NODE_OPTIONS', None)
    env.update(HOME=str(home), USERPROFILE=str(home), APPDATA=str(home/'roaming'), LOCALAPPDATA=str(home/'local'), PI_CODING_AGENT_DIR=str(agent), PI_OFFLINE='1', PI_TELEMETRY='0', PI_NATIVE_CWD=str(project), PI_NATIVE_THEME='light')
    launch_binary = binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe', ROOT/'native/target/release/rust-pi.exe']:
        env.update(PI_NATIVE_ROOT=str(ROOT), PI_NATIVE_NODE=subprocess.check_output(['where.exe', 'node'], text=True).splitlines()[0])
        launch_binary = work/'rust-pi.exe'
        shutil.copy2(binary, launch_binary)
        for dll in binary.parent.glob("*.dll"):
            shutil.copy2(dll, launch_binary.parent/dll.name)
    if state_test or state_only:
        state_env = dict(env, PI_NATIVE_ROOT=str(ROOT), PI_NATIVE_NODE=subprocess.check_output(['where.exe', 'node'], text=True).splitlines()[0], PI_NATIVE_FILE_FIXTURE=str(project))
        tests = sorted((ROOT/'native/target/debug/deps').glob('rust_pi-*.exe'), key=lambda p: p.stat().st_mtime, reverse=True)
        assert tests, 'Build Rust tests first'
        state_env['PATH']=str(tests[0].parent.parent)+os.pathsep+state_env.get('PATH','')
        for case in ['browser::tests::native_explorer_backend_round_trip','files::tests::native_file_backend_round_trip']:
            subprocess.run([str(tests[0]), '--ignored', '--exact',case, '--test-threads=1', '--nocapture'], env=state_env, cwd=project, check=True, timeout=90)
        for name in ['download-fixture.bin', 'download-saved.bin', 'empty.bin', 'large-text.txt']:
            (project/name).unlink(missing_ok=True)
    if state_only:
        print(json.dumps({'backend_state': 'passed', 'workspace': str(work)}, ensure_ascii=False), flush=True)
        return
    log = output/f'{size}-files.log'
    with log.open('w', encoding='utf8') as handle:
        process = subprocess.Popen([str(launch_binary), '--window-script', str(script), '--size', size], cwd=project, env=env, stdout=handle, stderr=subprocess.STDOUT)
        try:
            for event in events:
                if event.get('type') != 'mark':
                    continue
                marker = event['name']
                resources.wait_for(process, log, marker)
                resources.helpers.capture_native(process, output/f'{size}-{marker}.png')
                if marker == 'watch-ready':
                    readme.write_text('# 实时更新成功\n\n外部修改自动同步。\n', encoding='utf8')
                if marker == 'scroll-restored':
                    from PIL import Image, ImageChops, ImageStat
                    width = int(size.split('x')[0])
                    initial = Image.open(output/f'{size}-two-tabs.png').convert('RGB')
                    scrolled = Image.open(output/f'{size}-text-scrolled.png').convert('RGB')
                    restored = Image.open(output/f'{size}-scroll-restored.png').convert('RGB')
                    scale = restored.width/width
                    panel_width = 560 if width < 960 else min(560, width-260-420-3)
                    box = (restored.width-int(panel_width*scale)+4, int(85*scale), restored.width-8, restored.height-10)
                    moved = sum(ImageStat.Stat(ImageChops.difference(initial.crop(box), scrolled.crop(box))).mean)/3
                    delta = sum(ImageStat.Stat(ImageChops.difference(scrolled.crop(box), restored.crop(box))).mean)/3
                    assert moved > 0.5, f'Wheel did not move file content: {moved}'
                    assert delta < 2.0, f'Scroll position changed across tabs: {delta}'
                print(json.dumps({'size': size, 'step': marker}), flush=True)
        except Exception:
            if process.poll() is None:
                resources.helpers.capture_native(process, output/f'{size}-failure.png')
            print('Retained fixture: '+str(work), flush=True)
            raise
        finally:
            resources.helpers.close_window(process)
    if reference:
        electron = resources.helpers.Electron(env, work)
        try:
            width, height = map(int, size.split('x'))
            electron.command('resize', width=width, height=height)
            electron.command('file-open', path=str(readme))
            electron.command('file-mode', mode='Source')
            electron.command('file-open', path=str(text_file))
            electron.command('capture', path=str(output/f'{size}-files-electron.png'))
        finally:
            electron.close()
    print(json.dumps({'size': size, 'workspace': str(work), 'window_script': 'completed'}, ensure_ascii=False), flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--native-exe', type=lambda value: Path(value).resolve(), default=ROOT/'native/target/release/rust-pi.exe')
    parser.add_argument('--size', default='1100x650')
    parser.add_argument('--reference', action='store_true')
    parser.add_argument('--state-test', action='store_true')
    parser.add_argument('--state-only', action='store_true')
    parser.add_argument('--output', type=lambda value: Path(value).resolve(), default=ROOT/'artifacts/native-validation/files')
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    run(args.native_exe, args.output, args.size, args.reference, args.state_test, args.state_only)
