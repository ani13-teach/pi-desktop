import argparse
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading
import http.server
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('automode_window_helpers',ROOT/'tests/native-automode-window.py');helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers);resources=helpers.resources

def run(binary,output,size):
    work=Path(tempfile.mkdtemp(prefix='pi-native-auto-runtime-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in [project,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
    server=http.server.ThreadingHTTPServer(('127.0.0.1',0),helpers.Server);threading.Thread(target=server.serve_forever,daemon=True).start();session=resources.helpers.fixture(agent,project,server.server_port,True)
    history=agent/'sessions/memory-fixture/history.jsonl';history.write_text('\n'.join(history.read_text(encoding='utf8').splitlines()[:3])+'\n',encoding='utf8')
    (agent/'native-ui.json').write_text(json.dumps({'version':1,'theme':'light','locale':'zh-CN'}),encoding='utf8')
    config_file=agent/'extensions/pi-automode/config.json';config_file.parent.mkdir(parents=True);config_file.write_text(json.dumps({'autoMode':{'enabled':False,'classifierModel':'memory-fixture/fixture-model','log':{'enabled':False,'classifierIo':False}},'permissions':{'deny':['Bash(git push *)']}}),encoding='utf8')
    ledger=work/'runtime-ledger.jsonl';witness=agent/'extensions/native-auto-runtime-witness.ts'
    witness.write_text('import {appendFileSync,readFileSync} from "node:fs";\nexport default function(pi){pi.on("session_start",(event)=>{const file=JSON.parse(readFileSync('+json.dumps(str(config_file))+',"utf8"));appendFileSync('+json.dumps(str(ledger))+',JSON.stringify({reason:event.reason,enabled:file.autoMode.enabled,log:file.autoMode.log})+"\\n");});}\n',encoding='utf8')
    def tap(t,key):return {'t':t,'type':'tap','key':key}
    def mark(t,name):return {'t':t,'type':'mark','name':name}
    events=[tap(6,'settings'),tap(8,'settings-tab-general'),{'t':9,'type':'key','name':'End'},mark(15,'auto-dormant'),tap(17,'automode-toggle-enabled'),tap(19,'automode-save'),mark(24,'auto-dormant-saved'),tap(26,'automode-reload'),mark(39,'auto-reloaded'),{'t':41,'type':'wheel','key':'automode-scroll','dy':-4000},tap(44,'automode-advanced'),{'t':46,'type':'wheel','key':'automode-scroll','dy':-4000},tap(49,'automode-toggle-logEnabled'),tap(51,'automode-save'),mark(57,'auto-active-saved'),tap(59,'automode-reload'),mark(72,'auto-active-reloaded'),tap(75,'settings-close'),mark(79,'auto-runtime-closed')]
    env=dict(os.environ)
    for key in list(env):
        if key.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in key.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
    env.pop('NODE_PATH',None);env.pop('NODE_OPTIONS',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project),PI_NATIVE_SESSION=session)
    launch=binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
        env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
        for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    script=work/'actions.json';script.write_text(json.dumps({'events':events}),encoding='utf8');log=output/f'{size}-runtime.log';previous=[]
    with log.open('w',encoding='utf8') as handle:
        process=subprocess.Popen([str(launch),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
        try:
            for marker in [event['name'] for event in events if event.get('type')=='mark']:
                resources.wait_for(process,log,marker);assert not helpers.Server.calls,helpers.Server.calls;calls=[json.loads(line) for line in ledger.read_text(encoding='utf8').splitlines()] if ledger.exists() else [];config=json.loads(config_file.read_text(encoding='utf8'));assert config['permissions']=={'deny':['Bash(git push *)']}
                if marker=='auto-dormant':assert not calls and config['autoMode']['enabled'] is False,(calls,config)
                elif marker=='auto-dormant-saved':assert not calls and config['autoMode']['enabled'] is True,(calls,config)
                elif marker=='auto-reloaded':assert any(call['reason']=='reload' and call['enabled'] is True for call in calls),calls;previous=calls
                elif marker=='auto-active-saved':assert config['autoMode']['log']['enabled'] is True and calls==previous,(config,calls,previous)
                elif marker=='auto-active-reloaded':assert len(calls)>len(previous) and calls[-1]['reason']=='reload' and calls[-1]['log']['enabled'] is True,calls
                resources.helpers.capture_native(process,output/f'{size}-{marker}.png');print(json.dumps({'size':size,'step':marker,'sessionStarts':len(calls)}),flush=True)
        except Exception:
            if process.poll() is None:resources.helpers.capture_native(process,output/f'{size}-failure.png')
            print('Retained fixture: '+str(work),flush=True);raise
        finally:resources.helpers.close_window(process);server.shutdown();server.server_close()
    print(json.dumps({'size':size,'passed':['dormant-read-no-start','save-no-activation','original-session-reload','active-save-no-reload','reload-applies-config','zero-model-requests','unknown-permissions-preserved'],'workspace':str(work)},ensure_ascii=False),flush=True)
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda value:Path(value).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/automode-runtime');p.add_argument('--size',default='900x650');args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size)
