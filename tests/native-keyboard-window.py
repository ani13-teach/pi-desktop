import argparse,ctypes,http.server,importlib.util,json,os,shutil,subprocess,tempfile,threading,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('keyboard_helpers',ROOT/'tests/native-shell-window.py');shell=importlib.util.module_from_spec(spec);spec.loader.exec_module(shell);helpers=shell.helpers;resources=shell.resources
TITLE='Keyboard fixture'
def keys(code,mods=[]):
    for mod in mods:ctypes.windll.user32.keybd_event(mod,0,0,0)
    ctypes.windll.user32.keybd_event(code,0,0,0);time.sleep(.08);ctypes.windll.user32.keybd_event(code,0,2,0)
    for mod in reversed(mods):ctypes.windll.user32.keybd_event(mod,0,2,0)
    time.sleep(.3)
def run(binary,output,size,reference):
    work=Path(tempfile.mkdtemp(prefix='pi-native-keyboard-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in[project,home/'roaming',home/'local',home/'Desktop',home/'Documents',home/'Downloads']:path.mkdir(parents=True,exist_ok=True)
    model=resources.helpers.MockModel;model.requests=[];server=http.server.ThreadingHTTPServer(('127.0.0.1',0),model);threading.Thread(target=server.serve_forever,daemon=True).start();sid=resources.helpers.fixture(agent,project,server.server_port,history=True);history=agent/'sessions/memory-fixture/history.jsonl';entries=[json.loads(line)for line in history.read_text(encoding='utf8').splitlines()];entries.append({'type':'session_info','id':'named','parentId':entries[-1]['id'],'name':TITLE,'timestamp':'2026-01-01T00:00:00.000Z'});history.write_text(''.join(json.dumps(e)+'\n'for e in entries),encoding='utf8');(agent/'native-ui.json').write_text(json.dumps({'version':1,'theme':'light','locale':'zh-CN','soundEnabled':False}),encoding='utf8');reference_agent=work/'reference-agent';shutil.copytree(agent,reference_agent)
    env=dict(os.environ)
    for key in list(env):
        if key.upper().startswith(('PI_','XDG_','WEBVIEW2_'))or any(word in key.upper()for word in['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
    env.pop('NODE_OPTIONS',None);env.pop('NODE_PATH',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project),PI_NATIVE_SESSION=sid)
    launch=binary
    if binary in[ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
        env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
        for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    with(output/f'{size}-keyboard.log').open('w',encoding='utf8')as log:
        process=subprocess.Popen([str(launch),'--size',size],cwd=project,env=env,stdout=log,stderr=subprocess.STDOUT);ui=helpers.NativeUi(process)
        def shot(step):time.sleep(.3);resources.helpers.capture_native(process,output/f'{size}-{step}.png');print(json.dumps({'step':step}),flush=True)
        try:
            ui.command(role='Button',name=TITLE);ui.command('value',role='Edit',name='消息',value='keyboard draft 中文');ui.command('focus',role='Edit',name='消息');resources.helpers.position_native_window(process);keys(0x4E,[0x11,0x12]);ui.command('query',role='Edit',name='消息',expectedValue='');shot('new-shortcut');ui.command('value',role='Edit',name='消息',value='new project draft');ui.command('invoke',role='Button',name=TITLE);ui.command('query',role='Edit',name='消息',expectedValue='keyboard draft 中文');shot('old-draft-restored')
            wait_command='printf started > native-key-running; '+shell.WAIT
            ui.command('value',role='Edit',name='消息',value='!'+wait_command);ui.command('invoke',role='Button',name='发送',enabled=True);ui.command(role='Button',name='停止 Agent');shell.until(lambda:(project/'native-key-running').exists());ui.command('value',role='Edit',name='消息',value='draft after escape');ui.command('focus',role='Button',name='系统提示词');resources.helpers.position_native_window(process);keys(0x1B);result=shell.wait_result(agent,wait_command);assert result['cancelled']is True;ui.command('query',role='Edit',name='消息',expectedValue='draft after escape');shot('global-escape-stops-shell');assert not model.requests
        except Exception:shot('failure');print('Retained fixture: '+str(work),flush=True);raise
        finally:ui.close();resources.helpers.close_window(process)
    if reference:
        electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME='light'),work)
        def shot(step):electron.command('capture',path=str(output/f'{size}-electron-{step}.png'))
        try:
            width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);electron.command('draft-set',text='keyboard draft 中文');electron.command('global-key',key='n',modifiers=['control','alt']);electron.command('composer-settled',value='');shot('new-shortcut');electron.command('draft-set',text='new project draft');electron.command('session-activity',name=TITLE,state='read',activate=True);electron.command('composer-settled',value='keyboard draft 中文');shot('old-draft-restored');electron.command('draft-set',text='!printf started > reference-key-running; '+shell.WAIT);electron.command('manual-shell',action='send',busy=True);shell.until(lambda:(project/'reference-key-running').exists());electron.command('draft-set',text='draft after escape');electron.command('global-key',key='Escape',focus='system');result=shell.wait_result(reference_agent,'printf started > reference-key-running; '+shell.WAIT);assert result['cancelled']is True;electron.command('manual-shell',action='query',busy=False,draft='draft after escape');shot('global-escape-stops-shell');assert not model.requests;print(json.dumps({'size':size,'reference':'passed'}),flush=True)
        finally:electron.close()
    server.shutdown();server.server_close();print(json.dumps({'size':size,'passed':['ctrl-alt-n-from-composer','old-draft-restored','new-project-draft','global-escape-outside-input','shell-only-abort','zero-model'],'fixture':str(work)},ensure_ascii=False),flush=True)
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda v:Path(v).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');p.add_argument('--output',type=lambda v:Path(v).resolve(),default=ROOT/'artifacts/native-validation/keyboard');a=p.parse_args();a.output.mkdir(parents=True,exist_ok=True);run(a.native_exe,a.output,a.size,a.reference)
