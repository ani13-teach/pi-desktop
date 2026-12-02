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
spec=importlib.util.spec_from_file_location('auto_helpers',ROOT/'tests/native-plugin-window.py');helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers);resources=helpers.resources
class Server(http.server.BaseHTTPRequestHandler):
    calls=[]
    def log_message(self,*args):pass
    def do_POST(self):
        body=json.loads(self.rfile.read(int(self.headers.get('Content-Length','0'))));type(self).calls.append(body)
        self.send_response(200);self.send_header('Content-Type','text/event-stream');self.end_headers()
        for delta,reason in [({'content':'0'},None),({},'stop')]:
            value={'id':'auto-fixture','object':'chat.completion.chunk','created':int(time.time()),'model':body.get('model'),'choices':[{'index':0,'delta':delta,'finish_reason':reason}],'usage':{'prompt_tokens':5,'completion_tokens':1,'total_tokens':6}}
            self.wfile.write(('data: '+json.dumps(value)+'\n\n').encode())
        self.wfile.write(b'data: [DONE]\n\n');self.wfile.flush()
def run(binary,output,size,reference):
    work=Path(tempfile.mkdtemp(prefix='pi-native-auto-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in [project,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
    server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Server);threading.Thread(target=server.serve_forever,daemon=True).start();resources.helpers.fixture(agent,project,server.server_port)
    models_file=agent/'models.json';config=json.loads(models_file.read_text(encoding='utf8'));config['providers']['memory-fixture']['models'].append({**config['providers']['memory-fixture']['models'][0],'id':'fallback-model','name':'Backup fixture'});models_file.write_text(json.dumps(config),encoding='utf8')
    (agent/'native-ui.json').write_text(json.dumps({'version':1,'theme':'light','locale':'zh-CN','unknown':'keep'}),encoding='utf8')
    config_file=agent/'extensions/pi-automode/config.json';config_file.parent.mkdir(parents=True,exist_ok=True)
    initial={'autoMode':{'enabled':False,'classifierModel':'memory-fixture/fixture-model','classifierFallbackModels':['memory-fixture/fallback-model'],'classifierTimeoutMs':20000,'environment':[],'log':{'enabled':False,'classifierIo':False}},'permissions':{'deny':['Bash(git push *)']}}
    config_file.write_text(json.dumps(initial),encoding='utf8');reference_agent=work/'reference-agent'
    reference_project=work/'reference-project/中文项目'
    if reference:shutil.copytree(agent,reference_agent);reference_project.mkdir(parents=True)
    def tap(t,key):return {'t':t,'type':'tap','key':key}
    def key(t,name):return {'t':t,'type':'key','name':name}
    def mark(t,name):return {'t':t,'type':'mark','name':name}
    def wheel(t,dy):return {'t':t,'type':'wheel','key':'automode-scroll','dy':dy}
    def paste(t,target,value):return [tap(t,target),key(t+.15,'a')|{'cmd':True},{'t':t+.3,'paste':value}]
    first=[tap(6,'settings'),tap(8,'settings-tab-general'),key(9,'End'),mark(14,'auto-loaded'),tap(16,'automode-test-1'),mark(23,'auto-tested'),tap(25,'automode-down-1'),mark(28,'auto-reordered'),tap(30,'automode-add-model'),wheel(32,-200),tap(34,'automode-remove-3'),tap(37,'automode-advanced'),wheel(39,-220),*paste(42,'automode-field-classifierTimeoutMs','invalid'),tap(45,'automode-save'),mark(49,'auto-invalid'),*paste(51,'automode-field-classifierTimeoutMs','25000'),wheel(54,-4000),tap(57,'automode-toggle-logClassifierIo'),tap(59,'automode-toggle-logEnabled'),tap(61,'automode-toggle-logClassifierIo'),*paste(64,'automode-field-deniedPaths','**/private/**\n**/secret/**'),tap(67,'automode-save'),mark(72,'auto-saved'),wheel(74,4000),tap(77,'automode-toggle-enabled'),tap(79,'settings-close'),mark(82,'auto-close-prompt'),tap(84,'automode-keep'),tap(87,'settings-tab-automode'),key(88,'Home'),mark(93,'auto-general'),key(95,'End'),mark(100,'auto-returned'),tap(102,'automode-discard'),mark(106,'auto-discarded'),tap(108,'settings-close'),mark(112,'auto-closed')]
    for event in first:
        if event["t"]>=30:event["t"]+=16
    first += [tap(30,"automode-model-picker-1-trigger"),tap(32,"model-picker-clear"),mark(34,"auto-model-cleared"),tap(36,"automode-model-picker-1-trigger"),tap(38,'model-picker-option-["memory-fixture","fixture-model"]'),mark(41,"auto-model-picked")]
    for event in first:
        if event["t"]>=70:event["t"]+=8
    first += [tap(69,"automode-choice-classifierReasoningLevel-trigger"),tap(71,"option3"),mark(74,"auto-reasoning-chosen")]
    first.sort(key=lambda event:event["t"])
    restart=[tap(6,'settings'),mark(13,'auto-restarted'),tap(15,'settings-close')]
    project_events=[tap(6,'settings'),tap(10,'automode-scope-menu-trigger'),tap(11,'option1'),mark(15,'auto-project-locked'),key(16,'Escape'),tap(17,'settings-tab-skills'),tap(20,'project-trust'),tap(23,'confirm-trust'),tap(27,'settings-close'),tap(30,'settings'),tap(32,'settings-tab-general'),key(33,'End'),tap(37,'automode-scope-menu-trigger'),tap(38,'option1'),mark(43,'auto-project-loaded'),tap(45,'automode-toggle-enabled'),tap(47,'automode-save'),mark(52,'auto-project-saved'),tap(54,'automode-toggle-enabled'),tap(56,'automode-scope-menu-trigger'),tap(57,'option0'),mark(61,'auto-scope-prompt'),tap(63,'automode-keep'),tap(66,'automode-scope-menu-trigger'),tap(67,'option0'),tap(70,'automode-confirm-discard'),mark(75,'auto-global-return'),tap(77,'automode-scope-menu-trigger'),tap(78,'option1'),tap(81,'automode-advanced'),wheel(83,-220),*paste(86,'automode-field-classifierTimeoutMs',''),tap(89,'automode-save'),mark(94,'auto-project-inherits'),tap(97,'settings-close')]
    env=dict(os.environ)
    for name in list(env):
        if name.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in name.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(name,None)
    env.pop('NODE_PATH',None);env.pop('NODE_OPTIONS',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project))
    launch=binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
        env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
        for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    try:
        for phase,events in [('first',first),('restart',restart),('project',project_events)]:
            script=work/f'{phase}.json';script.write_text(json.dumps({'events':events}),encoding='utf8');log=output/f'{size}-{phase}.log'
            with log.open('w',encoding='utf8') as handle:
                process=subprocess.Popen([str(launch),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
                try:
                    for marker in [event['name'] for event in events if event.get('type')=='mark']:
                        resources.wait_for(process,log,marker);current=json.loads(config_file.read_text(encoding='utf8'));auto=current['autoMode'];assert current['permissions']==initial['permissions'] and auto['environment']==[],current
                        assert auto['enabled'] is False,current
                        if phase=='project':
                            local_file=project/'.pi/automode.local.json'
                            if marker=='auto-project-locked':assert not local_file.exists() and not (agent/'trust.json').exists()
                            elif marker=='auto-project-loaded':assert not local_file.exists() and (agent/'trust.json').exists()
                            else:
                                local=json.loads(local_file.read_text(encoding='utf8'));assert local['autoMode']['enabled'] is True,local
                                assert 'classifierModel' not in local['autoMode'] and 'classifierFallbackModels' not in local['autoMode'] and 'log' not in local['autoMode'],local
                                if marker=='auto-project-inherits':assert 'classifierTimeoutMs' not in local['autoMode'],local
                        if marker=='auto-loaded':assert current==initial and not Server.calls,(current,Server.calls)
                        elif marker in ['auto-tested','auto-reordered','auto-model-cleared','auto-model-picked','auto-invalid','auto-reasoning-chosen']:
                            assert current==initial,current
                            assert Server.calls and Server.calls[0]['messages'][-1]['content']=='Reply with a single digit: 0 or 1. Nothing else.',Server.calls
                        else:
                            assert auto['classifierReasoningLevel']=='high' and auto['classifierTimeoutMs']==25000 and auto['log']=={'enabled':True,'classifierIo':True} and auto['deniedPaths']==['**/private/**','**/secret/**'],auto
                            assert auto['classifierModel']=='memory-fixture/fallback-model' and auto['classifierFallbackModels']==['memory-fixture/fixture-model'],auto
                        if phase!='project':assert not (project/'.pi/automode.local.json').exists()
                        pref=json.loads((agent/'native-ui.json').read_text(encoding='utf8'));assert pref['unknown']=='keep'
                        if marker=='auto-closed':
                            rows=resources.helpers.sample([process.pid],samples=1);details=(rows[0] if isinstance(rows,list) else rows)['detail'];assert not any('msedgewebview2' in str(item).lower() for item in details)
                        resources.helpers.capture_native(process,output/f'{size}-{marker}.png');print(json.dumps({'size':size,'step':marker}),flush=True)
                except Exception:
                    if process.poll() is None:resources.helpers.capture_native(process,output/f'{size}-failure.png')
                    print('Retained fixture: '+str(work),flush=True);raise
                finally:resources.helpers.close_window(process)
        if reference:
            electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_NATIVE_CWD=str(reference_project),PI_COMPARE_THEME='light'),work)
            try:
                width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);electron.command('settings-nav-open');electron.command('settings-nav-section',label='自动模式');electron.command('capture',path=str(output/f'{size}-electron-auto.png'));electron.command('automode-advanced');electron.command('capture',path=str(output/f'{size}-electron-auto-advanced.png'))
            finally:electron.close()
        print(json.dumps({'size':size,'passed':['original-config-route','real-local-model-test','model-order','model-picker-clear-choose','reasoning-choice','numeric-validation','log-settings','denied-paths','unknown-preserved','close-cancel','draft-across-tabs','discard','restart','untrusted-scope-locked','explicit-trust','project-delta','scope-discard-cancel','restore-inheritance','no-browser'],'workspace':str(work)},ensure_ascii=False),flush=True)
    finally:server.shutdown();server.server_close()
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda value:Path(value).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/automode');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.reference)
