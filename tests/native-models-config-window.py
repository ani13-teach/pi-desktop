import argparse
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('models_helpers',ROOT/'tests/native-plugin-window.py');helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers);resources=helpers.resources

def run(binary,output,size,reference=False):
    work=Path(tempfile.mkdtemp(prefix='pi-native-models-config-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in [project,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
    resources.helpers.fixture(agent,project,11)
    models_file=agent/'models.json';config=json.loads(models_file.read_text(encoding='utf8'));config['unknown-top']='retained';config['providers']['memory-fixture']['unknown-provider']='retained';config['providers']['memory-fixture']['models'][0]['unknown-model']='retained';models_file.write_text(json.dumps(config),encoding='utf8');original_model=config['providers']['memory-fixture']['models'][0]
    pref=agent/'native-ui.json';pref.write_text(json.dumps({'version':1,'theme':'light','locale':'zh-CN','unknown':'retained'}),encoding='utf8')
    reference_agent=work/'reference-agent'
    if reference:shutil.copytree(agent,reference_agent)
    events=[{'t':6,'type':'tap','key':'settings'},{'t':9,'type':'tap','key':'settings-tab-models'},{'t':13,'type':'mark','name':'models-provider-loaded'},
      {'t':15,'type':'tap','key':'models-field-providerName'},{'t':15.3,'type':'key','name':'a','cmd':True},{'t':15.6,'paste':'native-renamed'},{'t':17,'type':'tap','key':'models-rename'},{'t':19,'type':'tap','key':'models-save'},{'t':23,'type':'mark','name':'models-provider-renamed'},
      {'t':25,'type':'tap','key':'models-model-native-renamed-0'},{'t':28,'type':'mark','name':'models-model-loaded'},{'t':30,'type':'tap','key':'models-field-name'},{'t':30.3,'type':'key','name':'a','cmd':True},{'t':30.6,'paste':'中文模型名称'},{'t':32,'type':'tap','key':'models-save'},{'t':36,'type':'mark','name':'models-model-saved'},
      {'t':38,'type':'tap','key':'models-add-model-native-renamed'},{'t':40,'type':'tap','key':'models-field-id'},{'t':40.3,'paste':'native-added-model'},{'t':42,'type':'tap','key':'models-save'},{'t':46,'type':'mark','name':'models-model-added'},
      {'t':48,'type':'tap','key':'models-delete'},{'t':50,'type':'tap','key':'models-save'},{'t':54,'type':'mark','name':'models-model-removed'},
      {'t':56,'type':'tap','key':'models-add-provider'},{'t':59,'type':'mark','name':'models-add-picker'},{'t':61,'type':'tap','key':'models-add-custom'},{'t':63,'type':'tap','key':'models-field-baseUrl'},{'t':63.3,'paste':'http://127.0.0.1:9/v1'},{'t':65,'type':'tap','key':'models-field-apiKey'},{'t':65.3,'paste':'dummy-native-secret'},{'t':68,'type':'mark','name':'models-secret-hidden'},{'t':70,'type':'tap','key':'models-save'},{'t':74,'type':'mark','name':'models-custom-saved'},
      {'t':76,'type':'tap','key':'settings-close'},{'t':78,'type':'tap','key':'settings'},{'t':82,'type':'mark','name':'models-reopened'},{'t':84,'type':'tap','key':'settings-close'},{'t':87,'type':'mark','name':'models-closed'}]
    script=work/'actions.json';script.write_text(json.dumps({'events':events}),encoding='utf8');env=dict(os.environ)
    for key in list(env):
      if key.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in key.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
    env.pop('NODE_PATH',None);env.pop('NODE_OPTIONS',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project))
    launch=binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
      env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
      for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    for phase in ['first','restart']:
      if phase=='restart':events=[{'t':7,'type':'tap','key':'settings'},{'t':12,'type':'mark','name':'models-restarted'},{'t':14,'type':'tap','key':'settings-close'},{'t':17,'type':'mark','name':'models-restart-closed'}];script.write_text(json.dumps({'events':events}),encoding='utf8')
      log=output/f'{size}-{phase}.log'
      with log.open('w',encoding='utf8') as handle:
        process=subprocess.Popen([str(launch),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
        try:
          for marker in [event['name'] for event in events if event.get('type')=='mark']:
            resources.wait_for(process,log,marker)
            current=json.loads(models_file.read_text(encoding='utf8'));assert current['unknown-top']=='retained'
            if marker not in ['models-provider-loaded']:assert 'native-renamed' in current['providers'] and 'memory-fixture' not in current['providers'],current['providers'].keys()
            if marker in ['models-model-saved','models-model-added','models-model-removed','models-add-picker','models-secret-hidden','models-custom-saved','models-reopened','models-closed','models-restarted','models-restart-closed']:
              model=current['providers']['native-renamed']['models'][0];assert model['name']=='中文模型名称' and model['unknown-model']=='retained',model;assert model['id']==original_model['id'];assert current['providers']['native-renamed']['unknown-provider']=='retained'
            if marker=='models-model-added':assert any(model['id']=='native-added-model' for model in current['providers']['native-renamed']['models'])
            if marker=='models-model-removed':assert len(current['providers']['native-renamed']['models'])==1
            if marker in ['models-custom-saved','models-reopened','models-closed','models-restarted','models-restart-closed']:assert current['providers']['new-provider']['apiKey']=='dummy-native-secret',current['providers']['new-provider']
            if marker in ['models-reopened','models-restarted']:
              nav=json.loads(pref.read_text(encoding='utf8'))['settingsNavigation'];assert nav['section']=='models';assert json.loads(nav['selections']['models'])=={'type':'provider','name':'new-provider'}
            if marker.endswith('closed'):
              rows=resources.helpers.sample([process.pid],samples=1);details=(rows[0] if isinstance(rows,list) else rows)['detail'];assert not any('msedgewebview2' in str(item).lower() for item in details)
            resources.helpers.capture_native(process,output/f'{size}-{marker}.png');print(json.dumps({'size':size,'step':marker}),flush=True)
        except Exception:
          if process.poll() is None:resources.helpers.capture_native(process,output/f'{size}-failure.png')
          print('Retained fixture: '+str(work),flush=True);raise
        finally:resources.helpers.close_window(process)
    if reference:
      electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME='light'),work)
      try:
        width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);electron.command('settings-nav-open');electron.command('settings-nav-section',label='模型');electron.command('capture',path=str(output/f'{size}-electron-provider.png'));electron.command('settings-nav-select',name=original_model['id']);electron.command('capture',path=str(output/f'{size}-electron-model.png'));print(json.dumps({'reference':'Electron','size':size,'models-provider':'passed'}),flush=True)
      finally:electron.close()
    print(json.dumps({'size':size,'passed':['provider-rename','identity-and-unknown-preserved','model-edit','model-add-remove','custom-provider','secret-input','navigation-restart','no-browser'],'workspace':str(work)},ensure_ascii=False),flush=True)

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda value:Path(value).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/models-config');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.reference)
