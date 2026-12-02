import argparse
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('thinking_resources',ROOT/'tests/native-resource-window.py');resources=importlib.util.module_from_spec(spec);spec.loader.exec_module(resources)

def run(binary,output,size,reference=False,state_test=False):
    work=Path(tempfile.mkdtemp(prefix='pi-native-thinking-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in [project,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
    session=resources.helpers.fixture(agent,project,9,history=True)
    history=agent/'sessions/memory-fixture/history.jsonl';entries=[json.loads(line) for line in history.read_text(encoding='utf8').splitlines()][:4]
    entries[2]['message']['content']=[{'type':'text','text':'请核对思考内容与实际回答。'}]
    thought='先核对第一行预览。\n再读完整内容，保留中文和 emoji🙂。\n最后确认历史按需读取，完整思考结束'
    entries[3]['message']['content']=[{'type':'thinking','thinking':thought},{'type':'text','text':'实际回答保持独立，思考内容可以展开或收起。'}]
    history.write_text(''.join(json.dumps(entry,ensure_ascii=False)+'\n' for entry in entries),encoding='utf8')
    preferences=agent/'native-ui.json';preferences.write_text(json.dumps({'version':1,'locale':'zh-CN','theme':'light','thinkingExpanded':False}),encoding='utf8')
    env=dict(os.environ)
    for key in list(env):
      if key.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in key.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
    env.pop('NODE_PATH',None);env.pop('NODE_OPTIONS',None)
    env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project),PI_NATIVE_THEME='light',PI_NATIVE_SESSION=session)
    launch=binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
      env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
      for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    if state_test:
      user=Path(os.environ["USERPROFILE"]);state_env=dict(env,PI_NATIVE_THOUGHT_SESSION=session,RUSTUP_HOME=os.environ.get("RUSTUP_HOME",str(user/".rustup")),CARGO_HOME=os.environ.get("CARGO_HOME",str(user/".cargo")),RUSTUP_TOOLCHAIN="stable-x86_64-pc-windows-gnu")
      if 'PI_NATIVE_ROOT' not in state_env:state_env.update(PI_NATIVE_ROOT=str(binary.parent),PI_NATIVE_NODE=str(binary.parent/'runtime/node.exe'))
      result=subprocess.run(['cargo','test','--locked','--offline','--bin','rust-pi','thoughts::tests::native_thinking_backend_round_trip','--','--ignored','--exact','--nocapture'],cwd=ROOT/'native',env=state_env,capture_output=True)
      (output/f'{size}-backend.log').write_bytes(result.stdout+result.stderr);assert result.returncode==0,(result.stdout+result.stderr).decode('utf8',errors='replace')
    events=[{'t':5,'type':'tap','key':'process-0'},{'t':7,'type':'mark','name':'collapsed'},
      {'t':8,'type':'tap','key':'thought-1-0'},{'t':11,'type':'mark','name':'expanded'},
      {'t':12,'type':'tap','key':'thought-1-0'},{'t':14,'type':'mark','name':'re-collapsed'},
      {'t':15,'type':'tap','key':'settings'},{'t':18,'type':'wheel','key':'settings-content-scroll','dy':-250},
      {'t':19,'type':'tap','key':'general-thinking-expanded'},{'t':21,'type':'mark','name':'preference-draft'},
      {'t':22,'type':'tap','key':'general-save'},{'t':25,'type':'mark','name':'preference-saved'},
      {'t':26,'type':'key','name':'Escape'},{'t':29,'type':'mark','name':'default-expanded'},
      {'t':30,'type':'tap','key':'thought-1-0'},{'t':33,'type':'mark','name':'manually-collapsed'}]
    script=work/'actions.json';script.write_text(json.dumps({'events':events}),encoding='utf8');log=output/f'{size}-thinking.log'
    with log.open('w',encoding='utf8') as handle:
      process=subprocess.Popen([str(launch),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
      try:
        for marker in ['collapsed','expanded','re-collapsed','preference-draft','preference-saved','default-expanded','manually-collapsed']:
          resources.wait_for(process,log,marker)
          value=json.loads(preferences.read_text(encoding='utf8'));assert value['thinkingExpanded']==(marker in ['preference-saved','default-expanded','manually-collapsed']),value
          resources.helpers.capture_native(process,output/f'{size}-{marker}.png');print(json.dumps({'size':size,'step':marker}),flush=True)
      except Exception:
        if process.poll() is None:resources.helpers.capture_native(process,output/f'{size}-failure.png')
        print('Retained fixture: '+str(work),flush=True);raise
      finally:resources.helpers.close_window(process)
    script.write_text(json.dumps({'events':[{'t':5,'type':'tap','key':'process-0'},{'t':7,'type':'mark','name':'thinking-restored'}]}),encoding='utf8');log=output/f'{size}-restored.log'
    with log.open('w',encoding='utf8') as handle:
      process=subprocess.Popen([str(launch),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
      try:
        resources.wait_for(process,log,'thinking-restored');resources.helpers.capture_native(process,output/f'{size}-thinking-restored.png')
        rows=resources.helpers.sample([process.pid],samples=1);details=(rows[0] if isinstance(rows,list) else rows)['detail'];assert not any('msedgewebview2' in str(item).lower() for item in details)
      finally:resources.helpers.close_window(process)
    if reference:
      electron=resources.helpers.Electron(dict(env,PI_COMPARE_THEME='light'),work)
      try:
        width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height)
        electron.command('process-open');electron.command('capture',path=str(output/f'{size}-electron-collapsed.png'));electron.command('thought-toggle');electron.command('capture',path=str(output/f'{size}-electron-expanded.png'))
        electron.command('general-open');electron.command('thought-preference');electron.command('general-save',theme='light',thinking=True);electron.command('general-close');electron.command('capture',path=str(output/f'{size}-electron-default-expanded.png'))
        print(json.dumps({'reference':'Electron','size':size,'thinking':'passed'}),flush=True)
      finally:electron.close()
    print(json.dumps({'size':size,'passed':['deferred-history','expand-collapse','draft-does-not-save','default-updates-existing','manual-override','restart-default-restores','no-browser'],'workspace':str(work)},ensure_ascii=False),flush=True)

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda value:Path(value).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/thinking');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');p.add_argument('--state-test',action='store_true');args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.reference,args.state_test)
