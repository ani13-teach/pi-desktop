import argparse,ctypes,http.server,importlib.util,json,os,shutil,subprocess,tempfile,threading,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('branch_helpers',ROOT/'tests/native-session-search-window.py');search=importlib.util.module_from_spec(spec);spec.loader.exec_module(search);helpers=search.helpers;resources=search.resources

def run(binary,output,size,reference):
    work=Path(tempfile.mkdtemp(prefix='pi-native-branches-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in[project,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
    model=resources.helpers.MockModel;model.requests=[];server=http.server.ThreadingHTTPServer(('127.0.0.1',0),model);threading.Thread(target=server.serve_forever,daemon=True).start();sid=resources.helpers.fixture(agent,project,server.server_port,history=True);path=agent/'sessions/memory-fixture/history.jsonl';rows=[json.loads(line)for line in path.read_text(encoding='utf8').splitlines()][:2]
    def message(id,parent,role,text):return {'type':'message','id':id,'parentId':parent,'timestamp':'2026-01-01T00:00:00.000Z','message':{'role':role,'content':[{'type':'text','text':text}],'timestamp':1767225600000,**({'api':'openai-completions','provider':'memory-fixture','model':'fixture-model','stopReason':'stop','usage':{'input':0,'output':0,'cacheRead':0,'cacheWrite':0,'totalTokens':0,'cost':{'input':0,'output':0,'cacheRead':0,'cacheWrite':0,'total':0}}}if role=='assistant'else{})}}
    rows.extend([message('root-user','model','user','共同开头 中文问题。'),message('root-answer','root-user','assistant','共同开头回答。'),message('b-user','root-answer','user','分支乙 中文问题'),message('b-answer','b-user','assistant','分支乙 独立回答。'),message('a-user','root-answer','user','分支甲 中文问题'),message('a-answer','a-user','assistant','分支甲 独立回答。'),message('alt-user','a-answer','user','甲内另一条路径'),message('alt-answer','alt-user','assistant','甲内另一条回答。'),message('follow-user','a-answer','user','甲内当前路径'),message('follow-answer','follow-user','assistant','甲内当前回答。')]);path.write_text(''.join(json.dumps(row)+'\n'for row in rows),encoding='utf8');(agent/'native-ui.json').write_text(json.dumps({'version':1,'theme':'light','locale':'zh-CN','soundEnabled':False}),encoding='utf8');reference_agent=work/'reference-agent';shutil.copytree(agent,reference_agent)
    env=dict(os.environ)
    for key in list(env):
        if key.upper().startswith(('PI_','XDG_','WEBVIEW2_'))or any(word in key.upper()for word in['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
    env.pop('NODE_OPTIONS',None);env.pop('NODE_PATH',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project),PI_NATIVE_SESSION=sid)
    launch=binary
    if binary in[ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
        env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
        for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    with(output/f'{size}-branches.log').open('w',encoding='utf8')as log:
        process=subprocess.Popen([str(launch),'--size',size],cwd=project,env=env,stdout=log,stderr=subprocess.STDOUT);ui=helpers.NativeUi(process)
        def shot(step):time.sleep(.35);resources.helpers.capture_native(process,output/f'{size}-{step}.png');print(json.dumps({'step':step}),flush=True)
        def persisted(leaf,excluded=None):
            end=time.monotonic()+15
            while time.monotonic()<end:
                entries=[json.loads(line)for line in path.read_text(encoding='utf8').splitlines()];byid={e['id']:e for e in entries if 'id'in e and e.get('type')!='session'};current=entries[-1].get('id');seen=set()
                while current in byid and current not in seen:seen.add(current);current=byid[current].get('parentId')
                if leaf in seen and(excluded is None or excluded not in seen):return
                time.sleep(.1)
            raise AssertionError({'leaf':leaf,'excluded':excluded,'current':list(seen)})
        def choose(label):
            rect=ui.command(role='Button',name=label,enabled=True,maxHeight=branch_height+1)['rect'];print(json.dumps({'choose':label,'rect':rect},ensure_ascii=False),flush=True);resources.helpers.position_native_window(process);ctypes.windll.user32.SetCursorPos(int(rect[0]+rect[2]/2),int(rect[1]+rect[3]/2));time.sleep(.15);ctypes.windll.user32.mouse_event(2,0,0,0,0);time.sleep(.08);ctypes.windll.user32.mouse_event(4,0,0,0,0)
        def absent(text):
            end=time.monotonic()+15
            while time.monotonic()<end:
                items=ui.command('snapshot',role='Text',pattern='^'+text,bounds=ui.command(name='Chat messages')['rect'])['items']
                if not items:return
                time.sleep(.1)
            raise AssertionError(items)
        try:
            ui.command(role='Text',name='甲内当前回答。');ui.command('value',role='Edit',name='消息',value='branch draft 中文');ui.command('invoke',role='Button',name='分支');ui.command(role='Button',name='分支乙 中文问题');ui.command(role='Button',name='甲内当前路径');branch_height=ui.command(role='Button',name='分支乙 中文问题')['rect'][3];shot('tree-open');choose('分支乙 中文问题');ui.command(role='Text',name='分支乙 独立回答。');ui.command('query',role='Edit',name='消息',expectedValue='branch draft 中文');absent('甲内当前回答。');persisted('b-answer','follow-answer');shot('other-branch');choose('甲内另一条路径');ui.command(role='Text',name='甲内另一条回答。');ui.command('query',role='Edit',name='消息',expectedValue='branch draft 中文');persisted('alt-answer','follow-answer');shot('nested-branch');choose('分支甲 中文问题');ui.command(role='Text',name='分支甲 独立回答。');absent('甲内另一条回答。');persisted('a-answer','alt-answer');shot('branch-point');choose('甲内当前路径');ui.command(role='Text',name='甲内当前回答。');persisted('follow-answer','alt-answer');shot('current-path');ui.command('invoke',role='Button',name='系统提示词');ui.command('invoke',role='Button',name='分支');ui.command('invoke',role='Button',name='分支');ui.command('query',role='Edit',name='消息',expectedValue='branch draft 中文');ui.command('invoke',role='Button',name='新建会话');ui.command('query',role='Edit',name='消息',expectedValue='');shot('new-session');assert not ui.command('snapshot',role='Button',pattern='^分支$')['items'];assert not model.requests
        except Exception:shot('failure');print('Retained fixture: '+str(work),flush=True);raise
        finally:ui.close();resources.helpers.close_window(process)
    if reference:
        electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME='light'),work)
        def br(action,**kwargs):return electron.command('branches',action=action,**kwargs)
        def capture(step):electron.command('capture',path=str(output/f'{size}-electron-{step}.png'))
        try:
            width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);electron.command('draft-set',text='branch draft 中文');br('open');capture('tree-open');br('choose',text='分支乙 中文问题',contains='分支乙 独立回答。');capture('other-branch');br('choose',text='甲内另一条路径',contains='甲内另一条回答。');capture('nested-branch');br('choose',text='分支甲 中文问题',contains='分支甲 独立回答。');capture('branch-point');br('choose',text='甲内当前路径',contains='甲内当前回答。');capture('current-path');br('query',draft='branch draft 中文');assert not model.requests;print(json.dumps({'size':size,'reference':'passed','requests':len(model.requests)}),flush=True)
        finally:electron.close()
    server.shutdown();server.server_close();print(json.dumps({'size':size,'passed':['tree-preview','compressed-path','branch-point','nested-navigation','context-replaced','draft-preserved','top-panel-exclusive','fresh-hides-branches','zero-model'],'fixture':str(work)},ensure_ascii=False),flush=True)
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda v:Path(v).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');p.add_argument('--output',type=lambda v:Path(v).resolve(),default=ROOT/'artifacts/native-validation/branches');a=p.parse_args();a.output.mkdir(parents=True,exist_ok=True);run(a.native_exe,a.output,a.size,a.reference)
