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
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('usage_helpers',ROOT/'tests/native-plugin-window.py');helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers);resources=helpers.resources
class Proxy(http.server.BaseHTTPRequestHandler):
    calls=[]
    def log_message(self,*args):pass
    def do_CONNECT(self):type(self).calls.append(self.path);self.send_response(502);self.end_headers()
    def do_GET(self):type(self).calls.append(self.path);self.send_response(502);self.end_headers()
def run(binary,output,size,reference=False,query=False):
    work=Path(tempfile.mkdtemp(prefix='pi-native-provider-usage-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in [project,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
    resources.helpers.fixture(agent,project,11);(agent/'auth.json').write_text(json.dumps({'deepseek':{'type':'api_key','key':'dummy-usage-not-a-real-key'}}),encoding='utf8')
    snapshot={'providerId':'deepseek','status':'ready','report':{'capturedAt':1767225600000,'buckets':[{'id':'balance','label':'Balance','remaining':12.34,'unit':'currency','currency':'CNY'},{'id':'requests','label':'Requests','remaining':20,'limit':100,'unit':'count'}],'metrics':[{'id':'status','label':'Status','value':'Available'}]}}
    pref=agent/'native-ui.json';pref.write_text(json.dumps({'version':1,'theme':'light','locale':'zh-CN','unknown':'retained','providerUsage':{'deepseek':snapshot,'unknown-provider':{'unknown':'retained'}}}),encoding='utf8');reference_agent=work/'reference-agent'
    if reference:shutil.copytree(agent,reference_agent)
    proxy=http.server.ThreadingHTTPServer(('127.0.0.1',0),Proxy);threading.Thread(target=proxy.serve_forever,daemon=True).start();url=f'http://127.0.0.1:{proxy.server_port}'
    env=dict(os.environ)
    for key in list(env):
      if key.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in key.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE','PROXY']):env.pop(key,None)
    env.pop('NODE_PATH',None);env.pop('NODE_OPTIONS',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project),HTTP_PROXY=url,HTTPS_PROXY=url,ALL_PROXY=url,NO_PROXY='127.0.0.1,localhost')
    ledger=work/'usage-ledger.jsonl'
    if query:env.update(NODE_OPTIONS='--import="'+(ROOT/'tests/fixtures/native-usage-preload.mjs').as_uri()+'"',PI_NATIVE_USAGE_FIXTURE_LEDGER=str(ledger))
    expected=snapshot
    launch=binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
      env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
      for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    script=work/'actions.json'
    try:
      for phase in ['first','restart']:
        events=[{'t':6,'type':'tap','key':'settings'},{'t':9,'type':'tap','key':'settings-tab-models'},{'t':12,'type':'tap','key':'auth-provider-apikey-deepseek'},{'t':15,'type':'mark','name':'usage-'+phase},{'t':17,'type':'wheel','key':'models-detail-scroll','dy':-150},{'t':20,'type':'mark','name':'usage-detail-'+phase},{'t':22,'type':'tap','key':'settings-close'},{'t':25,'type':'mark','name':'usage-closed-'+phase}]
        if query and phase=='first':events=events[:5]+[{'t':17,'type':'tap','key':'provider-usage-refresh'},{'t':21,'type':'mark','name':'usage-queried'},{'t':24,'type':'tap','key':'provider-usage-refresh'},{'t':28,'type':'mark','name':'usage-query-failed'},{'t':30,'type':'tap','key':'settings-close'},{'t':33,'type':'mark','name':'usage-closed-first'}]
        script.write_text(json.dumps({'events':events}),encoding='utf8');log=output/f'{size}-{phase}.log'
        with log.open('w',encoding='utf8') as handle:
          process=subprocess.Popen([str(launch),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
          try:
            for marker in [event['name'] for event in events if event.get('type')=='mark']:
              resources.wait_for(process,log,marker);current=json.loads(pref.read_text(encoding='utf8'))
              if marker=='usage-queried':
                expected=current['providerUsage']['deepseek'];assert expected['status']=='ready' and expected['report']['metrics'][0]['value']=='Available' and any(str(row.get('value'))=='23.45' for row in expected['report']['metrics']),expected
              if query and marker in ['usage-queried','usage-query-failed']:
                rows=[json.loads(line) for line in ledger.read_text(encoding='utf8').splitlines()];assert len(rows)==(1 if marker=='usage-queried' else 2) and all(row['authorized'] for row in rows),rows
              if query and phase=='restart':assert len(ledger.read_text(encoding='utf8').splitlines())==2
              assert 'dummy-private-error' not in log.read_text(encoding='utf8')
              assert current['unknown']=='retained' and current['providerUsage']['deepseek']==expected and current['providerUsage']['unknown-provider']=={'unknown':'retained'};assert not Proxy.calls,Proxy.calls
              resources.helpers.capture_native(process,output/f'{size}-{marker}.png');print(json.dumps({'size':size,'step':marker}),flush=True)
          except Exception:
            if process.poll() is None:resources.helpers.capture_native(process,output/f'{size}-failure.png')
            print('Retained fixture: '+str(work),flush=True);raise
          finally:resources.helpers.close_window(process)
      if reference:
        env.pop('NODE_OPTIONS',None);env.pop('PI_NATIVE_USAGE_FIXTURE_LEDGER',None)
        electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME='light'),work)
        try:
          width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);electron.command('provider-usage-cache',provider='deepseek',snapshot=snapshot);electron.command('settings-nav-open');electron.command('settings-nav-section',label='模型');electron.command('settings-nav-select',name='DeepSeek');electron.command('capture',path=str(output/f'{size}-electron-usage.png'));assert not Proxy.calls,Proxy.calls;print(json.dumps({'reference':'Electron','size':size,'cached-usage':'passed'}),flush=True)
        finally:electron.close()
    finally:proxy.shutdown();proxy.server_close()
    print(json.dumps({'size':size,'passed':['cached-usage','restart-cache','unknown-preserved','zero-network-requests']+(['manual-query-save','failed-query-retains-cache'] if query else []),'workspace':str(work)},ensure_ascii=False),flush=True)
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda value:Path(value).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/provider-usage');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');p.add_argument('--query',action='store_true');args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.reference,args.query)
