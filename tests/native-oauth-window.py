import argparse
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('oauth_helpers',ROOT/'tests/native-plugin-window.py');helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers);resources=helpers.resources

def run(binary,output,size):
    work=Path(tempfile.mkdtemp(prefix='pi-native-oauth-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in [project,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
    resources.helpers.fixture(agent,project,11);(agent/'native-ui.json').write_text(json.dumps({'version':1,'theme':'light','locale':'zh-CN'}),encoding='utf8');auth=agent/'auth.json';auth.write_text(json.dumps({'openai':{'type':'api_key','key':'dummy-other-retained'}}),encoding='utf8');ledger=work/'ledger.jsonl'
    events=[{'t':6,'type':'tap','key':'settings'},{'t':9,'type':'tap','key':'settings-tab-models'},{'t':12,'type':'tap','key':'models-add-provider'},{'t':15,'type':'tap','key':'models-provider-search'},{'t':15.3,'paste':'Native OAuth fixture'},{'t':18,'type':'tap','key':'models-connect-oauth-native-oauth-fixture'},
      {'t':21,'type':'tap','key':'oauth-login'},{'t':24,'type':'mark','name':'oauth-select'},{'t':26,'type':'tap','key':'oauth-option-0'},{'t':29,'type':'mark','name':'oauth-prompt'},{'t':31,'type':'tap','key':'oauth-input'},{'t':31.3,'paste':'fixture-code'},{'t':33,'type':'tap','key':'oauth-submit'},{'t':38,'type':'mark','name':'oauth-success'},
      {'t':40,'type':'tap','key':'oauth-login'},{'t':43,'type':'tap','key':'oauth-option-1'},{'t':46,'type':'mark','name':'oauth-cancel-prompt'},{'t':48,'type':'tap','key':'oauth-cancel'},{'t':51,'type':'mark','name':'oauth-cancelled'},
      {'t':53,'type':'tap','key':'oauth-login'},{'t':56,'type':'tap','key':'oauth-option-2'},{'t':60,'type':'mark','name':'oauth-error'},{'t':62,'type':'tap','key':'oauth-disconnect'},{'t':67,'type':'mark','name':'oauth-disconnected'},
      {'t':69,'type':'tap','key':'oauth-login'},{'t':72,'type':'tap','key':'oauth-option-1'},{'t':75,'type':'tap','key':'settings-tab-skills'},{'t':79,'type':'mark','name':'oauth-page-cancelled'},{'t':81,'type':'tap','key':'settings-close'},{'t':84,'type':'mark','name':'oauth-closed'}]
    script=work/'actions.json';script.write_text(json.dumps({'events':events}),encoding='utf8');env=dict(os.environ)
    for key in list(env):
      if key.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in key.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
    env.pop('NODE_PATH',None);env.pop('NODE_OPTIONS',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project))
    sdk_root=ROOT if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe'] else binary.parent
    env.update(PI_NATIVE_AUTH_FIXTURE_SDK=(sdk_root/'node_modules/@earendil-works/pi-coding-agent/dist/index.js').as_uri(),PI_NATIVE_AUTH_FIXTURE_LEDGER=str(ledger),NODE_OPTIONS='--import="'+(ROOT/'tests/fixtures/native-auth-preload.mjs').as_uri()+'"')
    launch=binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
      env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
      for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    log=output/f'{size}-oauth.log'
    with log.open('w',encoding='utf8') as handle:
      process=subprocess.Popen([str(launch),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
      try:
        for marker in [event['name'] for event in events if event.get('type')=='mark']:
          resources.wait_for(process,log,marker);current=json.loads(auth.read_text(encoding='utf8'));assert current['openai']['key']=='dummy-other-retained';rows=[json.loads(line) for line in ledger.read_text(encoding='utf8').splitlines()]
          if marker in ['oauth-success','oauth-cancel-prompt','oauth-cancelled','oauth-error']:assert current['native-oauth-fixture']['type']=='oauth' and current['native-oauth-fixture']['access']=='dummy-fixture-access',current
          if marker in ['oauth-disconnected','oauth-page-cancelled','oauth-closed']:assert 'native-oauth-fixture' not in current
          if marker=='oauth-cancelled':assert any(row['event']=='cancelled' for row in rows),rows
          if marker in ['oauth-page-cancelled','oauth-closed']:assert len([row for row in rows if row['event']=='cancelled'])>=2,rows
          resources.helpers.capture_native(process,output/f'{size}-{marker}.png');print(json.dumps({'size':size,'step':marker}),flush=True)
      except Exception:
        if process.poll() is None:resources.helpers.capture_native(process,output/f'{size}-failure.png')
        print('Retained fixture: '+str(work),flush=True);raise
      finally:resources.helpers.close_window(process)
    print(json.dumps({'size':size,'passed':['real-route-sse','select-prompt','code-submit','sdk-credential-save','cancel-cleanup','error-preserves-credential','disconnect','page-cancel','other-auth-preserved'],'workspace':str(work)},ensure_ascii=False),flush=True)
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda value:Path(value).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/oauth');p.add_argument('--size',default='900x650');args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size)
