import argparse
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('picker_helpers',ROOT/'tests/native-plugin-window.py');helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers);resources=helpers.resources

def run(binary,output,size,session=False,reference=False):
    work=Path(tempfile.mkdtemp(prefix='pi-native-model-picker-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in [project,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
    session_id=resources.helpers.fixture(agent,project,13,history=session)
    models_file=agent/'models.json';config=json.loads(models_file.read_text(encoding='utf8'));base=config['providers']['memory-fixture'];base['models']=[dict(base['models'][0],id=f'model-{i}',name=f'Model {i}') for i in range(1,7)];config['providers']['other-fixture']=dict(base,models=[dict(base['models'][0],id=f'model-{i}',name=f'Model {i}') for i in range(7,13)]);models_file.write_text(json.dumps(config),encoding='utf8');settings=agent/'settings.json';value=json.loads(settings.read_text(encoding='utf8'));value['enabledModels']=['memory-fixture/*','other-fixture/*'];value['defaultModel']='model-1';settings.write_text(json.dumps(value),encoding='utf8');pref=agent/'native-ui.json';pref.write_text(json.dumps({'version':1,'theme':'light','locale':'zh-CN','unknown':'retained','modelFavorites':[{'provider':'missing','modelId':'old'}]}),encoding='utf8')
    if session:
      history=next((agent/'sessions').rglob('*.jsonl'));rows=[json.loads(line) for line in history.read_text(encoding='utf8').splitlines()];rows[1]['modelId']='model-1';history.write_text(''.join(json.dumps(row)+'\n' for row in rows),encoding='utf8')
    reference_agent=work/'reference-agent'
    if reference:shutil.copytree(agent,reference_agent)
    suffix=json.dumps(['other-fixture','model-10'],separators=(',',':'))
    events=[{'t':7,'type':'tap','key':'chat-model-picker-trigger'},{'t':10,'type':'mark','name':'picker-open'},
      {'t':12,'type':'tap','key':'model-picker-search'},{'t':12.3,'paste':'model-10'},{'t':15,'type':'mark','name':'picker-filtered'},
      {'t':17,'type':'tap','key':'model-picker-favorite-'+suffix},{'t':20,'type':'mark','name':'picker-favorited'},{'t':22,'type':'tap','key':'model-picker-option-'+suffix},{'t':25,'type':'mark','name':'picker-chosen'},
      {'t':27,'type':'tap','key':'chat-model-picker-trigger'},{'t':30,'type':'mark','name':'picker-reopened'},{'t':32,'type':'tap','key':'model-picker-search'},{'t':32.3,'paste':'definitely-no-model'},{'t':35,'type':'mark','name':'picker-empty'},{'t':37,'type':'key','name':'Escape'},{'t':40,'type':'mark','name':'picker-closed'}]
    script=work/'actions.json';script.write_text(json.dumps({'events':events}),encoding='utf8');env=dict(os.environ)
    for key in list(env):
      if key.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in key.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
    env.pop('NODE_PATH',None);env.pop('NODE_OPTIONS',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project))
    if session:env["PI_NATIVE_SESSION"]=session_id
    launch=binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
      env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
      for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    for phase in ['first','restart','agent']:
      if phase=='restart':events=[{'t':7,'type':'tap','key':'chat-model-picker-trigger'},{'t':10,'type':'mark','name':'picker-restored'},{'t':12,'type':'tap','key':'model-picker-favorite-'+suffix},{'t':15,'type':'mark','name':'picker-unfavorited'},{'t':17,'type':'key','name':'Escape'},{'t':20,'type':'mark','name':'picker-finished'}];script.write_text(json.dumps({'events':events}),encoding='utf8')
      if phase=='agent':
        events=[{'t':7,'type':'tap','key':'settings'},{'t':10,'type':'tap','key':'settings-tab-agents'},{'t':13,'type':'tap','key':'agent-create'},{'t':15,'type':'wheel','key':'agent-detail-scroll','dy':-1500},{'t':17,'type':'tap','key':'agent-group-model'},{'t':19,'type':'wheel','key':'agent-detail-scroll','dy':-250},{'t':21,'type':'tap','key':'agent-model-picker-model-trigger'},{'t':24,'type':'mark','name':'picker-agent-open'},{'t':26,'type':'tap','key':'model-picker-search'},{'t':26.3,'paste':'model-10'},{'t':29,'type':'tap','key':'model-picker-option-'+suffix},{'t':32,'type':'mark','name':'picker-agent-selected'},{'t':34,'type':'tap','key':'agent-save'},{'t':37,'type':'mark','name':'picker-agent-saved'},{'t':39,'type':'tap','key':'settings-close'},{'t':42,'type':'mark','name':'picker-agent-closed'}];script.write_text(json.dumps({'events':events}),encoding='utf8')
      log=output/f'{size}-{phase}.log'
      with log.open('w',encoding='utf8') as handle:
        process=subprocess.Popen([str(launch),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
        try:
          for marker in [event['name'] for event in events if event.get('type')=='mark']:
            resources.wait_for(process,log,marker);value=json.loads(pref.read_text(encoding='utf8'));assert value['unknown']=='retained';assert {'provider':'missing','modelId':'old'} in value['modelFavorites']
            if marker in ['picker-favorited','picker-restored']:assert {'provider':'other-fixture','modelId':'model-10'} in value['modelFavorites']
            if marker=='picker-chosen' and session:
              changes=[json.loads(line) for line in history.read_text(encoding='utf8').splitlines() if json.loads(line).get('type')=='model_change'];assert changes[-1]['provider']=='other-fixture' and changes[-1]['modelId']=='model-10',changes[-1]
            if marker=='picker-agent-saved':
              source=(agent/'desktop-agents/custom-agent.md').read_text(encoding='utf8');assert 'model: other-fixture/model-10' in source and 'modelIdentityVersion: 1' in source,source
            if marker=='picker-unfavorited':assert value['modelFavorites']==[{'provider':'missing','modelId':'old'}]
            if marker in ['picker-finished','picker-agent-closed']:
              rows=resources.helpers.sample([process.pid],samples=1);details=(rows[0] if isinstance(rows,list) else rows)['detail'];assert not any('msedgewebview2' in str(item).lower() for item in details)
            resources.helpers.capture_native(process,output/f'{size}-{marker}.png');print(json.dumps({'size':size,'step':marker}),flush=True)
        except Exception:
          if process.poll() is None:resources.helpers.capture_native(process,output/f'{size}-failure.png')
          print('Retained fixture: '+str(work),flush=True);raise
        finally:resources.helpers.close_window(process)
    if reference:
      electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME='light'),work)
      try:
        width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);electron.command('model-picker-open');electron.command('capture',path=str(output/f'{size}-electron-picker-open.png'));electron.command('model-picker-search',query='model-10');electron.command('capture',path=str(output/f'{size}-electron-picker-filtered.png'));favorites=electron.command('model-picker-favorite',key=suffix);assert {'provider':'other-fixture','modelId':'model-10'} in favorites;electron.command('model-picker-choose',name='Model 10');electron.command('model-picker-open');electron.command('capture',path=str(output/f'{size}-electron-picker-favorite.png'));print(json.dumps({'reference':'Electron','size':size,'model-picker':'passed'}),flush=True)
      finally:electron.close()
    print(json.dumps({'size':size,'passed':['search','favorite','choose','favorite-first','empty-search','escape','restart-favorites','unfavorite','unknown-and-missing-retained','agent-model-identity-save','no-browser'],'workspace':str(work)},ensure_ascii=False),flush=True)

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda value:Path(value).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/model-picker');p.add_argument('--size',default='900x650');p.add_argument('--session',action='store_true');p.add_argument('--reference',action='store_true');args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.session,args.reference)
