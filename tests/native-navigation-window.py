import argparse
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from urllib.parse import quote
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('nav_helpers',ROOT/'tests/native-plugin-window.py');helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers);resources=helpers.resources

def run(binary,output,size,reference=False):
    work=Path(tempfile.mkdtemp(prefix='pi-native-navigation-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in [project,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
    resources.helpers.fixture(agent,project,9)
    paths=[];packages=[]
    for suffix in ['a','b']:
      skill=agent/f'skills/nav-{suffix}/SKILL.md';skill.parent.mkdir(parents=True);skill.write_text(f'---\nname: nav-{suffix}\ndescription: 导航恢复{suffix}\n---\ntext\n',encoding='utf8');paths.append(skill)
      package=project/f'local plugin {suffix}';package.mkdir();(package/'package.json').write_text(json.dumps({'name':f'pi-local-{suffix}','version':'0.1.0','pi':{'skills':[]}}),encoding='utf8');packages.append(package)
    settings=agent/'settings.json';value=json.loads(settings.read_text(encoding='utf8')) if settings.exists() else {};value['packages']=[str(path) for path in packages];settings.write_text(json.dumps(value),encoding='utf8')
    pref=agent/'native-ui.json';pref.write_text(json.dumps({'version':1,'theme':'light','locale':'zh-CN','unknown':{'keep':True},'settingsNavigation':{'other':'preserved','selections':{'unrelated':'retained'}}}),encoding='utf8')
    env=dict(os.environ)
    for key in list(env):
      if key.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in key.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
    env.pop('NODE_PATH',None);env.pop('NODE_OPTIONS',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project))
    launch=binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
      env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
      for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    phases=[('first',[
      {'t':4,'type':'tap','key':'settings'},{'t':7,'type':'tap','key':'settings-tab-skills'},{'t':10,'type':'tap','key':'skill-item-1'},{'t':12,'type':'tap','key':'skill-copy-file'},{'t':14,'type':'mark','name':'skill-selected'},
      {'t':16,'type':'tap','key':'settings-tab-plugins'},{'t':19,'type':'wheel','key':'plugin-list-scroll','dy':-300},{'t':20,'type':'tap','key':'plugin-'+quote('global\0'+str(packages[1]),safe='')},{'t':22,'type':'mark','name':'plugin-selected'},
      {'t':24,'type':'tap','key':'settings-close'},{'t':26,'type':'tap','key':'settings'},{'t':30,'type':'mark','name':'plugin-reopened'},
      {'t':32,'type':'tap','key':'settings-tab-skills'},{'t':35,'type':'tap','key':'skill-copy-file'},{'t':37,'type':'mark','name':'skill-reopened'},
      {'t':39,'type':'tap','key':'settings-close'},{'t':41,'type':'mark','name':'navigation-saved'}]),('restart',[
      {'t':4,'type':'tap','key':'settings'},{'t':8,'type':'tap','key':'skill-copy-file'},{'t':10,'type':'mark','name':'skill-restarted'},
      {'t':12,'type':'tap','key':'settings-tab-plugins'},{'t':16,'type':'tap','key':'plugin-copy-source'},{'t':18,'type':'mark','name':'plugin-restarted'},
      {'t':20,'type':'tap','key':'settings-close'},{'t':22,'type':'mark','name':'navigation-restarted'}])]
    selected_skill=None
    for phase,events in phases:
      if phase=="restart":
        for event in events:event["t"]+=6
      script=work/f'{phase}.json';script.write_text(json.dumps({'events':events}),encoding='utf8');log=output/f'{size}-{phase}.log'
      with log.open('w',encoding='utf8') as handle:
        process=subprocess.Popen([str(launch),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
        try:
          for marker in [event['name'] for event in events if event.get('type')=='mark']:
            resources.wait_for(process,log,marker)
            saved=json.loads(pref.read_text(encoding='utf8'));assert saved['unknown']=={'keep':True};nav=saved['settingsNavigation'];assert nav['other']=='preserved' and nav['selections']['unrelated']=='retained'
            skill_key=json.dumps(['skills',str(project)],ensure_ascii=False,separators=(',',':'));plugin_key=json.dumps(['plugins',str(project)],ensure_ascii=False,separators=(',',':'))
            if marker=='skill-selected':selected_skill=helpers.clipboard_text();assert selected_skill==str(paths[1]),selected_skill
            if marker in ['skill-selected','skill-reopened','skill-restarted']:assert helpers.clipboard_text()==selected_skill;assert nav['section']=='skills';assert nav['selections'][skill_key]==selected_skill
            if marker in ['plugin-selected','plugin-reopened','plugin-restarted']:assert nav['section']=='plugins';assert nav['selections'][plugin_key]=='global\0'+str(packages[1])
            if marker=='plugin-restarted':assert helpers.clipboard_text()==str(packages[1])
            resources.helpers.capture_native(process,output/f'{size}-{marker}.png');print(json.dumps({'size':size,'step':marker}),flush=True)
        except Exception:
          if process.poll() is None:resources.helpers.capture_native(process,output/f'{size}-failure.png')
          print('Retained fixture: '+str(work),flush=True);raise
        finally:resources.helpers.close_window(process)
    if reference:
      for phase in ['first','restart']:
        electron=resources.helpers.Electron(dict(env,PI_COMPARE_THEME='light'),work)
        try:
          width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);electron.command('settings-nav-open')
          if phase=='first':
            electron.command('settings-nav-section',label='技能');electron.command('settings-nav-select',name='nav-b');electron.command('settings-nav-section',label='插件');electron.command('settings-nav-select',name='pi-local-b');electron.command('settings-nav-close');electron.command('settings-nav-open');value=electron.command('settings-nav-read');assert value['state']['section']=='plugins',value;electron.command('capture',path=str(output/f'{size}-electron-plugin-reopened.png'));electron.command('settings-nav-section',label='技能')
          value=electron.command('settings-nav-read');assert value['state']['section']=='skills',value
          keys=value['state']['selections'];assert keys[json.dumps(['skills',str(project)],ensure_ascii=False,separators=(',',':'))]==str(paths[1]);assert str(packages[1]) in keys[json.dumps(['plugins',str(project)],ensure_ascii=False,separators=(',',':'))]
          electron.command('capture',path=str(output/f'{size}-electron-skill-{phase}.png'));electron.command('settings-nav-close')
        finally:electron.close()
      print(json.dumps({'reference':'Electron','size':size,'navigation':'passed'}),flush=True)
    print(json.dumps({'size':size,'passed':['last-section-reopen','skill-selection-return','plugin-selection-return','restart-section','restart-both-selections','unknown-navigation-and-preferences-retained'],'workspace':str(work)},ensure_ascii=False),flush=True)

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda value:Path(value).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/navigation');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.reference)
