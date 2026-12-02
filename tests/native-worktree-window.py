import argparse,http.server,importlib.util,json,os,shutil,subprocess,tempfile,threading,time,uuid
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('worktree_helpers',ROOT/'tests/native-status-window.py');helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers);resources=helpers.resources

def git(path,*args):return subprocess.check_output(['git','-C',str(path),*args],encoding='utf8',stderr=subprocess.STDOUT).strip()
def run(binary,output,size,reference):
    work=Path(tempfile.mkdtemp(prefix='pi-native-worktrees-'));project,agent,home=work/'中文仓库',work/'agent',work/'home'
    for path in [project,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
    git(project,'init','-b','main');(project/'tracked.txt').write_text('main fixture 中文',encoding='utf8');git(project,'add','tracked.txt');git(project,'-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-m','fixture');linked=work/'linked';git(project,'worktree','add','-b','feature',str(linked));
    for index in range(6):git(project,'worktree','add','-b',f'extra-{index}',str(work/f'extra-{index}'))
    model=resources.helpers.MockModel;model.requests=[];server=http.server.ThreadingHTTPServer(('127.0.0.1',0),model);threading.Thread(target=server.serve_forever,daemon=True).start();sid=resources.helpers.fixture(agent,project,server.server_port,history=True);history=agent/'sessions/memory-fixture/history.jsonl';rows=[json.loads(line)for line in history.read_text().splitlines()][:2];rows.append({'type':'message','id':'main-user','parentId':rows[-1]['id'],'timestamp':'2026-01-01T00:00:00.000Z','message':{'role':'user','content':'Main worktree conversation','timestamp':1000}});history.write_text(''.join(json.dumps(row)+'\n'for row in rows),encoding='utf8');child=rows.copy();child=[json.loads(json.dumps(row))for row in child];child[0]['id']=str(uuid.uuid4());child[0]['cwd']=str(linked);child[-1]['message']['content']='Feature worktree conversation';(history.parent/'linked.jsonl').write_text(''.join(json.dumps(row)+'\n'for row in child),encoding='utf8');(agent/'native-ui.json').write_text(json.dumps({'version':1,'theme':'light','locale':'zh-CN','soundEnabled':False}))
    reference_agent=work/'reference-agent';shutil.copytree(agent,reference_agent)
    env=dict(os.environ)
    for key in list(env):
        if key.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in key.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
    env.pop('NODE_OPTIONS',None);env.pop('NODE_PATH',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project),PI_NATIVE_SESSION=sid)
    launch=binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
        env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
        for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    with(output/f'{size}-worktrees.log').open('w',encoding='utf8')as log:
        process=subprocess.Popen([str(launch),'--size',size],cwd=project,env=env,stdout=log,stderr=subprocess.STDOUT);ui=helpers.NativeUi(process)
        def shot(step):resources.helpers.capture_native(process,output/f'{size}-{step}.png');print(json.dumps({'step':step}),flush=True)
        def open_menu():ui.command('invoke',role='Button',name='切换 worktree')
        def draft(value):
            ui.command('value',role='Edit',name='消息',value=value);ui.command('query',role='Edit',name='消息',expectedValue=value)
        def choose(name,path):
            ui.command("invoke",role="Button",name=name);end=time.monotonic()+10
            while time.monotonic()<end:
                if not ui.command("snapshot",role="Edit",pattern="^worktree-filter$")["items"]:break
                time.sleep(.05)
            else:raise AssertionError("Worktree menu remained open")
            ui.command("query",role="Text",name=name)
        try:
            ui.command(role='Button',name='Main worktree conversation');ui.command(role='Button',name='Feature worktree conversation');ui.command('invoke',role='Button',name='tracked.txt');ui.command(role='TabItem',contains='tracked.txt');ui.command('value',role='Edit',name='消息',value='main session draft 中文');open_menu();ui.command(role='Edit',name='worktree-filter');shot('menu');ui.command('value',role='Edit',name='worktree-filter',value='feature');ui.command(role='Button',name='feature');assert not ui.command('snapshot',role='Button',pattern='^extra-')['items'];shot('filtered');ui.command('invoke',role='Button',name='feature');ui.command('query',role='Edit',name='消息',expectedValue='main session draft 中文');ui.command(role='Text',name='Main worktree conversation');ui.command(role='Button',name='Main worktree conversation');ui.command(role='Button',name='Feature worktree conversation');ui.command(role='TabItem',contains='tracked.txt');shot('same-chat-switched')
            ui.command('invoke',role='Button',name='新建会话');ui.command('query',role='Edit',name='消息',expectedValue='');draft('feature new draft 中文');open_menu();ui.command('value',role='Edit',name='worktree-filter',value='main');choose('main',project);ui.command('query',role='Edit',name='消息',expectedValue='');draft('main new draft 中文');open_menu();ui.command('value',role='Edit',name='worktree-filter',value='feature');choose('feature',linked);ui.command('query',role='Edit',name='消息',expectedValue='feature new draft 中文');shot('fresh-draft-restored')
            open_menu();ui.command('value',role='Edit',name='worktree-filter',value='');ui.command('invoke',role='Button',name='新建 worktree…');ui.command('value',role='Edit',name='worktree-branch',value='bad branch name');ui.command('invoke',role='Button',name='创建',enabled=True);ui.command(contains='操作未完成，请重试。');ui.command('query',role='Edit',name='worktree-branch',expectedValue='bad branch name');shot('invalid-branch');ui.command('value',role='Edit',name='worktree-branch',value='native-created');ui.command('invoke',role='Button',name='创建',enabled=True);created=Path(str(project)+'-worktrees')/'native-created';end=time.monotonic()+20
            while not created.exists()and time.monotonic()<end:time.sleep(.1)
            assert created.exists();ui.command(role='Edit',name='消息');shot('created');(created/'dirty.txt').write_text('synthetic dirty fixture',encoding='utf8');open_menu();ui.command('value',role='Edit',name='worktree-filter',value='native-created');ui.command('invoke',role='Button',contains='移除 worktree checkout '+str(created));ui.command(contains='强制移除');assert created.exists();shot('dirty-confirm');ui.command('invoke',role='Button',name='取消');assert created.exists();ui.command('invoke',role='Button',contains='移除 worktree checkout '+str(created));ui.command(contains='强制移除');ui.command('invoke',role='Button',name='强制移除',enabled=True);end=time.monotonic()+20
            while created.exists()and time.monotonic()<end:time.sleep(.1)
            assert not created.exists();assert 'native-created'in git(project,'branch','--list');assert project.exists()and linked.exists();assert not model.requests;shot('removed-kept-branch');print(json.dumps({'passed':['root-switcher','eight-worktree-filter','project-session-group','same-session-stays-open','per-worktree-fresh-drafts','invalid-branch-keeps-input','create','dirty-confirm-cancel-force','keeps-git-branch','zero-model'],'fixture':str(work)},ensure_ascii=False),flush=True)
        except Exception:shot('failure');print('Retained fixture: '+str(work),flush=True);raise
        finally:ui.close();resources.helpers.close_window(process)
    if reference:
        electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME='light'),work)
        try:
            width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height)
            electron.command('session-activity',name='Main worktree conversation',state='quiet',activate=True)
            def wt(action,**values):return electron.command('worktree',action=action,**values)
            def ref_shot(step):electron.command('capture',path=str(output/f'{size}-electron-{step}.png'))
            state=wt('query');assert any('Feature worktree conversation'in row for row in state['sessions']),state
            electron.command('file-open',path=str(project/'tracked.txt'));electron.command('draft-set',text='main session draft 中文');wt('open');ref_shot('menu');wt('filter',text='feature');state=wt('query');assert not any(button['text'].startswith('extra-')for button in state['buttons']),state;ref_shot('filtered');wt('choose',text='feature');state=wt('query',draft='main session draft 中文');assert str(project/'tracked.txt').replace('\\','/')in [p.replace('\\','/')for p in state['fileTabs']];ref_shot('same-chat-switched')
            electron.command('chat-new');electron.command('draft-set',text='feature new draft 中文');wt('open');wt('filter',text='main');wt('choose',text='main');wt('query',draft='');electron.command('draft-set',text='main new draft 中文');wt('open');wt('filter',text='feature');wt('choose',text='feature');wt('query',draft='feature new draft 中文');ref_shot('fresh-draft-restored')
            wt('open');wt('filter',text='');wt('choose',text='新建 worktree…');wt('branch',text='bad branch name');wt('choose',text='创建');state=wt('query',contains='操作未完成，请重试。');assert any(row['value']=='bad branch name'for row in state['inputs']),state;ref_shot('invalid-branch');wt('branch',text='electron-created');wt('choose',text='创建');ref_created=Path(str(project)+'-worktrees')/'electron-created';end=time.monotonic()+20
            while not ref_created.exists()and time.monotonic()<end:time.sleep(.1)
            assert ref_created.exists();time.sleep(.5);ref_shot('created');(ref_created/'dirty.txt').write_text('synthetic dirty fixture',encoding='utf8');wt('open');wt('filter',text='electron-created');wt('remove',title='移除 worktree checkout '+str(ref_created));wt('query',contains='强制移除');assert ref_created.exists();ref_shot('dirty-confirm');wt('choose',text='取消');assert ref_created.exists();wt('remove',title='移除 worktree checkout '+str(ref_created));wt('query',contains='强制移除');wt('choose',text='强制移除');end=time.monotonic()+20
            while ref_created.exists()and time.monotonic()<end:time.sleep(.1)
            assert not ref_created.exists();assert 'electron-created'in git(project,'branch','--list');assert not model.requests;ref_shot('removed-kept-branch');print(json.dumps({'size':size,'reference':'passed','requests':len(model.requests)}),flush=True)
        except Exception:
            print(json.dumps(electron.command('worktree',action='query'),ensure_ascii=False),flush=True);electron.command('capture',path=str(output/f'{size}-electron-failure.png'));raise
        finally:electron.close()
    server.shutdown();server.server_close()
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda v:Path(v).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');p.add_argument('--output',type=lambda v:Path(v).resolve(),default=ROOT/'artifacts/native-validation/worktrees');a=p.parse_args();a.output.mkdir(parents=True,exist_ok=True);run(a.native_exe,a.output,a.size,a.reference)
