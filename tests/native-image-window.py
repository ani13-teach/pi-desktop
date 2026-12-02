import argparse
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading
import http.server
import time

ROOT=Path(__file__).resolve().parents[1]
def load(name,file):
    spec=importlib.util.spec_from_file_location(name,ROOT/'tests'/file)
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module
resources=load('image_resources','native-resource-window.py')
uploads=load('image_uploads','native-upload-window.py')


def run(binary,output,size,reference=False):
    from PIL import Image, ImageDraw
    work=Path(tempfile.mkdtemp(prefix='pi-native-images-'))
    project,agent,home=work/'中文项目',work/'agent',work/'home'
    for p in [project,home/'roaming',home/'local',home/'Desktop',home/'Documents',home/'Downloads']:p.mkdir(parents=True,exist_ok=True)
    model=resources.helpers.MockModel
    model.requests=[]
    server=http.server.ThreadingHTTPServer(('127.0.0.1',0),model)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    resources.helpers.fixture(agent,project,server.server_port)
    models=json.loads((agent/'models.json').read_text())
    models['providers']['memory-fixture']['models'][0]['input']=['text','image']
    (agent/'models.json').write_text(json.dumps(models),encoding='utf8')
    image=Image.new('RGB',(320,160),'#2464cb');ImageDraw.Draw(image).rectangle((40,40,280,120),fill='#efb52c')
    first=work/'中文 第一张.png';second=work/'空格 第二张.png';image.save(first);image.rotate(90,expand=True).save(second)
    events=[
      {'t':4,'type':'tap','key':'attach-images'},{'t':5,'type':'mark','name':'picker'},
      {'t':10,'type':'mark','name':'picked'},{'t':11,'type':'tap','key':'remove-image-0'},
      {'t':13,'type':'mark','name':'removed'},{'t':14,'type':'tap','key':'composer'},
      {'t':15,'paste':{'png':str(first)}},{'t':18,'type':'mark','name':'pasted'},
      {'t':19,'drop_files':{'paths':[str(second)],'key':'chat-drop-target','hover':0.3}},
      {'t':22,'type':'mark','name':'dropped'},{'t':23,'type':'tap','key':'send'},
      {'t':33,'type':'mark','name':'sent'},{'t':34,'type':'tap','key':'message-image-0'},
      {'t':37,'type':'mark','name':'viewed'},{'t':38,'type':'key','name':'Escape'},
      {'t':41,'type':'tap','key':'new-session'},{'t':44,'type':'mark','name':'cleared'},
    ]
    script=work/'actions.json';script.write_text(json.dumps({'events':events}),encoding='utf8')
    env=dict(os.environ)
    for key in list(env):
      if key.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in key.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
    env.pop('NODE_PATH',None);env.pop('NODE_OPTIONS',None)
    env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project),PI_NATIVE_THEME='light')
    launch=binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
      env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0])
      launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
      for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    log=output/f'{size}-images.log'
    try:
      with log.open('w',encoding='utf8') as handle:
        process=subprocess.Popen([str(launch),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
        try:
          for marker in ['picker','picked','removed','pasted','dropped','sent','viewed','cleared']:
            resources.wait_for(process,log,marker)
            if marker=='picker':uploads.pick_files(process,[first,second]);continue
            if marker=='sent':
              assert model.requests,log.read_text(encoding='utf8')
              image_blocks=[b for message in model.requests[-1]['messages'] for b in message.get('content',[]) if isinstance(b,dict) and b.get('type')=='image_url']
              assert len(image_blocks)==3,{"images":len(image_blocks),"roles":[m.get("role") for m in model.requests[-1]["messages"]]}
              assert all(b['image_url']['url'].startswith('data:image/png;base64,') for b in image_blocks),image_blocks
              sessions=list(agent.glob('sessions/**/*.jsonl'));assert sessions
              session=sessions[0]
              entries=[json.loads(line) for line in session.read_text(encoding='utf8').splitlines()]
              users=[e['message'] for e in entries if e.get('type')=='message' and e['message'].get('role')=='user']
              assert len([b for b in users[-1]['content'] if b.get('type')=='image'])==3
              assert resources.helpers.ANSWER in session.read_text(encoding='utf8')
              sid=entries[0]['id']
            resources.helpers.capture_native(process,output/f'{size}-{marker}.png')
            print(json.dumps({'size':size,'step':marker}),flush=True)
        except Exception:
          if process.poll() is None:resources.helpers.capture_native(process,output/f'{size}-failure.png')
          print('Retained fixture: '+str(work),flush=True);raise
        finally:resources.helpers.close_window(process)
      env['PI_NATIVE_SESSION']=sid
      script.write_text(json.dumps({'events':[{'t':8,'type':'mark','name':'history-restored'}]}),encoding='utf8')
      with (output/f'{size}-history.log').open('w',encoding='utf8') as handle:
        process=subprocess.Popen([str(launch),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
        try:
          resources.wait_for(process,output/f'{size}-history.log','history-restored')
          resources.helpers.capture_native(process,output/f'{size}-history.png')
        finally:resources.helpers.close_window(process)
      if reference:
        env.pop('PI_NATIVE_SESSION',None)
        electron=resources.helpers.Electron(env,work)
        try:
          width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height)
          electron.command('images-add',paths=[str(second),str(first),str(second)])
          time.sleep(1);electron.command('capture',path=str(output/f'{size}-electron-draft.png'))
          before=len(model.requests);electron.command('prompt',message='')
          deadline=time.monotonic()+20
          while len(model.requests)==before and time.monotonic()<deadline:time.sleep(0.2)
          assert len(model.requests)>before
          blocks=[b for message in model.requests[-1]['messages'] for b in message.get('content',[]) if isinstance(b,dict) and b.get('type')=='image_url'];assert len(blocks)==3
          time.sleep(4);electron.command('capture',path=str(output/f'{size}-electron-sent.png'))
        finally:electron.close()
      print(json.dumps({'size':size,'passed':['native-picker','remove','paste','drop','preview','image-only-prompt','model-image-payload','persisted-images','history-restored'],'workspace':str(work)},ensure_ascii=False),flush=True)
    finally:server.shutdown();server.server_close()

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--native-exe',type=lambda s:Path(s).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');parser.add_argument('--size',default='1100x650');parser.add_argument('--reference',action='store_true');parser.add_argument('--output',type=lambda s:Path(s).resolve(),default=ROOT/'artifacts/native-validation/images');args=parser.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.reference)
