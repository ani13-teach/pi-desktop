import argparse,http.server,importlib.util,json,os,shutil,subprocess,tempfile,threading,time,re
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('metadata_helpers',ROOT/'tests/native-status-window.py');helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers);resources=helpers.resources
PART='Metadata STREAM 中文🙂 '
COUNT=int(sum(1 if re.match('[\u3000-\u30ff\u3400-\u9fff\uf900-\ufaff\U00020000-\U0002fa1f\uac00-\ud7af]',ch) else .25 for ch in PART*6)+.5)
class Model(http.server.BaseHTTPRequestHandler):
    requests=[];gate=None
    def log_message(self,*_):pass
    def do_POST(self):
        body=json.loads(self.rfile.read(int(self.headers['Content-Length'])));type(self).requests.append(body)
        if 'metadata error' in json.dumps(body.get('messages',[])[-1],ensure_ascii=False):
            self.send_response(403);self.send_header('Content-Type','application/json');self.end_headers();self.wfile.write(json.dumps({'error':{'message':'Fixture provider error 中文','type':'fixture_error'}}).encode());return
        self.send_response(200);self.send_header('Content-Type','text/event-stream');self.end_headers()
        for index in range(20):
            chunk={'id':'metadata-fixture','object':'chat.completion.chunk','model':'fixture-model','choices':[{'index':0,'delta':{'content':PART},'finish_reason':None}]};self.wfile.write(('data: '+json.dumps(chunk)+'\n\n').encode());self.wfile.flush()
            if index==5:assert type(self).gate.wait(50),'Metadata gate timed out'
            time.sleep(.12)
        final={'id':'metadata-fixture','object':'chat.completion.chunk','model':'fixture-model','choices':[{'index':0,'delta':{},'finish_reason':'stop'}],'usage':{'prompt_tokens':12000,'completion_tokens':120,'total_tokens':12120,'prompt_tokens_details':{'cached_tokens':1234}}};self.wfile.write(('data: '+json.dumps(final)+'\n\ndata: [DONE]\n\n').encode());self.wfile.flush()
def wait_for(check,timeout=20):
    end=time.monotonic()+timeout
    while True:
        result=check()
        if result:return result
        assert time.monotonic()<end,'Metadata fixture timed out'
        time.sleep(.08)
