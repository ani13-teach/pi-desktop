import argparse,ctypes,http.server,importlib.util,json,os,shutil,subprocess,tempfile,threading,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
def load(name,file):
    spec=importlib.util.spec_from_file_location(name,ROOT/'tests'/file);module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module
family=load('shell_helpers','native-agent-family-window.py');helpers=family.helpers;resources=family.resources;uploads=load('shell_uploads','native-upload-window.py')
SUCCESS="printf 'SHELL_SUCCESS 中文\\n'"
LOCAL="printf 'SHELL_LOCAL 中文\\n'"
ERROR="printf 'SHELL_ERROR\\n'; exit 7"
EMPTY="printf '' # SHELL_EMPTY"
FULL="printf 'SHELL_FULL_HEAD\\n'; for i in {1..2500}; do printf 'line %s\\n' \"$i\"; done; printf 'SHELL_FULL_TAIL\\n'"
WAIT="printf 'SHELL_WAIT\\n'; sleep 120; printf 'SHELL_UNEXPECTED_END\\n'"
def until(check,seconds=30):
    end=time.monotonic()+seconds
    while time.monotonic()<end:
        try:
            value=check()
            if value:return value
        except (OSError,json.JSONDecodeError):pass
        time.sleep(.1)
    raise AssertionError('Condition timed out')
def shells(agent):
    return [entry['message']for path in agent.glob('sessions/**/*.jsonl')for line in path.read_text(encoding='utf8').splitlines()if (entry:=json.loads(line)).get('type')=='message'and entry['message']['role']=='bashExecution']
