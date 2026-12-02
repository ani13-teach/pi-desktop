import argparse
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('runtime_helpers',ROOT/'tests/native-plugin-window.py');helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers);resources=helpers.resources

def run(binary,output,size,reference=False):
    work=Path(tempfile.mkdtemp(prefix='pi-native-agent-runtime-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in [project/'.pi',home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
    resources.helpers.fixture(agent,project,12)
    global_file=agent/'subagents.json';project_file=project/'.pi/subagents.json';global_file.write_text(json.dumps({'maxConcurrent':21,'scopeModels':True,'unknown':{'keep':'global'}}),encoding='utf8');project_file.write_text(json.dumps({'maxConcurrent':9,'unknown':{'keep':'project'}}),encoding='utf8');(agent/'native-ui.json').write_text('{"version":1,"theme":"light","locale":"zh-CN"}',encoding='utf8')
    events=[{'t':6,'type':'tap','key':'settings'},{'t':9,'type':'tap','key':'settings-tab-agents'},{'t':12,'type':'tap','key':'agent-runtime-open'},{'t':15,'type':'mark','name':'runtime-global'},
      {'t':17,'type':'wheel','key':'agent-detail-scroll','dy':-120},{'t':19,'type':'tap','key':'agent-runtime-field-maxConcurrent'},{'t':19.3,'type':'key','name':'a','cmd':True},{'t':19.6,'paste':'0'},{'t':22,'type':'mark','name':'runtime-invalid'},
      {'t':24,'type':'tap','key':'agent-runtime-field-maxConcurrent'},{'t':24.3,'type':'key','name':'a','cmd':True},{'t':24.6,'paste':'23'},{'t':26,'type':'tap','key':'agent-runtime-save'},{'t':29,'type':'mark','name':'runtime-global-saved'},
      {'t':31,'type':'wheel','key':'agent-detail-scroll','dy':1000},{'t':33,'type':'tap','key':'agent-runtime-scope-trigger'},{'t':34,'type':'tap','key':'option1'},{'t':37,'type':'mark','name':'runtime-project'},
      {'t':39,'type':'wheel','key':'agent-detail-scroll','dy':-120},{'t':41,'type':'tap','key':'agent-runtime-inherit-maxConcurrent'},{'t':43,'type':'mark','name':'runtime-inherited-draft'},{'t':45,'type':'tap','key':'agent-runtime-save'},{'t':48,'type':'mark','name':'runtime-project-saved'},
      {'t':50,'type':'wheel','key':'agent-detail-scroll','dy':1000},{'t':52,'type':'tap','key':'agent-runtime-scope-trigger'},{'t':53,'type':'tap','key':'option0'},{'t':56,'type':'wheel','key':'agent-detail-scroll','dy':-120},{'t':58,'type':'tap','key':'agent-runtime-inherit-maxConcurrent'},{'t':60,'type':'tap','key':'agent-runtime-save'},{'t':63,'type':'mark','name':'runtime-global-inherited'},
      {'t':65,'type':'tap','key':'agent-runtime-field-maxConcurrent'},{'t':65.3,'type':'key','name':'a','cmd':True},{'t':65.6,'paste':'31'},{'t':67,'type':'wheel','key':'agent-detail-scroll','dy':1000},{'t':69,'type':'tap','key':'agent-runtime-scope-trigger'},{'t':70,'type':'tap','key':'option1'},{'t':73,'type':'mark','name':'runtime-scope-discards'},
      {'t':75,'type':'tap','key':'agent-runtime-scope-trigger'},{'t':76,'type':'tap','key':'option0'},{'t':79,'type':'mark','name':'runtime-read-failed'},{'t':81,'type':'tap','key':'agent-runtime-retry'},{'t':84,'type':'mark','name':'runtime-read-recovered'},{'t':86,'type':'tap','key':'settings-close'},{'t':88,'type':'mark','name':'runtime-closed'}]
    script=work/'actions.json';script.write_text(json.dumps({'events':events}),encoding='utf8');env=dict(os.environ)
    for key in list(env):
      if key.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in key.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
    env.pop('NODE_PATH',None);env.pop('NODE_OPTIONS',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project))
    launch=binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
      env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
      for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    log=output/f'{size}-runtime.log'
    with log.open('w',encoding='utf8') as handle:
      process=subprocess.Popen([str(launch),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
      try:
        for marker in [event['name'] for event in events if event.get('type')=='mark']:
          resources.wait_for(process,log,marker)
          if marker=='runtime-read-failed':
            assert global_file.read_text(encoding='utf8')=='{broken';global_file.write_text(json.dumps({'scopeModels':True,'unknown':{'keep':'global'}}),encoding='utf8')
          global_value=json.loads(global_file.read_text(encoding='utf8'));project_value=json.loads(project_file.read_text(encoding='utf8'));assert global_value['unknown']=={'keep':'global'} and project_value['unknown']=={'keep':'project'}
          if marker in ['runtime-global','runtime-invalid']:assert global_value['maxConcurrent']==21
          if marker in ['runtime-global-saved','runtime-project','runtime-inherited-draft','runtime-project-saved']:assert global_value['maxConcurrent']==23
          if marker in ['runtime-project','runtime-inherited-draft']:assert project_value['maxConcurrent']==9
          if marker in ['runtime-project-saved','runtime-global-inherited','runtime-scope-discards','runtime-closed']:assert 'maxConcurrent' not in project_value
          if marker in ['runtime-global-inherited','runtime-scope-discards','runtime-closed']:assert 'maxConcurrent' not in global_value
          if marker=='runtime-closed':
            rows=resources.helpers.sample([process.pid],samples=1);details=(rows[0] if isinstance(rows,list) else rows)['detail'];assert not any('msedgewebview2' in str(item).lower() for item in details)
          resources.helpers.capture_native(process,output/f'{size}-{marker}.png');print(json.dumps({'size':size,'step':marker}),flush=True)
          if marker=='runtime-scope-discards':global_file.write_text('{broken',encoding='utf8')
      except Exception:
        if process.poll() is None:resources.helpers.capture_native(process,output/f'{size}-failure.png')
        print('Retained fixture: '+str(work),flush=True);raise
      finally:resources.helpers.close_window(process)
    if reference:
      electron=resources.helpers.Electron(dict(env,PI_COMPARE_THEME='light'),work)
      try:
        width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);electron.command('settings-nav-open');electron.command('settings-nav-section',label='子代理');electron.command('settings-nav-select',name='运行设置');electron.command('capture',path=str(output/f'{size}-electron-runtime.png'));print(json.dumps({'reference':'Electron','size':size,'agent-runtime':'passed'}),flush=True)
      finally:electron.close()
    print(json.dumps({'size':size,'passed':['runtime-schema','invalid-does-not-save','global-override','project-scope','inheritance-preview','project-remove-override','global-remove-override','scope-discards-draft','unknown-settings-retained','read-failure-retry','no-browser'],'workspace':str(work)},ensure_ascii=False),flush=True)

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda value:Path(value).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/agent-runtime');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.reference)
