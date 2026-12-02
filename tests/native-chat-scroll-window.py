import argparse, ctypes, http.server, importlib.util, json, os, re, shutil, subprocess, tempfile, threading, time
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('scroll_helpers',ROOT/'tests/native-status-window.py')
helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers)
resources=helpers.resources

def run(binary, output, size, reference, directory=False, live=False):
    work=Path(tempfile.mkdtemp(prefix='pi-native-chat-scroll-'))
    project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in [project,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
    class GatedModel(resources.helpers.MockModel):
        gate=threading.Event();started=threading.Event()
        def do_POST(self):
            self.started.set();self.gate.wait(60);super().do_POST()
    model=GatedModel if live else resources.helpers.MockModel;model.requests=[]
    server=http.server.ThreadingHTTPServer(('127.0.0.1',0),model)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    sid=resources.helpers.fixture(agent,project,server.server_port,history=True)
    path=agent/'sessions/memory-fixture/history.jsonl'
    entries=[json.loads(line) for line in path.read_text(encoding='utf8').splitlines()]
    for entry in entries:
        if entry['type']=='message':
            index=int(entry['id'].split('-')[-1])
            entry['message']['content']=[{'type':'text','text':f'Memory comparison history {index}.\n\n重复历史正文，连续向上阅读。Repeated historical content.'}]
    path.write_text(''.join(json.dumps(entry,ensure_ascii=False)+'\n' for entry in entries),encoding='utf8')
    (agent/'native-ui.json').write_text(json.dumps({'version':1,'theme':'light','locale':'zh-CN','soundEnabled':False}),encoding='utf8')
    reference_agent=work/'reference-agent';shutil.copytree(agent,reference_agent)
    env=dict(os.environ)
    for key in list(env):
        if key.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in key.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
    env.pop('NODE_OPTIONS',None);env.pop('NODE_PATH',None)
    env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project),PI_NATIVE_SESSION=sid)
    launch=binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
        env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0])
        launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
        for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    user=ctypes.windll.user32;user.SetThreadDpiAwarenessContext(ctypes.c_void_p(-4))
    def wheel(rect,delta=120):
        x,y,w,h=rect;user.SetCursorPos(int(x+min(w/2,80)),int(y+min(h/2,160)));time.sleep(.12);user.mouse_event(0x0800,0,0,delta,0)
    try:
        with (output/f'{size}-scroll.log').open('w',encoding='utf8') as handle:
            process=subprocess.Popen([str(launch),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
            ui=helpers.NativeUi(process);records=[]
            def capture(marker):
                resources.helpers.capture_native(process,output/f'{size}-{marker}.png')
                print(json.dumps({'size':size,'step':marker}),flush=True)
            def snapshot():
                viewport=ui.command(name='Chat messages')['rect']
                raw=ui.command('snapshot',pattern=r'^Memory comparison history \d+\.$',role='Text',bounds=viewport)['items']
                values=[]
                for item in raw:
                    match=re.match(r'Memory comparison history (\d+)\.',item['name'])
                    if match:values.append({'index':int(match[1]),'top':item['rect'][1]-viewport[1],'height':item['rect'][3]})
                values.sort(key=lambda item:item['top'])
                records.append({'viewport':viewport,'items':values});(output/f'{size}-positions.json').write_text(json.dumps(records,ensure_ascii=False),encoding='utf8');return values
            def wait_index(index):
                end=time.monotonic()+20
                while time.monotonic()<end:
                    values=snapshot()
                    if any(item['index']==index for item in values):return values
                    time.sleep(.12)
                raise AssertionError({'target':index,'visible':values})
            try:
                ui.command(contains='Memory comparison history 159')
                ui.command('value',role='Edit',value='scroll draft 保留')
                viewport=ui.command(name='Chat messages')['rect']
                ui.command(contains='Memory comparison history 110.',role='Button',minX=viewport[0]+viewport[2]/2)
                capture('loaded')
                viewport=ui.command(name='Chat messages')['rect']
                node_left=ui.command(contains='Memory comparison history 110.',role='Button',minX=viewport[0]+viewport[2]/2)['rect'][0]-1
                ui.command('invoke',contains='Memory comparison history 110.',role='Button',minX=node_left)
                before=wait_index(110);capture('before-prepend')
                anchor=next(item['top'] for item in before if item['index']==110)
                wheel(ui.command(name='Chat messages')['rect'])
                samples=[]
                for _ in range(6):
                    time.sleep(.1);values=snapshot();samples.append(values)
                    assert min(item['index'] for item in values)>=106,{'before':before,'after':values}
                    current=next((item['top'] for item in values if item['index']==110),None)
                    assert current is not None and -.5<=current-anchor<=160,{'anchor':anchor,'after':values}
                capture('after-prepend')
                previous=samples[-1]
                for _ in range(14):
                    wheel(ui.command(name='Chat messages')['rect']);time.sleep(.14);values=snapshot()
                    old=min(item['index'] for item in previous);new=min(item['index'] for item in values)
                    assert old-3<=new<=old+1,{'before':previous,'after':values}
                    for item in values:
                        matching=next((old_item for old_item in previous if old_item['index']==item['index']),None)
                        if matching:assert -.75<=item['top']-matching['top']<=160,{'before':previous,'after':values}
                    previous=values
                assert min(item['index'] for item in previous)<108,previous
                capture('continuous')
                ui.command('invoke',contains='Memory comparison history 0.',role='Button',minX=node_left);wait_index(0);capture('node-oldest')
                ui.command('invoke',contains='Memory comparison history 158.',role='Button',minX=node_left);wait_index(158);capture('node-newest')
                if directory:
                    node=ui.command(contains='Memory comparison history 110.',role='Button',minX=node_left)['rect']
                    scale=node[2]/36;preview_bounds=dict(minX=node_left-320*scale-2,maxX=node_left+1)
                    anchor=ui.command(contains='Memory comparison history 158.',role='Text')['rect'][1]
                    x,y,w,h=node;user.SetCursorPos(int(x+w/2),int(y+h/2));time.sleep(.12)
                    preview=ui.command(contains='Memory comparison history 110.',role='Button',**preview_bounds)
                    assert preview['rect'][3]<=87*scale+1,preview
                    assert abs(ui.command(contains='Memory comparison history 158.',role='Text')['rect'][1]-anchor)<=1
                    capture('directory-hover')
                    viewport=ui.command(name='Chat messages')['rect']
                    preview_region=[node_left-320*scale,viewport[1],320*scale-2,viewport[3]]
                    first=ui.command('snapshot',pattern='^Memory comparison history',role='Button',bounds=preview_region)['items']
                    wheel(preview_region,-12000);time.sleep(.35)
                    last=ui.command('snapshot',pattern='^Memory comparison history',role='Button',bounds=preview_region)['items']
                    assert first and last and first[0]['name']!=last[0]['name'],{'first':first,'last':last}
                    for delta in [-12000,12000,12000]:
                        wheel(preview_region,delta);time.sleep(.3)
                        assert abs(ui.command(name='Memory comparison history 158.',role='Text')['rect'][1]-anchor)<=1
                    capture('directory-scroll-contained')
                    user.SetCursorPos(int(viewport[0]+30),int(viewport[1]+30));time.sleep(.4)
                    user.SetCursorPos(int(x+w/2),int(y+h/2));time.sleep(.12)
                    ui.command(contains='Memory comparison history 110.',role='Button',**preview_bounds)
                    end=ui.command(contains='Memory comparison history 120.',role='Button',minX=node_left)['rect']
                    user.mouse_event(0x0002,0,0,0,0)
                    for step in range(1,9):
                        user.SetCursorPos(int(x+w/2),int((y+h/2)+(end[1]+end[3]/2-y-h/2)*step/8));time.sleep(.035)
                    assert abs(ui.command(contains='Memory comparison history 158.',role='Text')['rect'][1]-anchor)<=1
                    user.mouse_event(0x0004,0,0,0,0);wait_index(120);capture('directory-drag-released')
                    ui.command('invoke',contains='Memory comparison history 118.',role='Button',**preview_bounds);wait_index(118);capture('directory-click')
                    viewport=ui.command(name='Chat messages')['rect'];user.SetCursorPos(int(viewport[0]+30),int(viewport[1]+30));time.sleep(.4)
                    assert not ui.command('snapshot',pattern='^Memory comparison history',role='Button',bounds=[node_left-320*scale,viewport[1],320*scale-2,viewport[3]])['items']
                    capture('directory-closed')
                ui.command(role='Edit',expectedValue='scroll draft 保留')
                assert not model.requests
                if live:
                    ui.command('value',role='Edit',value='Live directory question 正在运行')
                    ui.command('invoke',name='发送',enabled=True);assert model.started.wait(10)
                    ui.command(contains='Live directory question',role='Button',minX=node_left)
                    ui.command('invoke',contains='Live directory question',role='Button',minX=node_left)
                    ui.command(contains='Live directory question',role='Text')
                    assert not model.requests and not model.gate.is_set()
                    ui.command('value',role='Edit',value='live draft 保留');capture('live-node-before-model-release')
                    model.gate.set();ui.command(contains='Rune memory fixture response');ui.command(name='发送',role='Button',enabled=True);ui.command(role='Edit',expectedValue='live draft 保留')
                    assert len(model.requests)==1;capture('live-completed')
                (output/f'{size}-positions.json').write_text(json.dumps(records,ensure_ascii=False),encoding='utf8')
            except Exception:
                if process.poll() is None:capture('failure')
                print('Retained fixture: '+str(work),flush=True);raise
            finally:
                if live:model.gate.set()
                ui.close();resources.helpers.close_window(process)
        if reference:
            model.requests=[]
            electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME='light'),work)
            try:
                width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height)
                reference_directory=electron.command('chat-directory');assert reference_directory['count']==80,reference_directory
                electron.command('capture',path=str(output/f'{size}-electron-loaded.png'))
                electron.command('chat-directory',jump=55);electron.command('capture',path=str(output/f'{size}-electron-node-110.png'))
                electron.command('chat-directory',jump=0);electron.command('capture',path=str(output/f'{size}-electron-node-oldest.png'))
                if directory:
                    electron.command('chat-directory',jump=79)
                    view=electron.command('chat-directory',hover=55);assert view['previewWidth']==320,view
                    electron.command('capture',path=str(output/f'{size}-electron-directory-hover.png'))
                    view=electron.command('chat-directory',hover=55,drag=60);assert view['dragStable'],view
                    electron.command('capture',path=str(output/f'{size}-electron-directory-drag.png'))
                if live:
                    model.requests=[];model.gate.clear();model.started.clear()
                    electron.command('prompt',message='Live directory question 正在运行');assert model.started.wait(10)
                    live_reference=electron.command('chat-directory')
                    (output/f'{size}-electron-live-directory.json').write_text(json.dumps(live_reference),encoding='utf8')
                    assert live_reference['count']>=80
                    assert not model.requests and not model.gate.is_set()
                    electron.command('capture',path=str(output/f'{size}-electron-live-node.png'))
                    model.gate.set();electron.command('agent-idle');assert len(model.requests)==1
                else:assert not model.requests
            finally:
                if live:model.gate.set()
                electron.close()
        print(json.dumps({'size':size,'passed':['stable-prepend','continuous-real-mouse-wheel','explicit-node-jump-loaded-and-unloaded','draft-preserved','history-navigation-zero-model-requests']+(['directory-hover-without-jump','directory-wheel-contained-at-both-boundaries','drag-release-only','preview-click','preview-hide'] if directory else [])+(['live-node-before-model-release'] if live else [])+(['original-node-navigation'] if reference else []),'workspace':str(work)},ensure_ascii=False),flush=True)
    finally:server.shutdown();server.server_close()

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--native-exe',type=lambda value:Path(value).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');parser.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/chat-scroll');parser.add_argument('--size',default='900x650');parser.add_argument('--reference',action='store_true');parser.add_argument('--directory',action='store_true');parser.add_argument('--live',action='store_true');args=parser.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.reference,args.directory,args.live)
