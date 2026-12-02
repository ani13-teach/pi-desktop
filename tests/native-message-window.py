import argparse
import base64
import http.server
import importlib.util
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading

ROOT=Path(__file__).resolve().parents[1]
def load(name,file):
    spec=importlib.util.spec_from_file_location(name,ROOT/'tests'/file);module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module
resources=load('message_resources','native-resource-window.py');plugins=load('message_clipboard','native-plugin-window.py')

def run(binary,output,size,reference=False,skill=False):
    from PIL import Image
    work=Path(tempfile.mkdtemp(prefix='pi-native-message-actions-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in [project,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
    model=resources.helpers.MockModel;model.requests=[];server=http.server.ThreadingHTTPServer(('127.0.0.1',0),model);threading.Thread(target=server.serve_forever,daemon=True).start()
    session=resources.helpers.fixture(agent,project,server.server_port,history=True);history=agent/'sessions/memory-fixture/history.jsonl'
    image=io.BytesIO();Image.new('RGB',(120,60),'#265dce').save(image,format='PNG');data=base64.b64encode(image.getvalue()).decode('ascii')
    first='原始提问中文🙂';answer='第一轮回答，保留原文与标点。';later='后续问题不应进入第一轮分支。'
    entries=[json.loads(line) for line in history.read_text(encoding='utf8').splitlines()][:6]
    for entry,value in zip(entries[2:],[first,answer,later,'后续回答。']):entry['message']['content']=[{'type':'text','text':value}]
    if skill:
      entries[2]['message']['content'][0]['text']='<skill name="sample" location="C:/中文/skills/sample">\nReferences are relative to C:/中文/skills/sample.\n\n'+('技能完整内容中文🙂，展开时气泡内部滚动。\n\n'*45)+'\n</skill>\n\n请解释参数🙂'
      first='/skill:sample 请解释参数🙂'
    entries[2]['message']['content'].append({'type':'image','data':data,'mimeType':'image/png'})
    if skill:entries=entries[:4]
    history.write_text(''.join(json.dumps(entry,ensure_ascii=False)+'\n' for entry in entries),encoding='utf8')
    (agent/'native-ui.json').write_text(json.dumps({'version':1,'theme':'light','locale':'zh-CN'}),encoding='utf8')
    config=json.loads((agent/'models.json').read_text(encoding='utf8'));config['providers']['memory-fixture']['models'][0]['input']=['text','image'];(agent/'models.json').write_text(json.dumps(config),encoding='utf8')
    env=dict(os.environ)
    for key in list(env):
      if key.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in key.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
    env.pop('NODE_PATH',None);env.pop('NODE_OPTIONS',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project),PI_NATIVE_SESSION=session)
    reference_agent=work/'reference-agent'
    if reference:shutil.copytree(agent,reference_agent)
    launch=binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
      env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
      for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    events=[{'t':5,'type':'tap','key':'composer'},{'t':5.2,'paste':'来源未发送草稿。'},
      {'t':7,'type':'move','key':'message-text-0'},{'t':8,'type':'mark','name':'user-hover'},
      {'t':9,'type':'tap','key':'message-copy-0-0'},{'t':11,'type':'mark','name':'user-copied'},
      {'t':12,'type':'move','key':'message-text-1-0'},{'t':13,'type':'tap','key':'message-copy-1-0'},{'t':15,'type':'mark','name':'assistant-copied'},
      {'t':16,'type':'move','key':'message-text-0'},{'t':17,'type':'tap','key':'message-fork-0'},{'t':22,'type':'mark','name':'turn-forked'},
      {'t':24,'type':'tap','key':session},{'t':28,'type':'mark','name':'source-restored'},
      {'t':30,'type':'move','key':'message-text-0'},{'t':32,'type':'tap','key':'message-edit-0'},{'t':37,'type':'mark','name':'message-edit-restored'},
      {'t':38,'type':'tap','key':'composer'},{'t':38.2,'type':'key','name':'a','cmd':True},{'t':38.4,'type':'key','name':'c','cmd':True},{'t':40,'type':'mark','name':'edit-text-copied'},
      {'t':42,'type':'tap','key':'send'},{'t':52,'type':'mark','name':'edited-sent'}]
    if skill:
      events=[{'t':6,'type':'mark','name':'skill-collapsed'},{'t':7,'type':'tap','key':'message-skill-0'},{'t':8,'type':'wheel','x':int(size.split('x')[0])*0.4,'y':160,'dy':1000},{'t':9,'type':'mark','name':'skill-expanded'},{'t':10,'type':'tap','key':'message-skill-0'},{'t':12,'type':'mark','name':'skill-recollapsed'},{'t':13,'type':'move','key':'message-skill-0'},{'t':14,'type':'tap','key':'message-copy-0-0'},{'t':16,'type':'mark','name':'user-copied'},{'t':18,'type':'tap','key':'message-edit-0'},{'t':23,'type':'mark','name':'message-edit-restored'},{'t':24,'type':'tap','key':'composer'},{'t':24.2,'type':'key','name':'a','cmd':True},{'t':24.4,'type':'key','name':'c','cmd':True},{'t':26,'type':'mark','name':'edit-text-copied'}]
    script=work/'actions.json';script.write_text(json.dumps({'events':events}),encoding='utf8');log=output/f'{size}-message-actions.log'
    try:
      with log.open('w',encoding='utf8') as handle:
        process=subprocess.Popen([str(launch),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
        try:
          markers=['skill-collapsed','skill-expanded','skill-recollapsed','user-copied','message-edit-restored','edit-text-copied'] if skill else ['user-hover','user-copied','assistant-copied','turn-forked','source-restored','message-edit-restored','edit-text-copied','edited-sent']
          for marker in markers:
            resources.wait_for(process,log,marker)
            if marker in ['user-copied','edit-text-copied']:assert plugins.clipboard_text()==first
            if marker=='assistant-copied':assert plugins.clipboard_text()==answer
            if marker!='edited-sent':assert not model.requests,'Message operation unexpectedly sent a prompt'
            if not skill and marker in ['turn-forked','source-restored','message-edit-restored','edit-text-copied','edited-sent']:
              branch=next(path for path in agent.glob('sessions/**/*.jsonl') if path!=history);records=[json.loads(line) for line in branch.read_text(encoding='utf8').splitlines()];messages=[entry['message'] for entry in records if entry.get('type')=='message'];assert [message['role'] for message in messages]==['user','assistant'],messages;assert later not in branch.read_text(encoding='utf8');assert any(block.get('type')=='image' for block in messages[0]['content'])
            if marker=='edited-sent':
              assert len(model.requests)==1,model.requests;wire=model.requests[0]['messages'];users=[message for message in wire if message['role']=='user'];assert len(users)==1,wire
              blocks=users[0]['content'];assert sum(block.get('type')=='image_url' for block in blocks)==1,blocks;assert any(first in block.get('text','') for block in blocks),blocks
              assert later not in json.dumps(wire,ensure_ascii=False);assert resources.helpers.ANSWER in history.read_text(encoding='utf8')
            resources.helpers.capture_native(process,output/f'{size}-{marker}.png');print(json.dumps({'size':size,'step':marker}),flush=True)
        except Exception:
          if process.poll() is None:resources.helpers.capture_native(process,output/f'{size}-failure.png')
          print('Retained fixture: '+str(work),flush=True);raise
        finally:resources.helpers.close_window(process)
      if reference:
        electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME='light'),work)
        try:
          width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);electron.command('message-hover',entry='entry-0');electron.command('capture',path=str(output/f'{size}-electron-user-hover.png'));electron.command('message-action',entry='entry-0',action='copy');assert plugins.clipboard_text()==first
          if skill:
            electron.command('message-skill',entry='entry-0');electron.command('capture',path=str(output/f'{size}-electron-skill-expanded.png'));electron.command('message-skill',entry='entry-0')
          electron.command('message-hover',entry='entry-1');electron.command('capture',path=str(output/f'{size}-electron-assistant-hover.png'));electron.command('message-action',entry='entry-1',action='copy');assert plugins.clipboard_text()==answer
          electron.command('message-hover',entry='entry-0');electron.command('message-action',entry='entry-0',action='edit');electron.command('capture',path=str(output/f'{size}-electron-edited.png'));print(json.dumps({'reference':'Electron','size':size,'message-actions':'passed'}),flush=True)
        finally:electron.close()
      print(json.dumps({'size':size,'skill':skill,'passed':(['skill-collapsed','skill-expanded','skill-recollapsed','skill-command-clipboard','skill-edit-command-restored','no-implicit-submit'] if skill else ['hover-actions','user-clipboard','assistant-clipboard','fork-complete-turn-only','no-implicit-submit','source-history-preserved','edit-text-image-restored','actual-model-receives-image','later-turn-excluded']),'workspace':str(work)},ensure_ascii=False),flush=True)
    finally:server.shutdown()

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda value:Path(value).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/message-actions');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');p.add_argument('--skill',action='store_true');args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.reference,args.skill)
