import argparse
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time
import wave

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('resources', ROOT/'tests/native-resource-window.py')
resources = importlib.util.module_from_spec(spec)
spec.loader.exec_module(resources)


def pdf_fixture(path):
    stream = b'BT /F1 22 Tf 50 740 Td (Native PDF preview) Tj ET\n0.1 0.5 0.9 rg 50 620 250 80 re f\n'
    objects = [b'<< /Type /Catalog /Pages 2 0 R >>', b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
               b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
               b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', b'<< /Length '+str(len(stream)).encode()+b' >>\nstream\n'+stream+b'endstream']
    data = bytearray(b'%PDF-1.4\n')
    offsets = [0]
    for number, body in enumerate(objects, 1):
        offsets.append(len(data))
        data.extend(str(number).encode()+b' 0 obj\n'+body+b'\nendobj\n')
    start = len(data)
    data.extend(b'xref\n0 6\n0000000000 65535 f \n')
    for offset in offsets[1:]:
        data.extend(f'{offset:010} 00000 n \n'.encode())
    data.extend(f'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n{start}\n%%EOF\n'.encode())
    path.write_bytes(data)


def inspect(snapshot, expected=None):
    command = ['node', str(ROOT/'tests/native-preview-driver.mjs'), str(snapshot)]
    if expected:
        command.append(expected)
    result = subprocess.run(command, cwd=ROOT, text=True, encoding='utf8', capture_output=True, timeout=18)
    if result.returncode:
        raise RuntimeError(result.stderr)
    return json.loads(result.stdout)


def run(binary, output, size, reference):
    from PIL import Image, ImageDraw
    work = Path(tempfile.mkdtemp(prefix='pi-native-preview-'))
    project, agent, home = work/'中文项目', work/'agent', work/'home'
    for path in [project, agent, home/'roaming', home/'local']:
        path.mkdir(parents=True, exist_ok=True)
    (agent/'settings.json').write_text(json.dumps({'packages': []}), encoding='utf8')
    image = Image.new('RGB', (320, 160), '#2866d5')
    ImageDraw.Draw(image).rectangle((40, 40, 280, 120), fill='#f0b429')
    image.save(project/'图片.png')
    with wave.open(str(project/'音频.wav'), 'wb') as audio:
        audio.setparams((1, 2, 8000, 0, 'NONE', 'not compressed'))
        audio.writeframes(b'\x00\x00'*16000)
    pdf_fixture(project/'文档.pdf')
    office = shutil.which('officecli')
    if not office:
        raise RuntimeError('officecli is required to generate the DOCX fixture')
    doc = str(project/'文档.docx')
    for args in [['create', doc], ['add', doc, '/body', '--type', 'paragraph', '--prop', 'text=中文文档预览成功'], ['close', doc]]:
        result = subprocess.run([office, *args], text=True, encoding='utf8', capture_output=True, timeout=30)
        if result.returncode:
            raise RuntimeError(result.stderr or result.stdout)
    (project/'页面.html').write_text('<!doctype html><html><body><h1>静态 HTML 预览成功</h1><p>中文内容与样式</p></body></html>', encoding='utf8')
    names = ['图片.png', '音频.wav', '文档.pdf', '文档.docx', '页面.html']
    events = [{'t': 4, 'type': 'mark', 'name': 'chat-only'}]
    for index, name in enumerate(names):
        at = 10 + index*12
        events.append({'t': at, 'type': 'tap', 'key': str(project)+'/'+name})
        events.append({'t': at+7, 'type': 'mark', 'name': 'preview-'+str(index)})
        events.append({'t': at+10, 'type': 'tap', 'key': 'hide-workspace'})
    events.extend([{'t': 75, 'type': 'mark', 'name': 'previews-closed'},
                   {'t': 80, 'type': 'tap', 'key': str(project)+'/图片.png'},
                   {'t': 87, 'type': 'mark', 'name': 'image-watching'},
                   {'t': 93, 'type': 'mark', 'name': 'image-changed'},
                   {'t': 97, 'type': 'tap', 'key': 'hide-workspace'},
                   {'t': 105, 'type': 'mark', 'name': 'all-released'}])
    script = work/'actions.json'
    script.write_text(json.dumps({'events': events}, ensure_ascii=False), encoding='utf8')
    env = dict(os.environ)
    for key in list(env):
        if key.upper().startswith(('PI_', 'XDG_', 'WEBVIEW2_')) or any(word in key.upper() for word in ['API_KEY', 'TOKEN', 'SECRET', 'PASSWORD', 'CREDENTIAL', 'ELECTRON_RUN_AS_NODE']):
            env.pop(key, None)
    env.pop('NODE_PATH', None)
    env.pop('NODE_OPTIONS', None)
    snapshot = work/'preview-observed.json'
    env.update(HOME=str(home), USERPROFILE=str(home), APPDATA=str(home/'roaming'), LOCALAPPDATA=str(home/'local'),
               PI_CODING_AGENT_DIR=str(agent), PI_OFFLINE='1', PI_TELEMETRY='0', PI_NATIVE_CWD=str(project), PI_NATIVE_THEME='light',
               PI_NATIVE_PREVIEW_PROBE=str(snapshot), WEBVIEW2_USER_DATA_FOLDER=str(work/'webview-profile'))
    launch = binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe', ROOT/'native/target/release/rust-pi.exe']:
        env.update(PI_NATIVE_ROOT=str(ROOT), PI_NATIVE_NODE=subprocess.check_output(['where.exe', 'node'], text=True).splitlines()[0])
        launch = work/'rust-pi.exe'
        shutil.copy2(binary, launch)
        for dll in binary.parent.glob("*.dll"):
            shutil.copy2(dll, launch.parent/dll.name)
    log = output/f'{size}-preview.log'
    inspections = []
    with log.open('w', encoding='utf8') as handle:
        process = subprocess.Popen([str(launch), '--window-script', str(script), '--size', size], cwd=project, env=env, stdout=handle, stderr=subprocess.STDOUT)
        try:
            for event in events:
                if event.get('type') != 'mark':
                    continue
                marker = event['name']
                resources.wait_for(process, log, marker)
                if marker == 'chat-only' or marker in ['previews-closed', 'all-released']:
                    rows = resources.helpers.sample([process.pid], samples=1)
                    details = (rows[0] if isinstance(rows, list) else rows)['detail']
                    assert not any('msedgewebview2' in str(item).lower() for item in details), json.dumps(details)
                elif marker == 'preview-0' or marker == 'image-watching':
                    value = inspect(snapshot, '"width":320')["image"]
                    assert value['width'] == 320 and value['height'] == 160, value
                    if marker == 'image-watching':
                        Image.new('RGB', (240, 120), '#2b965a').save(project/'图片.png')
                    inspections.append({'marker': marker, 'value': value})
                elif marker == 'image-changed':
                    value = inspect(snapshot, '"width":240')["image"]
                    assert value['width'] == 240, value
                    inspections.append({'marker': marker, 'value': value})
                elif marker == 'preview-1':
                    value = inspect(snapshot, '"duration":2')["audio"]
                    assert value['state'] >= 2, value
                    inspections.append({'marker': marker, 'value': value})
                elif marker in ['preview-2', 'preview-3']:
                    value = inspect(snapshot, names[2] if marker == 'preview-2' else names[3])["frame"]
                    assert value.get('src') and '/api/files/' in value['src'], value
                    inspections.append({'marker': marker, 'value': value})
                elif marker == 'preview-4':
                    value = inspect(snapshot, '静态 HTML 预览成功')["frame"]
                    inspections.append({'marker': marker, 'value': value})
                resources.helpers.capture_native(process, output/f'{size}-{marker}.png')
                print(json.dumps({'size': size, 'step': marker}), flush=True)
            (output/f'{size}-inspections.json').write_text(json.dumps(inspections, ensure_ascii=False, indent=2), encoding='utf8')
        except Exception:
            if process.poll() is None:
                resources.helpers.capture_native(process, output/f'{size}-failure.png')
            print('Retained fixture: '+str(work), flush=True)
            raise
        finally:
            resources.helpers.close_window(process)
    if reference:
        image.save(project/'图片.png')
        env.pop('WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS', None)
        electron = resources.helpers.Electron(env, work)
        try:
            width, height = map(int, size.split('x'))
            electron.command('resize', width=width, height=height)
            for index, name in enumerate(names):
                electron.command('file-open', path=str(project/name))
                time.sleep(1)
                electron.command('capture', path=str(output/f'{size}-electron-{index}.png'))
        finally:
            electron.close()
    print(json.dumps({'size': size, 'previews': names, 'workspace': str(work), 'window_script': 'completed'}, ensure_ascii=False), flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--native-exe', type=lambda value: Path(value).resolve(), default=ROOT/'native/target/release/rust-pi.exe')
    parser.add_argument('--size', default='1100x650')
    parser.add_argument('--reference', action='store_true')
    parser.add_argument('--output', type=lambda value: Path(value).resolve(), default=ROOT/'artifacts/native-validation/previews')
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    run(args.native_exe, args.output, args.size, args.reference)
