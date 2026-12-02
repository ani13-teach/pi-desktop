import argparse
import http.server
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading
import time
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('queue_send_helpers',ROOT/'tests/native-plugin-window.py');helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers);resources=helpers.resources
class Model(http.server.BaseHTTPRequestHandler):
    requests=[]
    gates=[]
    lock=threading.Lock()
    partial=False
    def log_message(self,*_):pass
    def do_POST(self):
        body=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        with self.lock:index=len(self.requests);self.requests.append(body)
        if index>=len(self.gates):raise TimeoutError('Unexpected queue request '+str(index))
        if not self.partial and not self.gates[index].wait(60):raise TimeoutError('Unreleased queue request '+str(index))
        self.send_response(200);self.send_header('Content-Type','text/event-stream');self.end_headers()
        if self.partial:
            frame={'id':'fixture','object':'chat.completion.chunk','created':int(time.time()),'model':'fixture-model','choices':[{'index':0,'delta':{'content':'Queue reply '},'finish_reason':None}]}
            self.wfile.write(('data: '+json.dumps(frame)+'\n\n').encode());self.wfile.flush()
            if not self.gates[index].wait(60):raise TimeoutError('Unreleased partial queue request '+str(index))
        chunks=[{'content':str(index+1) if self.partial else 'Queue reply '+str(index+1)},{}]
        for i,delta in enumerate(chunks):
            frame={'id':'fixture','object':'chat.completion.chunk','created':int(time.time()),'model':'fixture-model','choices':[{'index':0,'delta':delta,'finish_reason':'stop' if i else None}]}
            if i:frame['usage']={'prompt_tokens':20,'completion_tokens':20,'total_tokens':40}
            self.wfile.write(('data: '+json.dumps(frame)+'\n\n').encode());self.wfile.flush()
        self.wfile.write(b'data: [DONE]\n\n');self.wfile.flush()
def reset():Model.requests=[];Model.gates=[threading.Event() for _ in range(5)]
def wait_requests(count):
    deadline=time.monotonic()+15
    while len(Model.requests)<count and time.monotonic()<deadline:time.sleep(.1)
    assert len(Model.requests)==count,(count,len(Model.requests))
def users(agent):return [entry['message'] for path in agent.glob('sessions/**/*.jsonl') for line in path.read_text(encoding='utf8').splitlines() if line.strip() for entry in [json.loads(line)] if entry.get('type')=='message' and entry.get('message',{}).get('role')=='user']
def user_text(message):
    content=message.get('content',[])
    return content if isinstance(content,str) else '\n'.join(item['text'] for item in content if item.get('type')=='text')
