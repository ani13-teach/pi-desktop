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
spec=importlib.util.spec_from_file_location('queue_helpers',ROOT/'tests/native-plugin-window.py');helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers);resources=helpers.resources

class GatedModel(resources.helpers.MockModel):
    entered=threading.Event()
    gate=threading.Event()
    requests=[]
    disconnects=0
    def do_POST(self):
        self.entered.set()
        if not self.gate.wait(50):raise TimeoutError('Queue model gate timed out')
        try:super().do_POST()
        except ConnectionError:type(self).disconnects+=1

def users(agent):
    return [entry['message'] for path in agent.glob('sessions/**/*.jsonl') for line in path.read_text(encoding='utf8').splitlines() if line.strip() for entry in [json.loads(line)] if entry.get('type')=='message' and entry.get('message',{}).get('role')=='user']
def run(binary,output,size,reference):
    work=Path(tempfile.mkdtemp(prefix='pi-native-queue-window-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in [project,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
    model=GatedModel;model.requests=[];model.disconnects=0;model.entered.clear();model.gate.clear();server=http.server.ThreadingHTTPServer(('127.0.0.1',0),model);threading.Thread(target=server.serve_forever,daemon=True).start()
    resources.helpers.fixture(agent,project,server.server_port,history=False)
    (agent/'native-ui.json').write_text(json.dumps({'version':1,'theme':'light','locale':'zh-CN'}),encoding='utf8')
    extensions=agent/'extensions';extensions.mkdir(exist_ok=True)
    (extensions/'queue-fixture.ts').write_text('export default function(pi){let queued=false;pi.on("agent_start",()=>{if(queued)return;queued=true;pi.sendUserMessage("排队甲",{deliverAs:"followUp"});pi.sendUserMessage("排队乙",{deliverAs:"followUp"});});}\n',encoding='utf8')
    reference_agent=work/'reference-agent';shutil.copytree(agent,reference_agent)
    env=dict(os.environ)
    for name in list(env):
        if name.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in name.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(name,None)
    env.pop('NODE_PATH',None);env.pop('NODE_OPTIONS',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project))
    launch=binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
        env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
        for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    def key(t,name,**kwargs):return {'t':t,'type':'key','name':name,**kwargs}
    def tap(t,name):return {'t':t,'type':'tap','key':name}
    def mark(t,name):return {'t':t,'type':'mark','name':name}
    expected='排队甲\n\n排队乙\n\n后来的草稿';events=[tap(6,'composer'),{'t':6.3,'paste':'Main queue witness'},key(6.8,'Enter'),mark(12,'queued-visible'),tap(13,'composer'),{'t':13.3,'paste':'后来的草稿'},tap(16,'queue-recall'),mark(19,'queue-recalled'),key(20,'a',cmd=True),key(20.2,'c',cmd=True),mark(22,'restored-copied'),mark(33,'settled')]
    script=work/'actions.json';script.write_text(json.dumps({'events':events}),encoding='utf8');log=output/f'{size}-queue.log'
    try:
        with log.open('w',encoding='utf8') as handle:
            process=subprocess.Popen([str(launch),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
            try:
                for marker in ['queued-visible','queue-recalled','restored-copied','settled']:
                    resources.wait_for(process,log,marker)
                    if marker=='queued-visible':assert model.entered.is_set(),'Local model was not reached';assert not model.requests
                    if marker=='restored-copied':assert helpers.clipboard_text().replace('\r\n','\n')==expected,repr(helpers.clipboard_text());model.gate.set()
                    if marker=='settled':
                        assert len(model.requests)==1,len(model.requests);assert len(users(agent))==1,users(agent)
                        rows=resources.helpers.sample([process.pid],samples=1);details=(rows[0] if isinstance(rows,list) else rows)['detail'];assert not any('msedgewebview2' in str(item).lower() for item in details)
                    resources.helpers.capture_native(process,output/f'{size}-{marker}.png');print(json.dumps({'size':size,'step':marker}),flush=True)
            except Exception:
                if process.poll() is None:resources.helpers.capture_native(process,output/f'{size}-failure.png')
                print('Retained fixture: '+str(work),flush=True);raise
            finally:model.gate.set();resources.helpers.close_window(process)
        if reference:
            model.gate.clear();model.entered.clear();electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME='light'),work)
            try:
                width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);electron.command('draft-set',text='Main queue witness');electron.command('composer-key',key='Enter');electron.command('queue-ready',text='排队甲');assert model.entered.wait(10)
                electron.command('capture',path=str(output/f'{size}-electron-queued.png'));electron.command('draft-set',text='后来的草稿');electron.command('queue-recall');electron.command('composer-settled',value=expected);assert electron.command('composer-value')==expected;electron.command('capture',path=str(output/f'{size}-electron-recalled.png'));model.gate.set()
                deadline=time.monotonic()+10
                while len(model.requests)<2 and time.monotonic()<deadline:time.sleep(.1)
                time.sleep(1);assert len(model.requests)==2,len(model.requests);assert len(users(reference_agent))==1,users(reference_agent)
            finally:model.gate.set();electron.close()
        assert model.disconnects==0,model.disconnects
        print(json.dumps({'size':size,'passed':['real-sdk-follow-up-queue','original-get-state','clear-queue-recall','new-draft-preserved','no-implicit-send','recalled-text-not-delivered','no-browser']+(['same-as-original'] if reference else []),'workspace':str(work)},ensure_ascii=False),flush=True)
    finally:model.gate.set();server.shutdown();server.server_close()
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda value:Path(value).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/queue');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.reference)