def wait_result(agent,command):return until(lambda:next((m for m in shells(agent)if m['command']==command),None))
def run(binary,output,size,reference):
    work=Path(tempfile.mkdtemp(prefix='pi-native-shell-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in[project,home/'roaming',home/'local',home/'Desktop',home/'Documents',home/'Downloads']:path.mkdir(parents=True,exist_ok=True)
    model=resources.helpers.MockModel;model.requests=[];server=http.server.ThreadingHTTPServer(('127.0.0.1',0),model);threading.Thread(target=server.serve_forever,daemon=True).start();resources.helpers.fixture(agent,project,server.server_port,history=False);(agent/'native-ui.json').write_text(json.dumps({'version':1,'theme':'light','locale':'zh-CN','soundEnabled':False}),encoding='utf8');reference_agent=work/'reference-agent';shutil.copytree(agent,reference_agent)
    env=dict(os.environ)
    for key in list(env):
        if key.upper().startswith(('PI_','XDG_','WEBVIEW2_'))or any(word in key.upper()for word in['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
    env.pop('NODE_OPTIONS',None);env.pop('NODE_PATH',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project))
    launch=binary
    if binary in[ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
        env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
        for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    with(output/f'{size}-shell.log').open('w',encoding='utf8')as log:
        process=subprocess.Popen([str(launch),'--size',size],cwd=project,env=env,stdout=log,stderr=subprocess.STDOUT);ui=helpers.NativeUi(process)
        def shot(step):time.sleep(.4);resources.helpers.capture_native(process,output/f'{size}-{step}.png');print(json.dumps({'step':step}),flush=True)
        def send(command,exclude=False):ui.command('value',role='Edit',name='消息',value=('!!'if exclude else '!')+command);ui.command('invoke',role='Button',name='发送',enabled=True)
        def toggle(token):
            ui.command('invoke-parent',role='Text',contains=token)
        try:
            ui.command('value',role='Edit',name='消息',value='!');ui.command('invoke',role='Button',name='发送',enabled=True);ui.command('query',role='Edit',name='消息',expectedValue='!');assert not shells(agent);shot('empty-command')
            send(SUCCESS);result=wait_result(agent,SUCCESS);assert result['exitCode']==0 and 'SHELL_SUCCESS 中文'in result['output'];ui.command('query',role='Edit',name='消息',expectedValue='');toggle('SHELL_SUCCESS');ui.command(role='Text',contains='SHELL_SUCCESS 中文');shot('success');toggle('SHELL_SUCCESS')
            send(LOCAL,True);result=wait_result(agent,LOCAL);assert result['excludeFromContext']is True;ui.command(role='Button',name='bash (local)');shot('excluded')
            send(ERROR);result=wait_result(agent,ERROR);assert result['exitCode']==7;toggle('SHELL_ERROR');ui.command(role='Text',contains='SHELL_ERROR');shot('nonzero-exit');toggle('SHELL_ERROR')
            send(EMPTY);result=wait_result(agent,EMPTY);assert result['exitCode']==0 and not result['output'];toggle('SHELL_EMPTY');ui.command(role='Text',name='（无输出）');shot('empty-output');toggle('SHELL_EMPTY')
            send(FULL);result=wait_result(agent,FULL);assert result['truncated']and result['fullOutputPath'];ui.command(role='Button',name='查看完整输出');toggle('SHELL_FULL_HEAD');ui.command(role='Text',contains='SHELL_FULL_TAIL');shot('truncated');ui.command('invoke',role='Button',name='查看完整输出');ui.command(role='Text',contains='SHELL_FULL_HEAD\nline 1\nline 2');shot('full-output');destination=work/'native-full.log';ui.command('invoke',role='Button',name='下载完整输出');uploads.pick_files(process,[destination]);until(lambda:destination.exists());assert destination.read_text(encoding='utf8').startswith('SHELL_FULL_HEAD\n');assert 'SHELL_FULL_TAIL'in destination.read_text(encoding='utf8');toggle('SHELL_FULL_HEAD')
            send(WAIT);ui.command(role='Button',name='停止 Agent');ui.command('value',role='Edit',name='消息',value='new draft 中文');shot('running');ui.command('invoke',role='Button',name='新建会话');ui.command('value',role='Edit',name='消息',value='other draft');assert len(shells(agent))==5;ui.command('invoke',role='Button',name='(no messages)');ui.command('query',role='Edit',name='消息',expectedValue='new draft 中文');ui.command(role='Button',name='停止 Agent');shot('running-resumed');ui.command('invoke',role='Button',name='停止 Agent');result=wait_result(agent,WAIT);assert result['cancelled']is True;assert 'SHELL_UNEXPECTED_END'not in result['output'];ui.command('query',role='Edit',name='消息',expectedValue='new draft 中文');shot('cancelled-draft-preserved');assert len(shells(agent))==6;assert not model.requests
        except Exception:shot('failure');print('Retained fixture: '+str(work),flush=True);raise
        finally:ui.close();resources.helpers.close_window(process)
    if reference:
        electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME='light'),work)
        def command(action,**kwargs):return electron.command('manual-shell',action=action,**kwargs)
        def shot(step):electron.command('capture',path=str(output/f'{size}-electron-{step}.png'))
        def send(text,exclude=False):electron.command('draft-set',text=('!!'if exclude else '!')+text);command('send')
        try:
            width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);electron.command('draft-set',text='!');command('send',draft='!');assert not shells(reference_agent);shot('empty-command')
            for text,exclude,step in [(SUCCESS,False,'success'),(LOCAL,True,'excluded'),(ERROR,False,'nonzero-exit'),(EMPTY,False,'empty-output')]:
                send(text,exclude);wait_result(reference_agent,text);command('query',busy=False);command('toggle',token=text);shot(step);command('toggle',token=text)
            send(FULL);result=wait_result(reference_agent,FULL);assert result['truncated'];command('query',busy=False);command('toggle',token=FULL,contains='SHELL_FULL_TAIL');shot('truncated');command('full',contains='SHELL_FULL_HEAD\nline 1\nline 2');shot('full-output');destination=work/'electron-full.log';command('download',path=str(destination));until(lambda:destination.exists());assert destination.read_text(encoding='utf8').startswith('SHELL_FULL_HEAD\n');command('toggle',token=FULL)
            send(WAIT);command('query',busy=True);electron.command('draft-set',text='new draft 中文');shot('running');electron.command('chat-new');electron.command('draft-set',text='other draft');assert len(shells(reference_agent))==5;command('choose',busy=True,draft='new draft 中文');shot('running-resumed');command('stop');result=wait_result(reference_agent,WAIT);assert result['cancelled']is True and 'SHELL_UNEXPECTED_END'not in result['output'];command('query',busy=False,draft='new draft 中文');shot('cancelled-draft-preserved');assert len(shells(reference_agent))==6;assert not model.requests;print(json.dumps({'size':size,'reference':'passed','requests':0}),flush=True)
        finally:electron.close()
    server.shutdown();server.server_close();print(json.dumps({'size':size,'passed':['empty-command-keeps-input','fresh-shell-session-persists','success-chinese','local-excludes-context','nonzero-exit','empty-output','truncated-full-display-download','cancel-shell-only','background-shell-resumed','new-draft-preserved','zero-model'],'fixture':str(work)},ensure_ascii=False),flush=True)
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda v:Path(v).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');p.add_argument('--output',type=lambda v:Path(v).resolve(),default=ROOT/'artifacts/native-validation/shell');a=p.parse_args();a.output.mkdir(parents=True,exist_ok=True);run(a.native_exe,a.output,a.size,a.reference)
