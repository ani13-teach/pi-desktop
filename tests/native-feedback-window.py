import argparse,http.server,importlib.util,json,os,shutil,subprocess,tempfile,threading,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('feedback_helpers',ROOT/'tests/native-status-window.py');helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers);resources=helpers.resources
class Model(http.server.BaseHTTPRequestHandler):
    requests=[];mode='abort';started=None;gate=None;retry_count=0;auto_count=0;metadata=False
    def log_message(self,*_):pass
    def do_POST(self):
        body=json.loads(self.rfile.read(int(self.headers['Content-Length'])));type(self).requests.append(body);mode=type(self).mode
        if mode=='auto':type(self).auto_count+=1
        if mode!='auto' or type(self).auto_count==2:type(self).started.set()
        if mode=='abort' or (mode=='auto' and type(self).auto_count==2):type(self).gate.wait(45)
        if mode=='error' or (mode=='retry' and type(self).retry_count==0):
            if mode=='retry':type(self).retry_count+=1
            self.send_response(403 if mode=='error' else 503);self.send_header('Content-Type','application/json');self.end_headers()
            try:self.wfile.write(json.dumps({'error':{'message':'Feedback fixture '+('403 中文' if mode=='error' else '503 temporarily unavailable'),'type':'fixture_error'}}).encode())
            except (BrokenPipeError,ConnectionAbortedError,ConnectionResetError):pass
            return
        self.send_response(200);self.send_header('Content-Type','text/event-stream');self.end_headers();answer='Feedback recovery complete.' if mode=='retry' else '## Goal\nRetain feedback fixture context 中文.\n## Progress\nCompact fixture completed.'
        if type(self).metadata and mode=='auto' and type(self).auto_count==2:answer+='\n\n<read-files>\n'+'\n'.join(f'C:/读取/{n:02}/'+('long-path/'*8)+'source.ts' for n in range(45))+'\n</read-files>\n<modified-files>\nC:/修改/第一.ts\nC:/修改/第二.ts\n</modified-files>\n'
        chunk={'id':'feedback-fixture','object':'chat.completion.chunk','model':'fixture-model','choices':[{'index':0,'delta':{'content':answer},'finish_reason':None}]};final={**chunk,'choices':[{'index':0,'delta':{},'finish_reason':'stop'}],'usage':{'prompt_tokens':127500 if mode=='auto' and type(self).auto_count==1 else 20,'completion_tokens':20,'total_tokens':127520 if mode=='auto' and type(self).auto_count==1 else 40}}
        try:self.wfile.write(('data: '+json.dumps(chunk)+'\n\ndata: '+json.dumps(final)+'\n\ndata: [DONE]\n\n').encode());self.wfile.flush()
        except (BrokenPipeError,ConnectionAbortedError,ConnectionResetError):pass
def wait_for(check,timeout=25):
    end=time.monotonic()+timeout
    while True:
        result=check()
        if result:return result
        assert time.monotonic()<end,'Feedback fixture timed out'
        time.sleep(.1)
