import argparse
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('agent_helpers',ROOT/'tests/native-plugin-window.py');helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers);resources=helpers.resources

def run(binary,output,size,reference=False):
    work=Path(tempfile.mkdtemp(prefix='pi-native-agents-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in [project,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
    resources.helpers.fixture(agent,project,11)
    (agent/"agents").mkdir()
    source=agent/'agents/fixture.md';original='---\nname: fixture\ndisplayName: Native fixture\ndescription: Original description\ntools: read,bash\nloadSkills: false\nloadExtensions: true\nmaxTurns: 12\nmodel: test/native\nmodelIdentityVersion: 1\ncustom-field: retained\n---\nOriginal system prompt.\n';source.write_text(original,encoding='utf8')
    (agent/'native-ui.json').write_text('{"version":1,"theme":"light","locale":"zh-CN"}',encoding='utf8')
    reference_agent=work/"reference-agent"
    if reference:shutil.copytree(agent,reference_agent)
    events=[{'t':6,'type':'tap','key':'settings'},{'t':9,'type':'tap','key':'settings-tab-agents'},{'t':12,'type':'wheel','key':'agent-list-scroll','dy':-1200},{'t':14,'type':'tap','key':'agent-item-0'},{'t':16,'type':'mark','name':'agent-loaded'},
      {'t':17,'type':'wheel','key':'agent-detail-scroll','dy':-260},{'t':18,'type':'tap','key':'agent-field-description'},{'t':18.3,'type':'key','name':'a','cmd':True},{'t':18.6,'paste':'中文编辑说明'},{'t':19,'type':'wheel','key':'agent-detail-scroll','dy':500},{'t':20,'type':'tap','key':'agent-enabled'},{'t':23,'type':'mark','name':'agent-disabled'},
      {'t':25,'type':'tap','key':'agent-save'},{'t':28,'type':'mark','name':'agent-saved'},{'t':30,'type':'tap','key':'agent-duplicate'},{'t':32,'type':'mark','name':'agent-duplicated'},{'t':34,'type':'tap','key':'agent-save'},{'t':37,'type':'mark','name':'agent-copy-saved'},
      {'t':39,'type':'tap','key':'agent-delete'},{'t':41,'type':'mark','name':'agent-delete-confirmation'},{'t':43,'type':'tap','key':'agent-delete-cancel'},{'t':45,'type':'mark','name':'agent-delete-cancelled'},{'t':47,'type':'tap','key':'agent-delete'},{'t':49,'type':'tap','key':'agent-delete-confirm'},{'t':52,'type':'mark','name':'agent-removed'},
      {'t':54,'type':'tap','key':'agent-create'},{'t':56,'type':'tap','key':'agent-field-name'},{'t':56.3,'type':'key','name':'a','cmd':True},{'t':56.6,'paste':'../invalid'},{'t':58,'type':'tap','key':'agent-save'},{'t':60,'type':'mark','name':'agent-invalid'},
      {'t':62,'type':'tap','key':'agent-field-name'},{'t':62.3,'type':'key','name':'a','cmd':True},{'t':62.6,'paste':'native-created'},{'t':64,'type':'tap','key':'agent-save'},{'t':67,'type':'mark','name':'agent-created'},
      {'t':69,'type':'tap','key':'settings-close'},{'t':71,'type':'tap','key':'settings'},{'t':75,'type':'mark','name':'agent-reopened'},{'t':77,'type':'tap','key':'settings-close'},{'t':79,'type':'mark','name':'agents-closed'}]
    if int(size.split('x')[0])>=1000:
      next(event for event in events if event['t']==17)['dy']=-120
    script=work/'actions.json';script.write_text(json.dumps({'events':events}),encoding='utf8');env=dict(os.environ)
    for key in list(env):
      if key.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in key.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
    env.pop('NODE_PATH',None);env.pop('NODE_OPTIONS',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project))
    launch=binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
      env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
      for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    log=output/f'{size}-agents.log';copy=agent/'agents/fixture-copy.md';created=agent/'desktop-agents/native-created.md'
    with log.open('w',encoding='utf8') as handle:
      process=subprocess.Popen([str(launch),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
      try:
        for marker in [event['name'] for event in events if event.get('type')=='mark']:
          resources.wait_for(process,log,marker)
          if marker=='agent-disabled':
            value=source.read_text(encoding='utf8');assert 'enabled: false' in value and 'Original description' in value and '中文编辑说明' not in value,value
          if marker=='agent-saved':
            value=source.read_text(encoding='utf8');assert '中文编辑说明' in value and 'Original system prompt.' in value and 'custom-field: retained' in value and 'maxTurns: 12' in value and 'enabled: false' in value,value
          if marker in ['agent-copy-saved','agent-delete-confirmation','agent-delete-cancelled']:assert copy.exists(),copy
          if marker=='agent-removed':assert not copy.exists() and source.exists()
          if marker=='agent-invalid':assert not (agent/'desktop-agents/custom-agent.md').exists() and not created.exists()
          if marker in ['agent-created','agent-reopened','agents-closed']:
            assert created.exists(),created;nav=json.loads((agent/'native-ui.json').read_text(encoding='utf8'))['settingsNavigation'];assert nav['section']=='agents';selection=nav['selections'][json.dumps(['agents',str(project)],ensure_ascii=False,separators=(',',':'))];assert selection=='builtin:'+str(created),selection
          resources.helpers.capture_native(process,output/f'{size}-{marker}.png');print(json.dumps({'size':size,'step':marker}),flush=True)
      except Exception:
        if process.poll() is None:resources.helpers.capture_native(process,output/f'{size}-failure.png')
        print('Retained fixture: '+str(work),flush=True);raise
      finally:resources.helpers.close_window(process)
    if reference:
      electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME='light'),work)
      try:
        width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);electron.command('settings-nav-open');electron.command('settings-nav-section',label='子代理');electron.command('settings-nav-select',name='fixture');electron.command('capture',path=str(output/f'{size}-electron-agent-loaded.png'));print(json.dumps({'reference':'Electron','size':size,'agents':'passed'}),flush=True)
      finally:electron.close()
    print(json.dumps({'size':size,'passed':['profile-edit','toggle-preserves-draft','hidden-fields','duplicate','delete-confirm-cancel','delete','invalid-name-retains-draft','create-builtin','navigation-return'],'workspace':str(work)},ensure_ascii=False),flush=True)

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda value:Path(value).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/agents');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.reference)