def records(path):return [json.loads(line) for line in path.read_text(encoding='utf8').splitlines() if line.strip()]
def summary(path):return next((row['data']['summary'] for row in reversed(records(path)) if row.get('type')=='custom' and row.get('customType')=='pi-desktop/generation-metrics'),None)
def rate(value):return ('≈' if value['estimated'] else '')+format(value['outputTokens']*1000/value['durationMs'],'.1f')+' t/s'
def run(binary,output,size,reference):
    work=Path(tempfile.mkdtemp(prefix='pi-native-metadata-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in [project,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
    Model.requests=[];Model.gate=threading.Event();server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Model);threading.Thread(target=server.serve_forever,daemon=True).start();sid=resources.helpers.fixture(agent,project,server.server_port,history=True);history=agent/'sessions/memory-fixture/history.jsonl';rows=records(history);last=rows[-1];last['message']['usage']={'input':12345,'output':120,'totalTokens':37165,'cacheRead':24000,'cacheWrite':700,'cost':{'input':.001,'output':.002,'cacheRead':.003,'cacheWrite':.004,'total':.012345}};rows.append({'type':'custom','id':'metric-historical','parentId':last['id'],'timestamp':'2026-01-01T00:00:00.000Z','customType':'pi-desktop/generation-metrics','data':{'version':1,'assistantEntryId':last['id'],'summary':{'durationMs':2400,'outputTokens':120,'estimated':False}}});history.write_text(''.join(json.dumps(row)+'\n' for row in rows),encoding='utf8')
    settings=json.loads((agent/'settings.json').read_text(encoding='utf8'));settings['compaction']={'enabled':False};(agent/'settings.json').write_text(json.dumps(settings),encoding='utf8')
    (agent/'native-ui.json').write_text(json.dumps({'version':1,'theme':'light','locale':'zh-CN','soundEnabled':False}),encoding='utf8');reference_agent=work/'reference-agent';shutil.copytree(agent,reference_agent)
    env=dict(os.environ)
    for key in list(env):
        if key.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in key.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
    env.pop('NODE_PATH',None);env.pop('NODE_OPTIONS',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project),PI_NATIVE_SESSION=sid)
    launch=binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
        env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
        for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    usage='12,345 in · 120 out · 24,000 cache R · 700 cache W · $0.0123'
    try:
        with (output/f'{size}-metadata.log').open('w',encoding='utf8') as log:
            process=subprocess.Popen([str(launch),'--size',size],cwd=project,env=env,stdout=log,stderr=subprocess.STDOUT);ui=helpers.NativeUi(process)
            def shot(step):resources.helpers.capture_native(process,output/f'{size}-{step}.png');print(json.dumps({'size':size,'step':step}),flush=True)
            try:
                ui.command(contains='Memory comparison history 159');ui.command(role='Text',name=usage);ui.command(role='Text',name='50.0 t/s');ui.command(role='Text',name='Memory fixture (memory-fixture)');shot('historical-full-usage');assert not Model.requests
                ui.command('value',role='Edit',name='消息',value='metadata stream');ui.command('invoke',role='Button',name='发送',enabled=True);ui.command(contains='Metadata STREAM');ui.command(role='Text',name=str(COUNT));shot('live-SDK-estimate');assert len(Model.requests)==1;Model.gate.set();ui.command(role='Button',name='发送');wait_for(lambda:len([row for row in records(history) if row.get('customType')=='pi-desktop/generation-metrics'])==2);expected=rate(summary(history));ui.command(role='Text',name=expected);shot('completed-rate');assert not ui.command('snapshot',role='Text',pattern='^'+str(COUNT)+'$')['items']
                ui.command('value',role='Edit',name='消息',value='metadata error');ui.command('invoke',role='Button',name='发送',enabled=True);ui.command(contains='Fixture provider error 中文');ui.command(role='Button',name='发送');shot('provider-error');assert len(Model.requests)==2;assert len([row for row in records(history) if row.get('customType')=='pi-desktop/generation-metrics'])==2
                ui.command('value',role='Edit',name='消息',value='统计草稿 中文');ui.command('invoke',role='Button',name='新建会话');ui.command('invoke',role='Button',contains='Memory comparison history 0');ui.command(contains='Fixture provider error 中文');ui.command(role='Text',name=expected);ui.command('query',role='Edit',name='消息',expectedValue='统计草稿 中文');shot('restored-summary');details=resources.helpers.sample([process.pid],samples=1);assert not any('msedgewebview2' in str(item).lower() for item in (details[0] if isinstance(details,list) else details)['detail'])
            except Exception:
                if process.poll() is None:shot('failure')
                print('Retained fixture: '+str(work),flush=True);raise
            finally:Model.gate.set();ui.close();resources.helpers.close_window(process)
        native_requests=Model.requests[:]
        if reference:
            Model.requests=[];Model.gate=threading.Event();history=reference_agent/'sessions/memory-fixture/history.jsonl';electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME='light'),work)
            try:
                width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);state=electron.command('message-metadata',contains='Memory comparison history 159',wait=True,average='50.0 t/s');assert usage in state['text'] and 'Memory fixture' in state['model'],state;electron.command('capture',path=str(output/f'{size}-electron-historical.png'));electron.command('prompt',message='metadata stream');state=electron.command('message-metadata',contains='Metadata STREAM',wait=True,estimate=COUNT);assert state['average'] is None and state['error'] is None;electron.command('capture',path=str(output/f'{size}-electron-live.png'));Model.gate.set();electron.command('agent-idle');wait_for(lambda:len([row for row in records(history) if row.get('customType')=='pi-desktop/generation-metrics'])==2);expected=rate(summary(history));electron.command('message-metadata',contains='Metadata STREAM',wait=True,average=expected);electron.command('capture',path=str(output/f'{size}-electron-completed.png'));electron.command('prompt',message='metadata error');state=electron.command('message-metadata',wait=True,error='Fixture provider error 中文');assert state['average'] is None;electron.command('agent-idle');electron.command('capture',path=str(output/f'{size}-electron-error.png'));assert len(Model.requests)==2;assert [row['model'] for row in native_requests]==[row['model'] for row in Model.requests]
            finally:Model.gate.set();electron.close()
        print(json.dumps({'size':size,'passed':['full-cache-cost-usage','configured-model-name','SDK-live-estimate','one-response-average-rate','no-average-on-error','provider-error-card','persisted-summary-restored','cross-session-draft','zero-webview','two-explicit-requests']+(['original-comparison'] if reference else []),'workspace':str(work)},ensure_ascii=False),flush=True)
    finally:Model.gate.set();server.shutdown();server.server_close()
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda value:Path(value).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');p.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/metadata');args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.reference)
