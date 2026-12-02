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
spec=importlib.util.spec_from_file_location('composer_helpers',ROOT/'tests/native-plugin-window.py');helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers);resources=helpers.resources

def run(binary,output,size,reference):
    work=Path(tempfile.mkdtemp(prefix='pi-native-composer-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in [project,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
    for name in ['src/Hello.ts','资料/中文 说明.txt','资料/中文2.ts']:
        path=project/name;path.parent.mkdir(parents=True,exist_ok=True);path.write_text('中文 file fixture\n',encoding='utf8')
    model=resources.helpers.MockModel;model.requests=[];server=http.server.ThreadingHTTPServer(('127.0.0.1',0),model);threading.Thread(target=server.serve_forever,daemon=True).start()
    session=resources.helpers.fixture(agent,project,server.server_port,history=True);history=agent/'sessions/memory-fixture/history.jsonl';entries=[json.loads(line) for line in history.read_text(encoding='utf8').splitlines()][:6]
    older='较早输入：中文和🙂。';latest='最近输入：保留两行。\n第二行内容。'
    entries[2]['message']['content']=[{'type':'text','text':older}];entries[4]['message']['content']=[{'type':'text','text':latest}]
    for index in [3,5]:entries[index]['message']['content']=[{'type':'text','text':'已完成。'}]
    source=''.join(json.dumps(entry,ensure_ascii=False)+'\n' for entry in entries);history.write_text(source,encoding='utf8')
    (agent/'native-ui.json').write_text(json.dumps({'version':1,'theme':'light','locale':'zh-CN'}),encoding='utf8')
    env=dict(os.environ)
    for name in list(env):
        if name.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in name.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(name,None)
    env.pop('NODE_PATH',None);env.pop('NODE_OPTIONS',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project),PI_NATIVE_SESSION=session)
    launch=binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
        env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
        for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    def tap(t,key):return {'t':t,'type':'tap','key':key}
    def key(t,name,**kwargs):return {'t':t,'type':'key','name':name,**kwargs}
    def paste(t,value):return {'t':t,'paste':value}
    def mark(t,name):return {'t':t,'type':'mark','name':name}
    def copy(t):return [key(t,'a',cmd=True),key(t+.2,'c',cmd=True)]
    suffix=' 后面的草稿'
    events=[tap(6,'composer'),paste(6.3,'前面🙂 @资'),mark(9,'files-open'),tap(11,'composer-item-0'),mark(14,'directory-drill'),tap(16,'composer-item-0'),*copy(18),mark(20,'file-inserted'),paste(22,'前面🙂 @资'+suffix),key(22.2,'End'),*[key(22.4+i*.1,'Left') for i in range(len(suffix))],mark(26,'cursor-menu'),tap(28,'composer-item-0'),tap(31,'composer-item-0'),*copy(34),mark(36,'suffix-retained'),key(38,'a',cmd=True),key(38.2,'Backspace'),key(40,'Up'),mark(43,'history-open'),key(45,'Up'),key(47,'Tab'),*copy(49),mark(51,'history-inserted'),paste(53,'@zzzz-no-match'),mark(56,'files-empty'),key(58,'Escape'),mark(60,'files-dismissed'),key(62,'a',cmd=True),key(62.2,'Backspace'),key(64,'Up'),key(67,'Escape'),mark(69,'history-dismissed')]
    script=work/'actions.json';script.write_text(json.dumps({'events':events}),encoding='utf8');log=output/f'{size}-composer.log'
    try:
        with log.open('w',encoding='utf8') as handle:
            process=subprocess.Popen([str(launch),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
            try:
                for marker in [event['name'] for event in events if event.get('type')=='mark']:
                    resources.wait_for(process,log,marker);assert not model.requests,'Menu action sent a model request';assert history.read_text(encoding='utf8')==source,'Menu action changed session history'
                    if marker in ['file-inserted','suffix-retained','history-inserted']:
                        expected=older if marker=='history-inserted' else '前面🙂 @"资料/中文 说明.txt" '+(suffix if marker=='suffix-retained' else '')
                        actual=helpers.clipboard_text();assert actual==expected,(marker,actual,expected)
                    if marker=='history-dismissed':
                        rows=resources.helpers.sample([process.pid],samples=1);details=(rows[0] if isinstance(rows,list) else rows)['detail'];assert not any('msedgewebview2' in str(item).lower() for item in details)
                    resources.helpers.capture_native(process,output/f'{size}-{marker}.png');print(json.dumps({'size':size,'step':marker}),flush=True)
            except Exception:
                if process.poll() is None:resources.helpers.capture_native(process,output/f'{size}-failure.png')
                print('Retained fixture: '+str(work),flush=True);raise
            finally:resources.helpers.close_window(process)
        if reference:
            electron=resources.helpers.Electron(dict(env,PI_COMPARE_THEME='light'),work)
            try:
                width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);electron.command('draft-set',text='前面🙂 @资');electron.command('composer-ready',text='资料/');electron.command('capture',path=str(output/f'{size}-electron-files.png'));electron.command('composer-file',path='资料/');electron.command('composer-ready',text='中文 说明.txt');electron.command('capture',path=str(output/f'{size}-electron-directory.png'));electron.command('composer-file',path='资料/中文 说明.txt');assert electron.command('composer-value')=='前面🙂 @"资料/中文 说明.txt" '
                electron.command('draft-set',text='');electron.command('composer-key',key='ArrowUp');electron.command('composer-ready',text=latest);electron.command('capture',path=str(output/f'{size}-electron-history.png'));electron.command('composer-key',key='ArrowUp');electron.command('composer-key',key='Tab');assert electron.command('composer-value')==older;assert not model.requests
            finally:electron.close()
        print(json.dumps({'size':size,'passed':['original-file-index','directory-drill','quoted-unicode-path','cursor-suffix-retained','history-order','history-tab','empty-file-results','escape-dismiss','no-implicit-send','history-preserved','no-browser'],'workspace':str(work)},ensure_ascii=False),flush=True)
    finally:server.shutdown();server.server_close()
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda value:Path(value).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/composer');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.reference)
