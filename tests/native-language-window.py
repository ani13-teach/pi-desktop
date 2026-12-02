import argparse
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('language_resources',ROOT/'tests/native-resource-window.py');resources=importlib.util.module_from_spec(spec);spec.loader.exec_module(resources)


def run(binary,output,size,reference):
    work=Path(tempfile.mkdtemp(prefix='pi-native-language-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in [project,agent,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
    (agent/'settings.json').write_text('{"packages":[]}',encoding='utf8')
    script=work/'actions.json'
    script.write_text(json.dumps({'events':[
      {'t':4,'type':'tap','key':'settings'},{'t':7,'type':'mark','name':'chinese-settings'},
      {'t':8,'type':'wheel','key':'settings-content-scroll','dy':-2400},
      {'t':9,'type':'tap','key':'general-locale-en'},{'t':11,'type':'mark','name':'language-draft'},
      {'t':12,'type':'tap','key':'general-save'},{'t':16,'type':'mark','name':'english-saved'},
      {'t':17,'type':'key','name':'Escape'},{'t':19,'type':'mark','name':'english-chat'},
      {'t':20,'type':'tap','key':'settings'},{'t':23,'type':'mark','name':'english-settings'},
      {'t':24,'type':'wheel','key':'settings-content-scroll','dy':-2400},
      {'t':25,'type':'tap','key':'general-locale-zh-TW'},{'t':26,'type':'tap','key':'general-save'},
      {'t':30,'type':'mark','name':'traditional-saved'},{'t':31,'type':'key','name':'Escape'},
      {'t':33,'type':'mark','name':'traditional-chat'}]}),encoding='utf8')
    env=dict(os.environ)
    for key in list(env):
      if key.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in key.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
    env.pop('NODE_PATH',None);env.pop('NODE_OPTIONS',None)
    env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project),PI_NATIVE_LOCALE='zh-CN')
    launch=binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
      env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
      for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    preferences=agent/'native-ui.json';log=output/f'{size}-languages.log'
    with log.open('w',encoding='utf8') as handle:
      process=subprocess.Popen([str(launch),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
      try:
        for marker in ['chinese-settings','language-draft','english-saved','english-chat','english-settings','traditional-saved','traditional-chat']:
          resources.wait_for(process,log,marker)
          if marker in ['chinese-settings','language-draft']:
            current=json.loads(preferences.read_text(encoding='utf8'))if preferences.exists()else{}
            assert current.get('locale','zh-CN')=='zh-CN',current
            assert not any(key in current for key in ['theme','soundEnabled','chatFontSize','chatMaxWidth']),current
          else:assert json.loads(preferences.read_text(encoding='utf8'))['locale']==('en' if marker.startswith('english') else 'zh-TW')
          resources.helpers.capture_native(process,output/f'{size}-{marker}.png');print(json.dumps({'size':size,'step':marker}),flush=True)
      except Exception:
        if process.poll() is None:resources.helpers.capture_native(process,output/f'{size}-failure.png')
        print('Retained fixture: '+str(work),flush=True);raise
      finally:resources.helpers.close_window(process)
    env.pop('PI_NATIVE_LOCALE')
    script.write_text(json.dumps({'events':[{'t':7,'type':'mark','name':'locale-restored'},{'t':8,'type':'tap','key':'settings'},{'t':11,'type':'mark','name':'settings-restored'}]}),encoding='utf8')
    restored=output/f'{size}-restored.log'
    with restored.open('w',encoding='utf8') as handle:
      process=subprocess.Popen([str(launch),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
      try:
        for marker in ['locale-restored','settings-restored']:
          resources.wait_for(process,restored,marker);resources.helpers.capture_native(process,output/f'{size}-{marker}.png')
      finally:resources.helpers.close_window(process)
    if reference:
      reference_agent=work/'reference-agent';reference_agent.mkdir();(reference_agent/'settings.json').write_text('{"packages":[]}',encoding='utf8')
      electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME='auto'),work)
      try:
        width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height)
        for locale in ['en','zh-TW']:
          electron.command('general-open');electron.command('general-locale',locale=locale);electron.command('general-save',locale=locale,theme='auto');electron.command('capture',path=str(output/f'{size}-electron-{locale}-settings.png'));electron.command('general-close');electron.command('capture',path=str(output/f'{size}-electron-{locale}-chat.png'))
        print(json.dumps({'reference':'Electron','size':size,'locales':['en','zh-TW']}),flush=True)
      finally:electron.close()
    print(json.dumps({'size':size,'passed':['language-draft','english-save','traditional-save','restart-restores'],'workspace':str(work)},ensure_ascii=False),flush=True)

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda value:Path(value).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/languages');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.reference)