def check_card(ui,shot,process):
    import ctypes
    resources.helpers.position_native_window(process)
    ui.command(contains='会话已压缩');ui.command(role='Button',contains='文件上下文：45 read, 2 modified');ui.command('value',role='Edit',name='消息',value='自动压缩草稿 中文');ui.command('invoke',role='Button',contains='文件上下文：45 read, 2 modified');user=ctypes.windll.user32;ui.command(contains='C:/修改/第一.ts');user.SetThreadDpiAwarenessContext(ctypes.c_void_p(-4));viewport=ui.command(name='Chat messages')['rect'];x,y,w,h=viewport;user.SetCursorPos(int(x+20),int(y+60));user.mouse_event(2,0,0,0,0);user.mouse_event(4,0,0,0,0);time.sleep(.2);user.GetForegroundWindow.restype=ctypes.c_void_p;owner=ctypes.c_ulong();user.GetWindowThreadProcessId(ctypes.c_void_p(user.GetForegroundWindow()),ctypes.byref(owner));assert owner.value==process.pid,(owner.value,process.pid)
    for _ in range(12):
        box=ui.command(role='Pane',name='读取的文件')['rect']
        if box[1]+min(box[3],viewport[3]*.8)<viewport[1]+viewport[3]-10:break
        x,y,w,h=viewport;user.SetCursorPos(int(x+35),int(y+80));time.sleep(.08);user.mouse_event(0x0800,0,0,ctypes.c_uint32(-120).value,0);time.sleep(.1)
    time.sleep(.8);before_files=ui.command('snapshot',pattern=r'C:/读取/\d+/',role='Text',bounds=viewport)['items'];assert before_files;before_index=min(int(item['name'].split('/')[2]) for item in before_files)
    box=ui.command(role='Pane',name='读取的文件')['rect'];x,y,w,h=box;assert y+5<viewport[1]+viewport[3],(box,viewport);user.SetCursorPos(int(x+min(80,w/2)),int(min(y+20,viewport[1]+viewport[3]-8)));time.sleep(.15);user.mouse_event(0x0800,0,0,ctypes.c_uint32(-1200).value,0);time.sleep(.25);after_box=ui.command(role='Pane',name='读取的文件')['rect'];visible=ui.command('snapshot',pattern=r'C:/读取/\d+/',role='Text',bounds=[box[0],max(box[1],viewport[1]),box[2],min(box[1]+box[3],viewport[1]+viewport[3])-max(box[1],viewport[1])])['items'];assert viewport[1]<=after_box[1]<viewport[1]+viewport[3]-30 and visible and min(int(item['name'].split('/')[2]) for item in visible)>before_index,(box,after_box,visible);ui.command('query',role='Edit',name='消息',expectedValue='自动压缩草稿 中文');shot('summary-files-scrolled');ui.command('invoke',role='Button',contains='文件上下文：45 read, 2 modified');time.sleep(.3);shot('summary-files-collapsed')
def check_electron_card(electron,output,size):
    time.sleep(6.2)
    state=electron.command('compaction-card');assert not state['open'];state=electron.command('compaction-card',action='toggle');assert state['open'];assert [len(item['files']) for item in state['sections']]==[2,45];assert all(item['height']<=180.1 for item in state['sections']);state=electron.command('compaction-card',action='scroll');assert state['sections'][1]['scroll']>50,state;electron.command('capture',path=str(output/f'{size}-electron-summary-files-scrolled.png'));electron.command('compaction-card',action='toggle');electron.command('capture',path=str(output/f'{size}-electron-summary-files-collapsed.png'))
def records(path):return [json.loads(line) for line in path.read_text(encoding='utf8').splitlines() if line.strip()]
def setup_mode(mode):Model.mode=mode;Model.started=threading.Event();Model.gate=threading.Event();Model.retry_count=0;Model.auto_count=0

