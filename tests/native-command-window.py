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
spec=importlib.util.spec_from_file_location('command_helpers',ROOT/'tests/native-plugin-window.py');helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers);resources=helpers.resources

def records(path):return [json.loads(line) for line in path.read_text(encoding='utf8').splitlines() if line.strip()]
def run(binary,output,size,reference):
    work=Path(tempfile.mkdtemp(prefix='pi-native-commands-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in [project,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
    model=resources.helpers.MockModel;model.requests=[];server=http.server.ThreadingHTTPServer(('127.0.0.1',0),model);threading.Thread(target=server.serve_forever,daemon=True).start()
    session=resources.helpers.fixture(agent,project,server.server_port,history=True);history=agent/'sessions/memory-fixture/history.jsonl';entries=records(history)
    answer=entries[-1]['message']['content'][0]['text'].strip().replace('\n','\r\n');name='命令测试 中文标题';instruction='请保留中文摘要标记 command-compact-witness'
    settings=json.loads((agent/'settings.json').read_text(encoding='utf8'));settings['compaction']={'enabled':False,'keepRecentTokens':1000,'reserveTokens':1024};settings['unknownCommandFixture']={'keep':True};(agent/'settings.json').write_text(json.dumps(settings),encoding='utf8')
    (agent/'native-ui.json').write_text(json.dumps({'version':1,'theme':'light','locale':'zh-CN'}),encoding='utf8')
    reference_agent=work/'reference-agent';shutil.copytree(agent,reference_agent)
    env=dict(os.environ)
    for key in list(env):
        if key.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in key.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
    env.pop('NODE_PATH',None);env.pop('NODE_OPTIONS',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project),PI_NATIVE_SESSION=session)
    launch=binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
        env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
        for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    def tap(t,key):return {'t':t,'type':'tap','key':key}
    def key(t,key,**kwargs):return {'t':t,'type':'key','name':key,**kwargs}
    def paste(t,value):return {'t':t,'paste':value}
    def mark(t,name):return {'t':t,'type':'mark','name':name}
    def command(t,text):return [tap(t,'composer'),key(t+.1,'a',cmd=True),paste(t+.3,text),key(t+.6,'Enter')]
    def copy(t):return [key(t,'a',cmd=True),key(t+.2,'c',cmd=True)]
    events=[*command(6,'/name'),*copy(9),mark(10,'name-error-retained'),*command(12,'/copy'),mark(17,'copy-ready'),tap(18,'composer'),paste(18.3,'后续草稿'),*copy(20),mark(21,'copy-input-cleared'),*command(23,'/name '+name),mark(29,'name-saved'),*command(31,'/reload'),mark(38,'reloaded'),*command(40,'/session'),mark(45,'stats-open'),tap(46,'session-copy-id'),mark(46.5,'stats-id-copied'),tap(46.8,'session-copy-file'),mark(47.4,'stats-file-copied'),tap(48,'session-stats-toggle'),mark(49,'stats-closed'),*command(51,'/clone'),mark(59,'cloned'),*command(61,'/copy'),mark(67,'clone-copy'),*command(69,'/compact '+instruction),mark(83,'compacted')]
    script=work/'actions.json';script.write_text(json.dumps({'events':events}),encoding='utf8');log=output/f'{size}-commands.log'
    try:
        with log.open('w',encoding='utf8') as handle:
            process=subprocess.Popen([str(launch),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
            try:
                for marker in [event['name'] for event in events if event.get('type')=='mark']:
                    resources.wait_for(process,log,marker)
                    if marker!='compacted':assert not model.requests,(marker,'Unexpected model request')
                    if marker=='name-error-retained':assert helpers.clipboard_text()=='/name'
                    if marker in ['copy-ready','clone-copy']:assert helpers.clipboard_text()==answer,(marker,helpers.clipboard_text()[:200])
                    if marker=='copy-input-cleared':assert helpers.clipboard_text()=='后续草稿'
                    if marker=='stats-id-copied':assert helpers.clipboard_text()==session
                    if marker=='stats-file-copied':assert helpers.clipboard_text()==str(history)
                    if marker=='name-saved':assert any(entry.get('type')=='session_info' and entry.get('name')==name for entry in records(history))
                    if marker=='cloned':
                        clones=[path for path in agent.glob('sessions/**/*.jsonl') if path!=history];assert len(clones)==1,clones
                        cloned=records(clones[0]);assert sum(entry.get('type')=='message' for entry in cloned)==160
                    if marker=='compacted':
                        assert len(model.requests)==1,len(model.requests);assert instruction in json.dumps(model.requests[0],ensure_ascii=False)
                        assert any(entry.get('type')=='compaction' for path in agent.glob('sessions/**/*.jsonl') for entry in records(path))
                        rows=resources.helpers.sample([process.pid],samples=1);details=(rows[0] if isinstance(rows,list) else rows)['detail'];assert not any('msedgewebview2' in str(item).lower() for item in details)
                    resources.helpers.capture_native(process,output/f'{size}-{marker}.png');print(json.dumps({'size':size,'step':marker}),flush=True)
            except Exception:
                if process.poll() is None:resources.helpers.capture_native(process,output/f'{size}-failure.png')
                print('Retained fixture: '+str(work),flush=True);raise
            finally:resources.helpers.close_window(process)
        assert json.loads((agent/'settings.json').read_text(encoding='utf8'))['unknownCommandFixture']=={'keep':True}
        if reference:
            electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME='light'),work)
            try:
                width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height)
                for command_text,expected,shot in [('/name','/name','name-error'),('/copy','','copy'),('/name '+name,'','name'),('/reload','','reload'),('/session','','stats')]:
                    electron.command('draft-set',text=command_text);electron.command('composer-key',key='Enter');electron.command('composer-settled',value=expected)
                    if shot=='copy':assert helpers.clipboard_text()==answer
                    electron.command('capture',path=str(output/f'{size}-electron-{shot}.png'))
                assert len(model.requests)==1
            finally:electron.close()
        print(json.dumps({'size':size,'passed':['builtin-error-retains-input','actual-clipboard-copy','copy-clears-unchanged-input','name-persisted','reload-no-model-request','stats-open-close','stats-id-file-copy','clone-preserves-branch','clone-copy','manual-compact-real-model','custom-instructions','unknown-settings-preserved','no-browser'],'workspace':str(work)},ensure_ascii=False),flush=True)
    finally:server.shutdown();server.server_close()
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda value:Path(value).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/commands');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.reference)
