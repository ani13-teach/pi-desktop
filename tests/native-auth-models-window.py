import argparse
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('auth_helpers',ROOT/'tests/native-plugin-window.py');helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers);resources=helpers.resources

def run(binary,output,size,reference=False):
    work=Path(tempfile.mkdtemp(prefix='pi-native-auth-models-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in [project,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
    resources.helpers.fixture(agent,project,11)
    ids=json.loads(subprocess.check_output(['node','--input-type=module','-e','import {getBuiltinModels} from "@earendil-works/pi-ai/providers/all";console.log(JSON.stringify(getBuiltinModels("anthropic").filter((m,_,all)=>!all.some(other=>other.id!==m.id&&other.id.includes(m.id))).slice(0,2).map(m=>m.id)))'],cwd=ROOT,text=True))
    models_file=agent/'models.json';config=json.loads(models_file.read_text(encoding='utf8'));config['unknown-top']='retained';config['desktopModelSelections']={'anthropic':ids};config['providers']['anthropic']={'modelOverrides':{ids[0]:{'contextWindow':100000,'headers':{'X-Preserved':'dummy-header'}}}};models_file.write_text(json.dumps(config),encoding='utf8')
    settings_file=agent/'settings.json';settings=json.loads(settings_file.read_text(encoding='utf8'));settings['enabledModels']=['memory-fixture/*',*[f'anthropic/{id}' for id in ids]];settings_file.write_text(json.dumps(settings),encoding='utf8')
    auth_file=agent/'auth.json';auth_file.write_text(json.dumps({'anthropic':{'type':'api_key','key':'dummy-key-original'},'openai':{'type':'api_key','key':'dummy-other-retained'}}),encoding='utf8');pref=agent/'native-ui.json';pref.write_text(json.dumps({'version':1,'theme':'light','locale':'zh-CN','unknown':'retained'}),encoding='utf8')
    reference_agent=work/'reference-agent'
    if reference:shutil.copytree(agent,reference_agent)
    key=json.dumps(['anthropic',ids[0]],separators=(',',':'))
    events=[{'t':6,'type':'tap','key':'settings'},{'t':9,'type':'tap','key':'settings-tab-models'},{'t':12,'type':'tap','key':'auth-provider-apikey-anthropic'},{'t':15,'type':'mark','name':'auth-models-loaded'},
      {'t':17,'type':'tap','key':'models-field-credential'},{'t':17.3,'paste':'dummy-key-replaced'},{'t':19,'type':'tap','key':'auth-key-save'},{'t':23,'type':'mark','name':'auth-key-saved'},
      {'t':25,'type':'wheel','key':'models-detail-scroll','dy':-200},{'t':28,'type':'mark','name':'auth-models-table'},{'t':30,'type':'tap','key':'auth-models-search'},{'t':30.3,'paste':ids[0]},{'t':32,'type':'wheel','key':'models-detail-scroll','dy':-1000},
      {'t':34,'type':'tap','key':'auth-context-'+key},{'t':34.3,'type':'key','name':'a','cmd':True},{'t':34.6,'paste':'-1'},{'t':36,'type':'tap','key':'models-save'},{'t':39,'type':'mark','name':'auth-context-invalid'},
      {'t':41,'type':'tap','key':'auth-context-'+key},{'t':41.3,'type':'key','name':'a','cmd':True},{'t':41.6,'paste':'54321'},{'t':43,'type':'tap','key':'models-save'},{'t':47,'type':'mark','name':'auth-context-saved'},
      {'t':49,'type':'tap','key':'auth-models-clear-all'},{'t':51,'type':'tap','key':'models-save'},{'t':55,'type':'mark','name':'auth-models-hidden'},
      {'t':57,'type':'tap','key':'auth-reset-'+key},{'t':59,'type':'tap','key':'models-save'},{'t':63,'type':'mark','name':'auth-context-reset'},
      {'t':65,'type':'wheel','key':'models-detail-scroll','dy':3000},{'t':68,'type':'tap','key':'auth-key-remove'},{'t':73,'type':'mark','name':'auth-key-removed'},
      {'t':75,'type':'tap','key':'settings-close'},{'t':77,'type':'tap','key':'settings'},{'t':82,'type':'mark','name':'auth-models-reopened'},{'t':84,'type':'tap','key':'settings-close'},{'t':87,'type':'mark','name':'auth-models-closed'}]
    script=work/'actions.json';script.write_text(json.dumps({'events':events}),encoding='utf8');env=dict(os.environ)
    for key_env in list(env):
      if key_env.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in key_env.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key_env,None)
    env.pop('NODE_PATH',None);env.pop('NODE_OPTIONS',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project))
    launch=binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
      env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
      for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    log=output/f'{size}-auth-models.log'
    with log.open('w',encoding='utf8') as handle:
      process=subprocess.Popen([str(launch),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
      try:
        for marker in [event['name'] for event in events if event.get('type')=='mark']:
          resources.wait_for(process,log,marker);current=json.loads(models_file.read_text(encoding='utf8'));assert current['unknown-top']=='retained';auth=json.loads(auth_file.read_text(encoding='utf8'));assert auth['openai']['key']=='dummy-other-retained'
          if marker not in ['auth-models-loaded','auth-key-removed','auth-models-reopened','auth-models-closed']:assert auth['anthropic']['key']=='dummy-key-replaced',auth['anthropic']
          override=current['providers']['anthropic']['modelOverrides'][ids[0]];assert override['headers']=={'X-Preserved':'dummy-header'}
          if marker=='auth-context-invalid':assert override['contextWindow']==100000,override
          if marker in ['auth-context-saved','auth-models-hidden']:assert override['contextWindow']==54321,override
          if marker in ['auth-context-reset','auth-key-removed','auth-models-reopened','auth-models-closed']:assert 'contextWindow' not in override,override
          if marker in ['auth-models-hidden','auth-context-reset','auth-key-removed','auth-models-reopened','auth-models-closed']:
            assert current['desktopModelSelections']['anthropic']==[ids[1]],current['desktopModelSelections'];assert 'memory-fixture/*' in json.loads(settings_file.read_text(encoding='utf8'))['enabledModels']
          if marker in ['auth-key-removed','auth-models-reopened','auth-models-closed']:assert 'anthropic' not in auth
          if marker=='auth-models-reopened':nav=json.loads(pref.read_text(encoding='utf8'))['settingsNavigation'];assert json.loads(nav['selections']['models'])=={'type':'apikey','providerId':'anthropic'}
          if marker=='auth-models-closed':
            rows=resources.helpers.sample([process.pid],samples=1);details=(rows[0] if isinstance(rows,list) else rows)['detail'];assert not any('msedgewebview2' in str(item).lower() for item in details)
          resources.helpers.capture_native(process,output/f'{size}-{marker}.png');print(json.dumps({'size':size,'step':marker}),flush=True)
      except Exception:
        if process.poll() is None:resources.helpers.capture_native(process,output/f'{size}-failure.png')
        print('Retained fixture: '+str(work),flush=True);raise
      finally:resources.helpers.close_window(process)
    if reference:
      electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME='light'),work)
      try:
        width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);electron.command('settings-nav-open');electron.command('settings-nav-section',label='模型');electron.command('settings-nav-select',name='Anthropic');electron.command('capture',path=str(output/f'{size}-electron-auth-models.png'));print(json.dumps({'reference':'Electron','size':size,'auth-models':'passed'}),flush=True)
      finally:electron.close()
    print(json.dumps({'size':size,'passed':['api-key-save-remove','other-auth-preserved','search','context-validation','context-save-reset','filtered-whitelist','unknown-overrides-preserved','navigation','no-browser'],'workspace':str(work)},ensure_ascii=False),flush=True)

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda value:Path(value).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/auth-models');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.reference)