def assert_image():assert any(item.get('type')=='image_url' and item['image_url']['url'].startswith('data:image/') for message in Model.requests[4]['messages'] if isinstance(message.get('content'),list) for item in message['content'])
def run(binary,output,size,reference,disconnect=False):
    work=Path(tempfile.mkdtemp(prefix='pi-native-queue-send-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in [project,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
    Model.partial=disconnect
    reset();server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Model);threading.Thread(target=server.serve_forever,daemon=True).start();resources.helpers.fixture(agent,project,server.server_port,history=False)
    config=json.loads((agent/'models.json').read_text(encoding='utf8'));config['providers']['memory-fixture']['models'][0]['input']=['text','image'];(agent/'models.json').write_text(json.dumps(config),encoding='utf8');(agent/'native-ui.json').write_text(json.dumps({'version':1,'theme':'light','locale':'zh-CN'}),encoding='utf8');reference_agent=work/'reference-agent';shutil.copytree(agent,reference_agent)
    env=dict(os.environ)
    for name in list(env):
        if name.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in name.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(name,None)
    env.pop('NODE_PATH',None);env.pop('NODE_OPTIONS',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project))
    ledger=work/"native-stream.jsonl"
    if disconnect:env.update(PI_NATIVE_STREAM_DROP_LEDGER=str(ledger),NODE_OPTIONS='--import="'+(ROOT/"tests/fixtures/native-stream-preload.mjs").as_uri()+'"')
    launch=binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
        env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
        for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    def key(t,name,**kwargs):return {'t':t,'type':'key','name':name,**kwargs}
    def tap(t,name):return {'t':t,'type':'tap','key':name}
    def mark(t,name):return {'t':t,'type':'mark','name':name}
    def send(t,text,**kwargs):return [tap(t,'composer'),{'t':t+.2,'paste':text},key(t+.5,'Enter',**kwargs)]
    image=ROOT/'public/icons/icon-192.png'
    events=[*send(6,'first queue run'),mark(11,'first-running'),*send(12,'same'),*send(14,'same',alt=True),mark(17,'two-queued'),mark(23,'steer-delivered'),mark(29,'follow-up-delivered'),{'t':30,'type':'move','key':'message-text-2'},tap(31,'message-copy-2-0'),mark(33,'steer-copied'),{'t':34,'type':'move','key':'message-text-4'},tap(35,'message-copy-4-0'),mark(37,'follow-up-copied'),*send(42,'second queue run'),mark(47,'same-session-running'),tap(48,'composer'),{'t':48.2,'paste':'/literal queue image'},{'t':48.5,'paste':{'png':str(image)}},tap(51,'queue-follow-up'),mark(54,'image-queued'),mark(60,'image-delivered'),mark(68,'settled')]
    if disconnect:events.extend([{'t':24,'type':'move','key':'message-text-1-0'},tap(25,'message-copy-1-0'),mark(27,'reconnected-reply-copied')]);events.sort(key=lambda event:event['t'])
    script=work/'actions.json';script.write_text(json.dumps({'events':events}),encoding='utf8');log=output/f'{size}-queue-send.log'
    try:
        with log.open('w',encoding='utf8') as handle:
            process=subprocess.Popen([str(launch),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
            try:
                for marker in [event['name'] for event in events if event.get('type')=='mark']:
                    resources.wait_for(process,log,marker)
                    if marker=='first-running':
                        assert len(Model.requests)==1
                        if disconnect:
                            records=[json.loads(line) for line in ledger.read_text(encoding='utf8').splitlines()];print(json.dumps({'stream':records}),flush=True);assert any(record['type']=='drop' for record in records);assert any(record['type']=='native-context' for record in records),records
                    if marker=='reconnected-reply-copied':assert helpers.clipboard_text()=='Queue reply 1',repr(helpers.clipboard_text())
                    if marker=='two-queued':assert len(Model.requests)==1;Model.gates[0].set()
                    if marker=='steer-delivered':assert len(Model.requests)==2;Model.gates[1].set()
                    if marker=='follow-up-delivered':assert len(Model.requests)==3
                    if marker in ['steer-copied','follow-up-copied']:assert helpers.clipboard_text()=='same',repr(helpers.clipboard_text())
                    if marker=='follow-up-copied':Model.gates[2].set()
                    if marker=='same-session-running':assert len(Model.requests)==4
                    if marker=='image-queued':assert len(Model.requests)==4;Model.gates[3].set()
                    if marker=='image-delivered':assert len(Model.requests)==5;assert_image();Model.gates[4].set()
                    if marker=='settled':
                        assert len(Model.requests)==5;assert [user_text(message) for message in users(agent)]==['first queue run','same','same','second queue run','/literal queue image'];assert len(list(agent.glob('sessions/**/*.jsonl')))==1
                        rows=resources.helpers.sample([process.pid],samples=1);details=(rows[0] if isinstance(rows,list) else rows)['detail'];assert not any('msedgewebview2' in str(item).lower() for item in details)
                    resources.helpers.capture_native(process,output/f'{size}-{marker}.png');print(json.dumps({'size':size,'step':marker}),flush=True)
            except Exception:
                if process.poll() is None:resources.helpers.capture_native(process,output/f'{size}-failure.png')
                print('Retained fixture: '+str(work),flush=True);raise
            finally:
                for gate in Model.gates:gate.set()
                resources.helpers.close_window(process)
        if reference:
            reference_env=dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME='light')
            if disconnect:reference_env['PI_NATIVE_STREAM_DROP_LEDGER']=str(work/'reference-stream.jsonl')
            reset();electron=resources.helpers.Electron(reference_env,work)
            try:
                width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);electron.command('draft-set',text='first queue run');electron.command('composer-key',key='Enter');wait_requests(1)
                for alt in [False,True]:electron.command('draft-set',text='same');electron.command('composer-key',key='Enter',alt=alt)
                electron.command('queue-ready',text='same');electron.command('capture',path=str(output/f'{size}-electron-two-queued.png'));Model.gates[0].set();wait_requests(2);Model.gates[1].set();wait_requests(3);electron.command('capture',path=str(output/f'{size}-electron-same-delivered.png'));Model.gates[2].set();electron.command('agent-idle');assert [user_text(message) for message in users(reference_agent)]==['first queue run','same','same']
                electron.command('draft-set',text='second queue run');electron.command('composer-key',key='Enter');wait_requests(4);electron.command('images-add',paths=[str(image)]);electron.command('draft-set',text='/literal queue image');electron.command('composer-key',key='Enter',alt=True);electron.command('queue-ready',text='/literal queue image');electron.command('capture',path=str(output/f'{size}-electron-image-queued.png'));Model.gates[3].set();wait_requests(5);assert_image();Model.gates[4].set();electron.command('agent-idle');assert [user_text(message) for message in users(reference_agent)]==['first queue run','same','same','second queue run','/literal queue image']
                if disconnect:
                    records=[json.loads(line) for line in (work/'reference-stream.jsonl').read_text(encoding='utf8').splitlines()];drops=[record for record in records if record['type']=='drop'];assert len(drops)==1,records;assert any(record['type']=='subscribe' and record['ordinal']>drops[0]['ordinal'] for record in records),records
            finally:
                for gate in Model.gates:gate.set()
                electron.close()
        print(json.dumps({'size':size,'passed':['enter-steer','alt-enter-follow-up','same-text-delivered-twice','live-user-copy','same-session-next-run','queued-image-model-payload','literal-slash-prompt','no-browser']+(['forced-stream-drop','sdk-context-reconnect','complete-reply-after-reconnect','no-prompt-resubmission'] if disconnect else [])+(['same-as-original'] if reference else []),'workspace':str(work)},ensure_ascii=False),flush=True)
    finally:
        for gate in Model.gates:gate.set()
        server.shutdown();server.server_close()
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda value:Path(value).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/queue-send');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');p.add_argument('--disconnect',action='store_true');args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.reference,args.disconnect)
