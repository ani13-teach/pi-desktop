import argparse
import ctypes
import ctypes.wintypes as wt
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
import uuid
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('activity_helpers',ROOT/'tests/native-plugin-window.py');helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers);resources=helpers.resources
NAME='Background activity fixture'
class Model(resources.helpers.MockModel):
    gate=threading.Event()
    partial=False
    def do_POST(self):
        if not self.partial:
            if not self.gate.wait(40):self.send_error(504);return
            super().do_POST();return
        body=json.loads(self.rfile.read(int(self.headers.get('Content-Length','0'))));type(self).requests.append(body);self.send_response(200);self.send_header('Content-Type','text/event-stream');self.end_headers()
        def chunk(text,finish=None):
            value={'id':'activity-fixture','object':'chat.completion.chunk','created':int(time.time()),'model':body['model'],'choices':[{'index':0,'delta':{'content':text} if text else {},'finish_reason':finish}]}
            self.wfile.write(('data: '+json.dumps(value)+'\n\n').encode());self.wfile.flush()
        chunk('Background partial reply. ')
        if self.gate.wait(40):chunk('Completed.');chunk('', 'stop');self.wfile.write(b'data: [DONE]\n\n');self.wfile.flush()
def minimize(process,value):
    user=ctypes.WinDLL("user32",use_last_error=True);user.GetWindowThreadProcessId.argtypes=[wt.HWND,ctypes.POINTER(wt.DWORD)];user.ShowWindow.argtypes=[wt.HWND,ctypes.c_int]
    @ctypes.WINFUNCTYPE(wt.BOOL,wt.HWND,wt.LPARAM)
    def each(window,_):
        pid=wt.DWORD();user.GetWindowThreadProcessId(window,ctypes.byref(pid))
        if pid.value==process.pid:user.ShowWindow(window,6 if value else 9)
        return True
    user.EnumWindows(each,0)