def run(binary,output,size,reference,automatic=False,metadata=False):
    work=Path(tempfile.mkdtemp(prefix='pi-native-feedback-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in [project,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
    Model.requests=[];Model.metadata=metadata;setup_mode('abort');server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Model);threading.Thread(target=server.serve_forever,daemon=True).start();sid=resources.helpers.fixture(agent,project,server.server_port,history=True);history=agent/'sessions/memory-fixture/history.jsonl'
    settings=json.loads((agent/'settings.json').read_text(encoding='utf8'));settings.update(compaction={'enabled':automatic,'keepRecentTokens':1000,'reserveTokens':1024},retry={'enabled':True,'maxRetries':2,'baseDelayMs':4000,'provider':{'maxRetries':0}});(agent/'settings.json').write_text(json.dumps(settings),encoding='utf8');(agent/'native-ui.json').write_text(json.dumps({'version':1,'theme':'light','locale':'zh-CN','soundEnabled':False}),encoding='utf8');reference_agent=work/'reference-agent';shutil.copytree(agent,reference_agent)
    env=dict(os.environ)
    for key in list(env):
        if key.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in key.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
    env.pop('NODE_PATH',None);env.pop('NODE_OPTIONS',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project),PI_NATIVE_SESSION=sid)
    launch=binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
        env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
        for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    def compact_count():return sum(row.get('type')=='compaction' for row in records(history))
    try:
        with (output/f'{size}-feedback.log').open('w',encoding='utf8') as log:
            process=subprocess.Popen([str(launch),'--size',size],cwd=project,env=env,stdout=log,stderr=subprocess.STDOUT);ui=helpers.NativeUi(process);resources.helpers.position_native_window(process)
            def shot(step):resources.helpers.capture_native(process,output/f'{size}-{step}.png');print(json.dumps({'size':size,'step':step}),flush=True)
            try:
                assert not ui.command('snapshot',role='Button',pattern=r'完整历史|生成标题')['items'];ui.command(role='Button',name='系统提示词');ui.command(role='Button',name='工具定义')
                if automatic:
                    setup_mode('auto');ui.command(contains='Memory comparison history 159');ui.command('value',role='Edit',name='消息',value='automatic feedback fixture');ui.command('invoke',role='Button',name='发送',enabled=True);assert Model.started.wait(20);ui.command('value',role='Edit',name='消息',value='自动压缩草稿 中文');shot('auto-compacting');ui.command('invoke',role='Button',name='新建会话');ui.command('value',role='Edit',name='消息',value='新会话草稿 中文');assert not ui.command('snapshot',role='Text',pattern=r'Threshold|tokens \(')['items'];shot('auto-new-session');ui.command('invoke',role='Button',contains='Memory comparison history 0');ui.command('query',role='Edit',name='消息',expectedValue='自动压缩草稿 中文');shot('auto-resumed');Model.gate.set();ui.command(contains='Threshold ');wait_for(lambda:compact_count()==1);ui.command(role='Button',name='发送');ui.command('query',role='Edit',name='消息',expectedValue='自动压缩草稿 中文');shot('auto-result');time.sleep(6.2);assert not ui.command('snapshot',role='Text',pattern='Threshold')['items'];check_card(ui,shot,process) if metadata else None;assert len(Model.requests)==2,len(Model.requests)
                else:
                    ui.command(contains='Memory comparison history 159');ui.command('value',role='Edit',name='消息',value='压缩前草稿 中文🙂');ui.command('invoke',role='Button',name='压缩上下文',enabled=True);assert Model.started.wait(20);ui.command(role='Button',name='停止压缩',enabled=True);shot('compacting');ui.command('invoke',role='Button',name='停止压缩');ui.command(role='Button',name='压缩上下文');Model.gate.set();assert compact_count()==0;ui.command('query',role='Edit',name='消息',expectedValue='压缩前草稿 中文🙂');shot('aborted')
                    setup_mode('error');ui.command('invoke',role='Button',name='压缩上下文',enabled=True);ui.command(contains='Feedback fixture 403 中文');ui.command(role='Button',name='压缩上下文');ui.command('query',role='Edit',name='消息',expectedValue='压缩前草稿 中文🙂');shot('compact-error')
                    setup_mode('success');ui.command('invoke',role='Button',name='压缩上下文',enabled=True);ui.command(contains='tokens (');wait_for(lambda:compact_count()==1);ui.command('query',role='Edit',name='消息',expectedValue='压缩前草稿 中文🙂');shot('result');time.sleep(6.2);assert not ui.command('snapshot',role='Text',pattern='tokens \\(')['items'];shot('result-expired')
                    setup_mode('retry');ui.command('value',role='Edit',name='消息',value='feedback retry fixture');ui.command('invoke',role='Button',name='发送',enabled=True);ui.command(contains='正在重试（1/2）');ui.command(contains='503 temporarily unavailable');shot('retrying');ui.command(contains='Feedback recovery complete');ui.command(role='Button',name='发送');assert not ui.command('snapshot',role='Text',pattern='重试.*1')['items'];shot('recovered');assert compact_count()==1;assert len(Model.requests)==5,len(Model.requests);details=resources.helpers.sample([process.pid],samples=1);assert not any('msedgewebview2' in str(item).lower() for item in (details[0] if isinstance(details,list) else details)['detail'])
            except Exception:
                if process.poll() is None:shot('failure')
                print('Retained fixture: '+str(work),flush=True);raise
            finally:Model.gate.set();ui.close();resources.helpers.close_window(process)
        if reference:
            Model.requests=[];setup_mode('abort');history=reference_agent/'sessions/memory-fixture/history.jsonl';electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME='light'),work)
            try:
                if automatic:
                    setup_mode('auto');width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);electron.command('prompt',message='automatic feedback fixture');assert Model.started.wait(20);electron.command('draft-set',text='自动压缩草稿 中文');electron.command('capture',path=str(output/f'{size}-electron-auto-compacting.png'));electron.command('chat-new');electron.command('draft-set',text='新会话草稿 中文');electron.command('capture',path=str(output/f'{size}-electron-auto-new-session.png'));electron.command('session-activity',name='Memory comparison history 0',state='running',activate=True);assert electron.command('composer-value')=='自动压缩草稿 中文';Model.gate.set();electron.command('run-feedback',contains='Threshold ');wait_for(lambda:compact_count()==1);electron.command('agent-idle');electron.command('capture',path=str(output/f'{size}-electron-auto-result.png'));assert electron.command('composer-value')=='自动压缩草稿 中文';check_electron_card(electron,output,size) if metadata else None;assert len(Model.requests)==2,len(Model.requests)
                else:
                    width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);electron.command('draft-set',text='压缩前草稿 中文🙂');electron.command('run-feedback',action='compact');assert Model.started.wait(20);electron.command('run-feedback',contains='正在压缩');electron.command('capture',path=str(output/f'{size}-electron-compacting.png'));electron.command('run-feedback',action='abort');Model.gate.set();electron.command('run-feedback',contains='压缩');time.sleep(.3);assert compact_count()==0;assert electron.command('composer-value')=='压缩前草稿 中文🙂'
                    setup_mode('error');electron.command('run-feedback',action='compact');electron.command('run-feedback',contains='Feedback fixture 403 中文');electron.command('capture',path=str(output/f'{size}-electron-compact-error.png'));assert electron.command('composer-value')=='压缩前草稿 中文🙂'
                    setup_mode('success');electron.command('run-feedback',action='compact');electron.command('run-feedback',contains='tokens (');wait_for(lambda:compact_count()==1);electron.command('capture',path=str(output/f'{size}-electron-result.png'));assert electron.command('composer-value')=='压缩前草稿 中文🙂';time.sleep(6.2)
                    setup_mode('retry');electron.command('prompt',message='feedback retry fixture');electron.command('run-feedback',contains='正在重试（1/2）');electron.command('run-feedback',contains='503 temporarily unavailable');electron.command('capture',path=str(output/f'{size}-electron-retrying.png'));electron.command('agent-idle');electron.command('message-metadata',contains='Feedback recovery complete',wait=True);electron.command('capture',path=str(output/f'{size}-electron-recovered.png'));assert compact_count()==1 and len(Model.requests)==5,len(Model.requests)
            finally:Model.gate.set();electron.close()
        print(json.dumps({'size':size,'passed':(['real-sdk-threshold-compaction','switch-and-resume','draft-isolation','result-six-second-expiry','exactly-two-requests'] if automatic else ['real-sdk-manual-compaction','abort-before-write','draft-preserved','success-six-second-expiry','source-error-card','sdk-retry-and-recovery','no-repeat-after-retry','zero-webview'])+(['original-comparison'] if reference else []),'workspace':str(work)},ensure_ascii=False),flush=True)
    finally:Model.gate.set();server.shutdown();server.server_close()
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda value:Path(value).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');p.add_argument('--auto',action='store_true');p.add_argument('--metadata',action='store_true');p.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/feedback');args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.reference,args.auto,args.metadata)
