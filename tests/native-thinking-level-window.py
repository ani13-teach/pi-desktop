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
spec=importlib.util.spec_from_file_location('level_helpers',ROOT/'tests/native-plugin-window.py');helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers);resources=helpers.resources

def run(binary,output,size,reference,fresh=False,pinned=False,choose=False,during=False,pick_model=False):
    work=Path(tempfile.mkdtemp(prefix='pi-native-thinking-level-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in [project,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
    model=resources.helpers.MockModel;model.requests=[];server=http.server.ThreadingHTTPServer(('127.0.0.1',0),model);threading.Thread(target=server.serve_forever,daemon=True).start()
    session=resources.helpers.fixture(agent,project,server.server_port,history=not fresh);history=agent/'sessions/memory-fixture/history.jsonl'
    if not fresh:
        entries=[json.loads(line) for line in history.read_text(encoding='utf8').splitlines()][:6];entries.append({'type':'thinking_level_change','id':'thinking-high','parentId':entries[-1]['id'],'timestamp':'2026-01-01T00:00:00.000Z','thinkingLevel':'high'});history.write_text(''.join(json.dumps(entry,ensure_ascii=False)+'\n' for entry in entries),encoding='utf8')
    else:
        settings=json.loads((agent/'settings.json').read_text(encoding='utf8'));settings['defaultThinkingLevel']='off' if pinned else 'high'
        if pinned:settings['enabledModels']=['memory-fixture/fixture-model:high']
        (agent/'settings.json').write_text(json.dumps(settings),encoding='utf8')
    ledger=work/'startup.jsonl';reference_ledger=work/'reference-startup.jsonl'
    if during:
        extension=agent/'extensions/startup-delay.ts';extension.parent.mkdir(exist_ok=True);extension.write_text('import {appendFileSync} from "node:fs";export default function(pi){pi.on("session_start",async(_event,ctx)=>{appendFileSync('+json.dumps(str(ledger))+',JSON.stringify({id:ctx.sessionManager.getSessionId()})+"\\n");await new Promise(resolve=>setTimeout(resolve,2200));});}',encoding='utf8')
    config=json.loads((agent/'models.json').read_text(encoding='utf8'));config['providers']['memory-fixture']['models'][0]['reasoning']=True
    if pick_model:config['providers']['memory-fixture']['models'].append(dict(config['providers']['memory-fixture']['models'][0],id='second-model',name='Second fixture'))
    (agent/'models.json').write_text(json.dumps(config),encoding='utf8');(agent/'native-ui.json').write_text(json.dumps({'version':1,'theme':'light','locale':'zh-CN'}),encoding='utf8');reference_agent=work/'reference-agent';shutil.copytree(agent,reference_agent)
    if during:
        extension=reference_agent/'extensions/startup-delay.ts';extension.write_text(extension.read_text(encoding='utf8').replace(json.dumps(str(ledger)),json.dumps(str(reference_ledger))),encoding='utf8')
    env=dict(os.environ)
    for key in list(env):
        if key.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in key.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
    env.pop('NODE_PATH',None);env.pop('NODE_OPTIONS',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project),PI_NATIVE_SESSION=session)
    if fresh:env.pop('PI_NATIVE_SESSION',None)
    launch=binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
        env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
        for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    prompt='保持历史会话中的 high 思考级别。'
    events=[{'t':6,'type':'mark','name':'thinking-high-loaded'},{'t':8,'type':'tap','key':'composer'},{'t':8.3,'paste':prompt},{'t':9,'type':'key','name':'Enter'},{'t':17,'type':'mark','name':'thinking-high-sent'}]
    if choose or pick_model:
        trigger='chat-model-picker-trigger' if pick_model else 'thinking-select-trigger';option='model-picker-option-'+json.dumps(['memory-fixture','second-model'],separators=(',',':')) if pick_model else 'thinking-option-low'
        controls=[{'t':6.5,'type':'tap','key':trigger},{'t':6.8,'type':'mark','name':'startup-choice-menu-open'},{'t':7.2,'type':'tap','key':option}]
        if during:controls=[{'t':6,'type':'tap','key':'composer'},{'t':6.1,'paste':'/'}]+controls
        events=events[:1]+controls+[{'t':8,'type':'tap','key':'composer'},{'t':8.15,'type':'key','name':'a','cmd':True}]+events[2:]
    script=work/'actions.json';script.write_text(json.dumps({'events':events}),encoding='utf8');log=output/f'{size}-thinking-level.log'
    try:
        with log.open('w',encoding='utf8') as handle:
            process=subprocess.Popen([str(launch),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
            try:
                for marker in ['thinking-high-loaded']+(['startup-choice-menu-open'] if choose or pick_model else [])+['thinking-high-sent']:
                    resources.wait_for(process,log,marker)
                    if marker in ['thinking-high-loaded','startup-choice-menu-open']:assert not model.requests
                    else:
                        assert len(model.requests)==1,len(model.requests);assert (model.requests[0].get('reasoning_effort')=='low' if choose else model.requests[0].get('reasoning_effort')=='high'),{'keys':list(model.requests[0]),'effort':model.requests[0].get('reasoning_effort')}
                        files=list(agent.glob('sessions/**/*.jsonl')) if fresh else [history];assert len(files)==1,files;values=[json.loads(line) for line in files[0].read_text(encoding='utf8').splitlines()];assert [entry.get('thinkingLevel') for entry in values if entry.get('type')=='thinking_level_change'][-1]==('low' if choose else 'high')
                        if not choose:assert all(entry.get('thinkingLevel')=='high' for entry in values if entry.get('type')=='thinking_level_change')
                        if pick_model:assert model.requests[0]['model']=='second-model';assert [entry['modelId'] for entry in values if entry.get('type')=='model_change'][-1]=='second-model'
                        if during:assert len(ledger.read_text(encoding='utf8').splitlines())==1
                    resources.helpers.capture_native(process,output/f'{size}-{marker}.png');print(json.dumps({'size':size,'step':marker}),flush=True)
            except Exception:
                if process.poll() is None:resources.helpers.capture_native(process,output/f'{size}-failure.png')
                print('Retained fixture: '+str(work),flush=True);raise
            finally:resources.helpers.close_window(process)
        if reference:
            electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME='light'),work)
            try:
                width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);electron.command('capture',path=str(output/f'{size}-electron-thinking-loaded.png'))
                if choose or pick_model:
                    if during:electron.command('draft-set',text='/');time.sleep(.5)
                    electron.command('model-picker-open' if pick_model else 'thinking-open');electron.command('capture',path=str(output/f'{size}-electron-choice-menu.png'))
                    if pick_model:electron.command('model-picker-choose',name='Second fixture')
                    else:electron.command('thinking-choose',level='low')
                electron.command('draft-set',text=prompt);electron.command('composer-key',key='Enter');deadline=time.monotonic()+30
                while len(model.requests)<2 and time.monotonic()<deadline:time.sleep(.1)
                assert len(model.requests)==2;assert model.requests[1].get('reasoning_effort')==model.requests[0].get('reasoning_effort');assert model.requests[1]['model']==model.requests[0]['model'];
                if during:assert len(reference_ledger.read_text(encoding='utf8').splitlines())==1
                electron.command('capture',path=str(output/f'{size}-electron-thinking-sent.png'))
            finally:electron.close()
        print(json.dumps({'size':size,'fresh':fresh,'pinned':pinned,'choose':choose,'during':during,'pick_model':pick_model,'passed':['creation-inflight-model-applied' if pick_model and during else 'explicit-model-applied' if pick_model else 'creation-inflight-thinking-applied' if during else 'explicit-thinking-overrides-scope' if choose and pinned else 'explicit-thinking-applied' if choose else 'scope-thinking-inherited' if pinned else 'default-thinking-inherited' if fresh else 'loaded-thinking-restored','actual-model-reasoning-effort','explicit-low-persisted' if choose else 'no-off-writeback']+(['same-as-original'] if reference else []),'workspace':str(work)},ensure_ascii=False),flush=True)
    finally:server.shutdown();server.server_close()
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda value:Path(value).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/thinking-level');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');p.add_argument('--fresh',action='store_true');p.add_argument('--pinned',action='store_true');p.add_argument('--choose',action='store_true');p.add_argument('--during',action='store_true');p.add_argument('--pick-model',action='store_true');args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.reference,args.fresh or args.pinned or args.choose or args.during or args.pick_model,args.pinned,args.choose or (args.during and not args.pick_model),args.during,args.pick_model)
