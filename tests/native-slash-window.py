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
spec=importlib.util.spec_from_file_location('slash_helpers',ROOT/'tests/native-plugin-window.py');helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers);resources=helpers.resources

def run(binary,output,size,reference,fresh,reclaimed=False):
    work=Path(tempfile.mkdtemp(prefix='pi-native-slash-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in [project,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
    model=resources.helpers.MockModel;model.requests=[];server=http.server.ThreadingHTTPServer(('127.0.0.1',0),model);threading.Thread(target=server.serve_forever,daemon=True).start()
    session=resources.helpers.fixture(agent,project,server.server_port,history=True);history=agent/'sessions/memory-fixture/history.jsonl';entries=[json.loads(line) for line in history.read_text(encoding='utf8').splitlines()];entries[2]['parentId']='initial-thinking';entries.insert(2,{'type':'thinking_level_change','id':'initial-thinking','parentId':'model','timestamp':'2026-01-01T00:00:00.000Z','thinkingLevel':'off'});source=''.join(json.dumps(entry)+'\n' for entry in entries);history.write_text(source,encoding='utf8');last=entries[-1]['message']['content'][0]['text'].strip().replace('\n','\r\n')
    for name,dormant in [('aaa-dormant',True),('zzz-active',False)]:
        path=agent/'skills'/name/'SKILL.md';path.parent.mkdir(parents=True);path.write_text('---\nname: '+name+'\ndescription: 原技能中文说明\ndisable-model-invocation: '+str(dormant).lower()+'\n---\n技能正文\n',encoding='utf8')
    prompts=agent/'prompts';prompts.mkdir();(prompts/'palette-template.md').write_text('---\ndescription: 原提示词模板\n---\n模板 $ARGUMENTS\n',encoding='utf8');extensions=agent/'extensions';extensions.mkdir();ledger=work/'sessions.jsonl'
    (extensions/'palette-fixture.ts').write_text('import {appendFileSync} from "node:fs";\nexport default function(pi){ pi.registerCommand("palette-extension",{description:"原扩展命令",handler:async()=>{}}); pi.on("session_start",async (_event,ctx)=>{appendFileSync('+json.dumps(str(ledger))+',JSON.stringify({type:"start",id:ctx.sessionManager.getSessionId()})+"\\n");await new Promise(resolve=>setTimeout(resolve,1500));});pi.on("session_shutdown",(_event,ctx)=>{appendFileSync('+json.dumps(str(ledger))+',JSON.stringify({type:"shutdown",id:ctx.sessionManager.getSessionId()})+"\\n");});}\n',encoding='utf8')
    (agent/'native-ui.json').write_text(json.dumps({'version':1,'theme':'light','locale':'zh-CN'}),encoding='utf8')
    reference_agent=work/'reference-agent';reference_ledger=work/'reference-sessions.jsonl'
    if reclaimed:
        shutil.copytree(agent,reference_agent);path=reference_agent/'extensions/palette-fixture.ts';path.write_text(path.read_text(encoding='utf8').replace(json.dumps(str(ledger)),json.dumps(str(reference_ledger))),encoding='utf8')
    env=dict(os.environ)
    for name in list(env):
        if name.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in name.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(name,None)
    env.pop('NODE_PATH',None);env.pop('NODE_OPTIONS',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project))
    if reclaimed:env['PI_DESKTOP_IDLE_TIMEOUT_MS']='5000'
    if not fresh:env['PI_NATIVE_SESSION']=session
    launch=binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
        env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
        for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    def key(t,name,**kwargs):return {'t':t,'type':'key','name':name,**kwargs}
    def mark(t,name):return {'t':t,'type':'mark','name':name}
    def paste(t,value):return {'t':t,'paste':value}
    def copy(t):return [key(t,'a',cmd=True),key(t+.2,'c',cmd=True)]
    if fresh:events=[{'t':6,'type':'tap','key':'composer'},paste(6.3,'/session'),key(6.9,'Enter'),mark(12,'fresh-stats'),{'t':14,'type':'tap','key':'session-copy-id'},mark(16,'fresh-id')]
    else:events=[{'t':6,'type':'tap','key':'composer'},paste(6.3,'/'),mark(11,'all-groups'),key(13,'Right'),key(13.3,'Down'),key(14,'Tab'),*copy(15),mark(17,'grid-completed'),paste(19,'/skill:'),mark(23,'skill-order'),key(25,'Tab'),*copy(26),mark(28,'active-skill-completed'),paste(30,'/copy'),key(33,'Enter'),mark(36,'exact-copy-ran'),paste(38,'/zz-no-such-command'),mark(41,'empty-results'),key(43,'Escape'),*copy(44),mark(46,'escape-preserved'),paste(48,'/palette-extension'),key(51,'Tab'),*copy(52),mark(54,'extension-completed')]
    if reclaimed:events.extend([{'t':18,'type':'tap','key':'session-stats-toggle'},{'t':20,'type':'tap','key':'composer'},paste(20.2,'/session'),key(20.6,'Enter'),mark(26,'recreated-stats'),{'t':27,'type':'tap','key':'session-copy-id'},mark(29,'recreated-id'),{'t':30,'type':'tap','key':'session-stats-toggle'},{'t':38,'type':'tap','key':'composer'},paste(38.2,'after inspection idle'),key(38.6,'Enter'),mark(46,'reclaimed-first-prompt'),{'t':51,'type':'tap','key':'composer'},paste(51.2,'after promoted idle'),key(51.6,'Enter'),mark(59,'promoted-session-restored')])
    script=work/'actions.json';script.write_text(json.dumps({'events':events}),encoding='utf8');log=output/f'{size}-slash.log';grid=None
    try:
        with log.open('w',encoding='utf8') as handle:
            process=subprocess.Popen([str(launch),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
            try:
                for marker in [event['name'] for event in events if event.get('type')=='mark']:
                    resources.wait_for(process,log,marker);assert len(model.requests)==(1 if marker=='reclaimed-first-prompt' else 2 if marker=='promoted-session-restored' else 0),'Unexpected model request count';assert history.read_text(encoding='utf8')==source
                    if marker=='grid-completed':grid=helpers.clipboard_text();assert grid in ['/name ','/reload '],grid
                    if marker=='active-skill-completed':assert helpers.clipboard_text()=='/skill:zzz-active ',helpers.clipboard_text()
                    if marker=='exact-copy-ran':assert helpers.clipboard_text()==last,helpers.clipboard_text()[:80]
                    if marker=='escape-preserved':assert helpers.clipboard_text()=='/zz-no-such-command'
                    if marker=='extension-completed':assert helpers.clipboard_text()=='/palette-extension '
                    if marker=='fresh-id':
                        import uuid
                        created=helpers.clipboard_text();uuid.UUID(created);assert created!=session;ids={json.loads(line)['id'] for line in ledger.read_text(encoding='utf8').splitlines()};assert ids=={created},ids
                    if marker=='recreated-id':
                        records=[json.loads(line) for line in ledger.read_text(encoding='utf8').splitlines()];recreated=helpers.clipboard_text();uuid.UUID(recreated);assert recreated!=created;assert {record['id'] for record in records if record['type']=='start'}=={created,recreated};assert any(record['type']=='shutdown' and record['id']==created for record in records)
                    if marker in ['reclaimed-first-prompt','promoted-session-restored']:
                        records=[json.loads(line) for line in ledger.read_text(encoding='utf8').splitlines()];started=[record['id'] for record in records if record['type']=='start'];assert len(set(started))==3,started;assert len(started)==(3 if marker=='reclaimed-first-prompt' else 4),started;new_files=[path for path in agent.glob('sessions/**/*.jsonl') if path!=history];assert len(new_files)==1,new_files;prompts=[entry['message'] for line in new_files[0].read_text(encoding='utf8').splitlines() for entry in [json.loads(line)] if entry.get('type')=='message' and entry.get('message',{}).get('role')=='user'];assert len(prompts)==len(model.requests)
                    resources.helpers.capture_native(process,output/f'{size}-{marker}.png');print(json.dumps({'size':size,'step':marker}),flush=True)
            except Exception:
                if process.poll() is None:resources.helpers.capture_native(process,output/f'{size}-failure.png')
                print('Retained fixture: '+str(work),flush=True);raise
            finally:resources.helpers.close_window(process)
        if reference and not fresh:
            electron=resources.helpers.Electron(dict(env,PI_COMPARE_THEME='light'),work)
            try:
                width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);electron.command('draft-set',text='/');electron.command('composer-ready',text='palette-extension');electron.command('capture',path=str(output/f'{size}-electron-all-groups.png'));electron.command('composer-key',key='ArrowRight');electron.command('composer-key',key='ArrowDown');electron.command('composer-key',key='Tab');assert electron.command('composer-value')==grid
                electron.command('draft-set',text='/skill:');electron.command('composer-ready',text='zzz-active');electron.command('capture',path=str(output/f'{size}-electron-skills.png'));electron.command('composer-key',key='Tab');assert electron.command('composer-value')=='/skill:zzz-active ';assert not model.requests
            finally:electron.close()
        if reference and reclaimed:
            model.requests=[];electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME='light'),work)
            try:
                width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height)
                for index,command_text in enumerate(['/session','/session','after inspection idle','after promoted idle']):
                    electron.command('draft-set',text=command_text);electron.command('composer-key',key='Enter');electron.command('composer-settled',value='')
                    if index>=2:electron.command('agent-idle')
                    if index<3:
                        deadline=time.monotonic()+25
                        while True:
                            records=[json.loads(line) for line in reference_ledger.read_text(encoding='utf8').splitlines()];current=[record['id'] for record in records if record['type']=='start'][-1]
                            if any(record['type']=='shutdown' and record['id']==current for record in records):break
                            assert time.monotonic()<deadline,records
                            time.sleep(.2)
                records=[json.loads(line) for line in reference_ledger.read_text(encoding='utf8').splitlines()];started=[record['id'] for record in records if record['type']=='start'];assert len(set(started))==3,started;assert len(started)==4,started;assert len(model.requests)==2;assert any(record['type']=='shutdown' for record in records);electron.command('capture',path=str(output/f'{size}-electron-reclaimed.png'))
            finally:electron.close()
        print(json.dumps({'size':size,'fresh':fresh,'reclaimed':reclaimed,'passed':(['inspection-no-model-request','sdk-idle-shutdown','single-recreation','first-prompt-after-reclaim','promoted-session-id-reused','two-real-model-requests']+(['same-as-original'] if reference else [])) if reclaimed else ['no-model-request','history-preserved','new-session-single-start' if fresh else 'grid-navigation-skills-builtins-extensions'],'workspace':str(work)},ensure_ascii=False),flush=True)
    finally:server.shutdown();server.server_close()
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda value:Path(value).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/slash');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');p.add_argument('--fresh',action='store_true');p.add_argument('--reclaimed',action='store_true');args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.reference,args.fresh or args.reclaimed,args.reclaimed)