def run(binary,output,size,reference,resume=False,draft=False,audio=False,reference_only=False):
    work=Path(tempfile.mkdtemp(prefix='pi-native-session-activity-'));project=work/'中文项目';agent=work/'agent';home=work/'home'
    for path in [project,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
    Model.requests=[];Model.partial=resume;Model.gate.clear();server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Model);threading.Thread(target=server.serve_forever,daemon=True).start()
    session=resources.helpers.fixture(agent,project,server.server_port,history=True);background=str(uuid.uuid4());history=agent/'sessions/memory-fixture/history.jsonl';entries=[json.loads(line) for line in history.read_text(encoding='utf8').splitlines()];entries[0]['id']=background;entries.append({'type':'session_info','id':'background-name','parentId':entries[-1]['id'],'timestamp':'2026-01-01T00:00:00.000Z','name':NAME});background_file=history.with_name('background.jsonl');background_file.write_text(''.join(json.dumps(entry)+'\n' for entry in entries),encoding='utf8')
    if draft:
        from PIL import Image
        draft_image=work/'draft-image.png';Image.new('RGB',(128,64),'#2563eb').save(draft_image);models=json.loads((agent/'models.json').read_text(encoding='utf8'));models['providers']['memory-fixture']['models'][0]['input']=['text','image'];(agent/'models.json').write_text(json.dumps(models),encoding='utf8')
    ledger=work/'activity.jsonl';extension=agent/'extensions/activity-fixture.ts';extension.parent.mkdir()
    config=json.dumps({'id':background,'file':str(background_file),'ledger':str(ledger),'cwd':str(project),'agent':str(agent)})
    extension.write_text('''import {appendFileSync} from "node:fs";
import {createAgentSession,SessionManager} from "@earendil-works/pi-coding-agent";
const fixture=%s;
const record=value=>appendFileSync(fixture.ledger,JSON.stringify({at:Date.now(),...value})+"\\n");
export default function(pi){pi.on("session_start",(_event,ctx)=>{
record({type:"start",id:ctx.sessionManager.getSessionId()});
if(ctx.sessionManager.getSessionId()===fixture.id||globalThis.__piActivityFixtureStarted)return;
globalThis.__piActivityFixtureStarted=true;
setTimeout(async()=>{try{
const registry=globalThis.__piSessions;
const parent=[...registry.values()].find(session=>session.sessionId===ctx.sessionManager.getSessionId());
if(!parent)throw new Error("Parent runtime missing");
const {session:inner}=await createAgentSession({cwd:fixture.cwd,agentDir:fixture.agent,sessionManager:SessionManager.open(fixture.file)});
const session=new parent.constructor(inner);
registry.set(fixture.id,session);session.onDestroy(()=>registry.delete(fixture.id));session.start();session.beginExtensionBinding();
await session.ensureReadyAndTouch();await session.send({type:"prompt",message:"background activity fixture"});record({type:"sent",running:session.isRunning()});
}catch(error){record({type:"error",error:String(error)});}},1500);
});}
'''%config,encoding='utf8')
    (agent/'native-ui.json').write_text(json.dumps({'version':1,'theme':'light','locale':'zh-CN','unknown':{'preserved':True}}),encoding='utf8')
    reference_agent=work/'reference-agent';reference_ledger=work/'reference-activity.jsonl'
    if reference:
        shutil.copytree(agent,reference_agent);path=reference_agent/'extensions/activity-fixture.ts';path.write_text(path.read_text(encoding='utf8').replace(json.dumps(str(ledger)),json.dumps(str(reference_ledger))).replace(json.dumps(str(background_file)),json.dumps(str(reference_agent/'sessions/memory-fixture/background.jsonl'))).replace(json.dumps(str(agent)),json.dumps(str(reference_agent))),encoding='utf8')
    env=dict(os.environ)
    for name in list(env):
        if name.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in name.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(name,None)
    env.pop('NODE_PATH',None);env.pop('NODE_OPTIONS',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project),PI_NATIVE_SESSION=session)
    probe=work/"playback.jsonl"
    if audio:env["PI_NATIVE_AUDIO_PROBE"]=str(probe)
    def audio_count():
        rows=[json.loads(line) for line in probe.read_text(encoding="utf8").splitlines()] if probe.exists() else [];assert all(row["ok"] for row in rows),rows;return len(rows)
    launch=binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
        env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
        for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    first=[{'t':6,'type':'tap','key':'composer'},{'t':6.2,'paste':'/session'},{'t':6.6,'type':'key','name':'Enter'},{'t':24,'type':'move','key':'session-running-'+background},{'t':25,'type':'mark','name':'background-running'},{'t':34,'type':'move','key':'session-unread-'+background},{'t':35,'type':'mark','name':'background-unread'}]
    if resume:first=first[:5]+[{'t':26,'type':'tap','key':'session-running-'+background},{'t':29,'type':'move','key':'message-text-49-0'},{'t':30,'type':'move','key':'queue-steer'},{'t':31,'type':'mark','name':'background-resumed'},{'t':32,'type':'tap','key':'new-session'},{'t':34,'type':'move','key':'new-session-brand'},{'t':35,'type':'mark','name':'new-while-background'},{'t':42,'type':'move','key':'session-unread-'+background},{'t':43,'type':'mark','name':'background-unread'}]
    if draft:first=sorted(first+[{'t':31.1,'type':'tap','key':'composer'},{'t':31.2,'paste':'background draft'},{'t':31.3,'paste':{'png':str(draft_image)}}],key=lambda event:event['t'])+[{'t':44,'type':'tap','key':'session-unread-'+background},{'t':47,'type':'tap','key':'composer'},{'t':47.2,'type':'key','name':'a','cmd':True},{'t':47.4,'type':'key','name':'c','cmd':True},{'t':48,'type':'move','key':'remove-image-0'},{'t':49,'type':'mark','name':'draft-restored'}]
    restart=[{'t':6,'type':'move','key':'session-unread-'+background},{'t':7,'type':'mark','name':'unread-restored'},{'t':8,'type':'tap','key':'session-unread-'+background},{'t':11,'type':'mark','name':'background-selected'}]
    try:
        for index,events in enumerate([] if reference_only else [first] if draft else [first,restart]):
            script=work/f'actions-{index}.json';script.write_text(json.dumps({'events':events}),encoding='utf8');log=output/f'{size}-activity-{index}.log'
            with log.open('w',encoding='utf8') as handle:
                process=subprocess.Popen([str(launch),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
                try:
                    for event in events:
                        if event.get('type')!='mark':continue
                        marker=event['name'];resources.wait_for(process,log,marker)
                        if audio:assert audio_count()==(1 if marker in ['background-unread','unread-restored','background-selected','draft-restored'] else 0),(marker,audio_count())
                        if marker=='background-running':
                            resources.helpers.capture_native(process,output/f'{size}-{marker}.png')
                            if not resume:
                                minimize(process,True);Model.gate.set();time.sleep(4.5);assert background not in json.loads((agent/'native-ui.json').read_text(encoding='utf8')).get('unreadSessions',[]),'Hidden window continued polling'
                                if audio:assert audio_count()==0,'Hidden window replayed completion sound'
                                minimize(process,False)
                        elif marker in ['background-resumed','new-while-background']:
                            assert len(Model.requests)==1
                            if marker=='new-while-background':Model.gate.set()
                        else:
                            value=json.loads((agent/'native-ui.json').read_text(encoding='utf8'));assert value['unknown']=={'preserved':True};assert (background in value.get('unreadSessions',[]))==(marker in ['background-unread','unread-restored']),value
                            assert len(Model.requests)==1,len(Model.requests)
                            if marker=='draft-restored':assert helpers.clipboard_text()=='background draft',helpers.clipboard_text()
                        records=[json.loads(line) for line in ledger.read_text(encoding='utf8').splitlines()];assert not any(record['type']=='error' for record in records),records;assert len([record for record in records if record['type']=='start'])==2,records;assert {record['id'] for record in records if record['type']=='start'}=={session,background},records
                        if marker!='background-running':resources.helpers.capture_native(process,output/f'{size}-{marker}.png')
                        print(json.dumps({'size':size,'step':marker}),flush=True)
                except Exception:
                    if process.poll() is None:resources.helpers.capture_native(process,output/f'{size}-failure.png')
                    print('Retained fixture: '+str(work),flush=True);raise
                finally:resources.helpers.close_window(process)
        if reference:
            Model.requests=[];Model.gate.clear();electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME='light'),work)
            try:
                width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);
                if audio:electron.command('audio-monitor');electron.command('audio-toggle');electron.command('audio-toggle')
                electron.command('draft-set',text='/session');electron.command('composer-key',key='Enter');electron.command('session-activity',name=NAME,state='running');electron.command('capture',path=str(output/f'{size}-electron-running.png'));
                if resume:
                    electron.command('session-activity',name=NAME,state='running',activate=True);electron.command('agent-running');electron.command('capture',path=str(output/f'{size}-electron-resumed.png'));assert 'Background partial reply.' in electron.command('status')['text']
                    if draft:electron.command('draft-set',text='background draft');electron.command('images-add',paths=[str(draft_image)])
                    electron.command('chat-new');assert len(Model.requests)==1
                Model.gate.set();electron.command('session-activity',name=NAME,state='unread');
                if audio:electron.command('audio-count',expected=2)
                electron.command('capture',path=str(output/f'{size}-electron-unread.png'));electron.command('session-activity',name=NAME,state='unread',activate=True);electron.command('session-activity',name=NAME,state='read');assert len(Model.requests)==1;assert len([record for line in reference_ledger.read_text(encoding='utf8').splitlines() for record in [json.loads(line)] if record['type']=='start'])==2
                if not reference_only:assert len([record for line in ledger.read_text(encoding='utf8').splitlines() for record in [json.loads(line)] if record['type']=='start'])==2
                if draft:
                    assert electron.command('composer-value')=='background draft';assert electron.command('draft-images')==1;electron.command('capture',path=str(output/f'{size}-electron-draft-restored.png'))
            finally:electron.close()
        print(json.dumps({'size':size,'passed':['real-sdk-background-run','running-indicator','background-completion-unread','selection-clears-unread','unknown-preferences-preserved','dormant-not-activated']+([] if draft else ['unread-restart'])+(['running-session-resubscribed','partial-reply-restored','no-prompt-resubmission','new-session-does-not-abort-background'] if resume else ['minimized-poll-paused'])+(['text-image-draft-restored'] if draft else [])+(['native-background-sound-once'] if audio else [])+(['original-background-double-tone'] if audio and reference else [])+(['no-audio-replay-on-restart'] if audio and not draft else [])+(['same-as-original'] if reference else []),'workspace':str(work)}),flush=True)
    finally:Model.gate.set();server.shutdown();server.server_close()
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda value:Path(value).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/session-activity');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');p.add_argument('--resume',action='store_true');p.add_argument('--draft',action='store_true');p.add_argument('--audio',action='store_true');p.add_argument('--reference-only',action='store_true');args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.reference or args.reference_only,args.resume,args.draft,args.audio,args.reference_only)
