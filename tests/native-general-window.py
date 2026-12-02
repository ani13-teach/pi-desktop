import argparse
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('general_resources',ROOT/'tests/native-resource-window.py');resources=importlib.util.module_from_spec(spec);spec.loader.exec_module(resources)


def run(binary,output,size,reference=False):
    work=Path(tempfile.mkdtemp(prefix='pi-native-general-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in [project,agent,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
    (agent/'settings.json').write_text(json.dumps({'packages':[]}),encoding='utf8')
    events=[{'t':4,'type':'tap','key':'settings'},{'t':7,'type':'mark','name':'general-open'},
      {'t':8,'type':'tap','key':'general-theme-rose'},{'t':8.2,'type':'key','name':'ArrowRight'},{'t':8.35,'type':'key','name':'ArrowLeft'},
      {'t':8.5,'type':'wheel','key':'settings-content-scroll','dy':-350},
      {'t':9,'type':'tap','key':'general-chat-width'},{'t':9.2,'type':'key','name':'End'},
      {'t':9.5,'type':'wheel','key':'settings-content-scroll','dy':-100},
      {'t':10,'type':'tap','key':'general-chat-font-size'},{'t':10.2,'type':'key','name':'End'},
      {'t':12,'type':'key','name':'Escape'},{'t':13,'type':'mark','name':'discard-confirm'},
      {'t':14,'type':'tap','key':'general-keep-editing'},
      {'t':15,'type':'wheel','key':'settings-content-scroll','dy':-300},
      {'t':16,'type':'tap','key':'general-code'},{'t':17,'type':'tap','key':'general-shell'},
      {'t':19,'type':'tap','key':'general-save'},{'t':23,'type':'mark','name':'saved'},
      {'t':24,'type':'key','name':'Escape'},{'t':26,'type':'mark','name':'applied'},
      {'t':28,'type':'tap','key':'settings'},{'t':31,'type':'mark','name':'reopened'},
      {'t':32,'type':'tap','key':'general-reset'},{'t':33,'type':'key','name':'Escape'},
      {'t':34,'type':'mark','name':'reset-discard-confirm'},{'t':36,'type':'tap','key':'general-discard'},
      {'t':38,'type':'mark','name':'discarded'}]
    script=work/'actions.json';script.write_text(json.dumps({'events':events}),encoding='utf8')
    env=dict(os.environ)
    for key in list(env):
      if key.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in key.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
    env.pop('NODE_PATH',None);env.pop('NODE_OPTIONS',None)
    env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project))
    launch=binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
      env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0])
      launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
      for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    preferences=agent/'native-ui.json';log=output/f'{size}-general.log'
    with log.open('w',encoding='utf8') as handle:
      process=subprocess.Popen([str(launch),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
      try:
        for marker in ['general-open','discard-confirm','saved','applied','reopened','reset-discard-confirm','discarded']:
          resources.wait_for(process,log,marker)
          if marker in ['general-open','discard-confirm'] and preferences.exists():
            saved=json.loads(preferences.read_text(encoding='utf8'));assert not any(key in saved for key in ['theme','chatWidth','chatFontSize','codeMode','powershell']),saved
          if marker in ['saved','applied','reopened','discarded']:
            value=json.loads(preferences.read_text(encoding='utf8'));assert value['theme']=='rose' and value['chatWidth']==2000 and value['chatFontSize']==24,value
            tools=json.loads((agent/'settings.json').read_text(encoding='utf8'))['defaultTools'];assert 'codemode' in tools and 'powershell' in tools and 'bash' not in tools,tools
          if marker=='applied':
            rows=resources.helpers.sample([process.pid],samples=1);details=(rows[0] if isinstance(rows,list) else rows)['detail'];assert not any('msedgewebview2' in str(item).lower() for item in details)
          resources.helpers.capture_native(process,output/f'{size}-{marker}.png');print(json.dumps({'size':size,'step':marker}),flush=True)
      except Exception:
        if process.poll() is None:resources.helpers.capture_native(process,output/f'{size}-failure.png')
        print('Retained fixture: '+str(work),flush=True);raise
      finally:resources.helpers.close_window(process)
    script.write_text(json.dumps({'events':[{'t':7,'type':'mark','name':'preferences-restored'},{'t':8,'type':'tap','key':'settings'},{'t':11,'type':'mark','name':'settings-restored'}]}),encoding='utf8')
    restart=output/f'{size}-restored.log'
    with restart.open('w',encoding='utf8') as handle:
      process=subprocess.Popen([str(launch),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
      try:
        for marker in ['preferences-restored','settings-restored']:
          resources.wait_for(process,restart,marker);resources.helpers.capture_native(process,output/f'{size}-{marker}.png')
      finally:resources.helpers.close_window(process)
    if reference:
      reference_agent=work/'reference-agent';reference_agent.mkdir();(reference_agent/'settings.json').write_text('{"packages":[]}',encoding='utf8')
      reference_env=dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME='auto')
      electron=resources.helpers.Electron(reference_env,work)
      try:
        width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height)
        electron.command('general-open');electron.command('capture',path=str(output/f'{size}-electron-general-open.png'))
        electron.command('general-edit');electron.command('capture',path=str(output/f'{size}-electron-draft.png'))
        electron.command('general-save');electron.command('capture',path=str(output/f'{size}-electron-saved.png'))
        electron.command('general-close');electron.command('capture',path=str(output/f'{size}-electron-applied.png'))
        print(json.dumps({'reference':'Electron','size':size,'settings':'passed'}),flush=True)
      finally:electron.close()
    print(json.dumps({'size':size,'passed':['draft-does-not-save','dirty-close-confirmation','theme-font-width-save','code-shell-save','reset-discard','restart-restores','no-browser'],'workspace':str(work)},ensure_ascii=False),flush=True)

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda value:Path(value).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/general');p.add_argument('--size',default='1100x650');p.add_argument('--reference',action='store_true');args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.reference)
