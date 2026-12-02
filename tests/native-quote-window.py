import argparse
import http.server
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('quote_resources',ROOT/'tests/native-resource-window.py');resources=importlib.util.module_from_spec(spec);spec.loader.exec_module(resources)

def run(binary,output,size,reference=False):
    work=Path(tempfile.mkdtemp(prefix='pi-native-quotes-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in [project,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
    model=resources.helpers.MockModel;model.requests=[];server=http.server.ThreadingHTTPServer(('127.0.0.1',0),model);threading.Thread(target=server.serve_forever,daemon=True).start()
    session=resources.helpers.fixture(agent,project,server.server_port,history=True);history=agent/'sessions/memory-fixture/history.jsonl'
    entries=[json.loads(line) for line in history.read_text(encoding='utf8').splitlines()][:4]
    entries[2]['message']['content']=[{'type':'text','text':'请保留上下文，核对中文选区引用。'}]
    paragraph='引用测试，中文选区需要保留原文，创建新分支时保留当前消息之前的上下文。'*5
    entries[3]['message']['content']=[{'type':'text','text':paragraph}]
    history.write_text(''.join(json.dumps(entry,ensure_ascii=False)+'\n' for entry in entries),encoding='utf8')
    (agent/'native-ui.json').write_text(json.dumps({'version':1,'locale':'zh-CN','theme':'light','quoteSelection':True}),encoding='utf8')
    env=dict(os.environ)
    for key in list(env):
      if key.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in key.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
    env.pop('NODE_PATH',None);env.pop('NODE_OPTIONS',None)
    env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project),PI_NATIVE_THEME='light',PI_NATIVE_SESSION=session)
    launch=binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
      env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
      for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    events=[{'t':5,'type':'tap','key':'composer'},{'t':5.3,'paste':'未发送的当前草稿。'},
      {'t':7,'type':'drag','key':'message-text-1-0','dx':150,'dy':0,'dur':0.4},{'t':9,'type':'mark','name':'quote-toolbar'},
      {'t':10,'type':'tap','key':'quote-here'},{'t':12,'type':'mark','name':'quote-inserted'},
      {'t':14,'type':'drag','key':'message-text-1-0','dx':150,'dy':0,'dur':0.4},{'t':16,'type':'tap','key':'quote-new'},
      {'t':19,'type':'mark','name':'quote-input'},
      {'t':20,'type':'tap','key':'quote-composer'},{'t':20.2,'type':'key','name':'End','ctrl':True},{'t':20.4,'paste':'请解释引用部分。'},
      {'t':22,'type':'tap','key':'quote-send'},{'t':33,'type':'mark','name':'quote-forked'},
      {'t':35,'type':'tap','key':session},{'t':38,'type':'mark','name':'source-draft-restored'}]
    script=work/'actions.json';script.write_text(json.dumps({'events':events}),encoding='utf8');log=output/f'{size}-quotes.log'
    try:
      with log.open('w',encoding='utf8') as handle:
        process=subprocess.Popen([str(launch),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
        try:
          for marker in ['quote-toolbar','quote-inserted','quote-input','quote-forked','source-draft-restored']:
            resources.wait_for(process,log,marker)
            if marker not in ['quote-forked','source-draft-restored']:assert not model.requests,'Quote action sent before user submit'
            else:
              assert len(model.requests)==1,model.requests
              files=list(agent.glob('sessions/**/*.jsonl'));assert len(files)==2,[str(file) for file in files]
              source=[json.loads(line) for line in history.read_text(encoding='utf8').splitlines()];assert len([entry for entry in source if entry.get('type')=='message'])==2
              branch=next(file for file in files if file!=history);records=[json.loads(line) for line in branch.read_text(encoding='utf8').splitlines()];new_users=[entry['message'] for entry in records if entry.get('type')=='message' and entry['message'].get('role')=='user']
              assert len(new_users)==2,new_users;prompt=''.join(block.get('text','') for block in new_users[-1]['content']);assert '关于这段内容：' in prompt and '> ' in prompt and '请解释引用部分。' in prompt,prompt
              assert resources.helpers.ANSWER in branch.read_text(encoding='utf8')
              chosen=prompt.split('\n\n')[1].removeprefix('> ')
            resources.helpers.capture_native(process,output/f'{size}-{marker}.png');print(json.dumps({'size':size,'step':marker}),flush=True)
        except Exception:
          if process.poll() is None:resources.helpers.capture_native(process,output/f'{size}-failure.png')
          print('Retained fixture: '+str(work),flush=True);raise
        finally:resources.helpers.close_window(process)
      if reference:
        electron=resources.helpers.Electron(dict(env,PI_COMPARE_THEME='light'),work)
        try:
          width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height)
          electron.command('general-open');electron.command('quote-preference');electron.command('general-save',theme='light',quote=True);electron.command('general-close')
          electron.command('draft-set',text='未发送的当前草稿。');electron.command('quote-select',text=chosen);electron.command('capture',path=str(output/f'{size}-electron-toolbar.png'));electron.command('quote-action',action='here');electron.command('capture',path=str(output/f'{size}-electron-inserted.png'))
          electron.command('quote-select',text=chosen);electron.command('quote-action',action='new');electron.command('capture',path=str(output/f'{size}-electron-input.png'))
          print(json.dumps({'reference':'Electron','size':size,'quote':'passed'}),flush=True)
        finally:electron.close()
      print(json.dumps({'size':size,'passed':['native-text-selection','quote-toolbar','current-composer-insert','new-branch-prompt','explicit-submit','source-history-retained','fork-context-retained','actual-model-reply'],'workspace':str(work)},ensure_ascii=False),flush=True)
    finally:server.shutdown()

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda value:Path(value).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/quotes');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.reference)
