import argparse,http.server,importlib.util,json,os,shutil,subprocess,tempfile,threading,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('chat_link_helpers',ROOT/'tests/native-written-file-window.py');written=importlib.util.module_from_spec(spec);spec.loader.exec_module(written);helpers=written.helpers;resources=written.resources
LABEL='打开本地报告';NAME=written.NAME;DRAFT='chat link draft 中文'
def run(binary,output,size,reference,source='assistant'):
    work=Path(tempfile.mkdtemp(prefix='pi-native-chat-links-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in[project,home/'roaming',home/'local',home/'Desktop',home/'Documents',home/'Downloads']:path.mkdir(parents=True,exist_ok=True)
    model=resources.helpers.MockModel;model.requests=[];server=http.server.ThreadingHTTPServer(('127.0.0.1',0),model);threading.Thread(target=server.serve_forever,daemon=True).start();sid=written.configure(agent,project,server.server_port,'light');history=agent/'sessions/memory-fixture/history.jsonl';entries=[json.loads(line)for line in history.read_text(encoding='utf8').splitlines()];entries[-1]['message']['content']=[{'type':'text','text':'CHAT_LINK_FINAL 中文\n\n[打开本地报告](./报告%20%231.ts) · [字面百分号](./actual%2520file.md) · [目录链接](./sub/) · [越界路径](../outside.md)\n\n[外部网站](https://example.com/)'}];
    if source in ['user','skill']:entries[-1]['message']['role']='user'
    if source=='skill':entries[-1]['message']['content'][0]['text']='<skill name="sample" location="C:/skills/sample">\nReferences are relative to C:/skills/sample.\n\n'+entries[-1]['message']['content'][0]['text']+'\n</skill>\n\nquestion'
    if source=='custom':
        content=entries[-1].pop('message')['content'];entries[-1].update(type='custom_message',customType='chat-links-fixture',content=content,display=True)
    history.write_text(''.join(json.dumps(row)+'\n'for row in entries),encoding='utf8');(project/'actual%20file.md').write_text('# LITERAL_PERCENT',encoding='utf8');reference_agent=work/'reference-agent';shutil.copytree(agent,reference_agent)
    env=dict(os.environ)
    for key in list(env):
        if key.upper().startswith(('PI_','XDG_','WEBVIEW2_'))or any(word in key.upper()for word in['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
    env.pop('NODE_OPTIONS',None);env.pop('NODE_PATH',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project),PI_NATIVE_SESSION=sid,PI_NATIVE_LINK_TRACE='1')
    launch=binary
    if binary in[ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
        env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
        for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    try:
        with(output/f'{size}-chat-links.log').open('w',encoding='utf8')as log:
            process=subprocess.Popen([str(launch),'--size',size],cwd=project,env=env,stdout=log,stderr=subprocess.STDOUT);ui=helpers.NativeUi(process)
            def shot(step):time.sleep(.25);resources.helpers.capture_native(process,output/f'{size}-{step}.png');print(json.dumps({'step':step}),flush=True)
            def link(label,double=False):
                resources.helpers.position_native_window(process);written.pointer(ui.command(role='Hyperlink',name=label)['rect'],double=double)
            try:
                if source=='skill':ui.command('invoke',role='Button',name='/skill:sample')
                ui.command(role='Hyperlink',name=LABEL);ui.command('value',role='Edit',name='消息',value=DRAFT);shot('links-loaded');link(LABEL);time.sleep(.15);assert not ui.command('snapshot',role='Edit',pattern='位置')['items'];ui.command(role='Edit',name='位置');ui.command(role='ListItem',name=NAME);shot('single-click-preview');ui.command('invoke',role='Button',name='隐藏面板');link(LABEL,double=True);written.until(lambda:any(str(project/NAME).lower()in[str(p).lower()for p in w['selected']]for w in written.explorer(work)));assert not ui.command('snapshot',role='Edit',pattern='位置')['items'];written.explorer(work,close=True);shot('double-click-system')
                resources.helpers.position_native_window(process);ui.command('focus',role='Hyperlink',name='字面百分号');written.keyboard.keys(0x0D);ui.command(role='Edit',name='位置');ui.command(role='ListItem',name='actual%20file.md');shot('keyboard-percent');ui.command('invoke',role='Button',name='隐藏面板');link('目录链接');ui.command(role='ListItem',name='README.md');shot('directory-link');ui.command('invoke',role='Button',name='隐藏面板');ui.command('query',role='Edit',name='消息',expectedValue=DRAFT);assert not model.requests
            except Exception:
                if process.poll()is None:shot('failure')
                print('Retained fixture: '+str(work),flush=True);raise
            finally:ui.close();resources.helpers.close_window(process);written.explorer(work,close=True)
        if reference:
            electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME='light'),work)
            try:
                width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);electron.command('draft-set',text=DRAFT);
                if source=='skill':electron.command('message-skill',entry='written-10')
                electron.command('chat-local-link',action='preview',label=LABEL,selected=NAME);electron.command('capture',path=str(output/f'{size}-electron-single-preview.png'));electron.command('chat-local-link',action='system',label=LABEL);written.until(lambda:any(str(project/NAME).lower()in[str(p).lower()for p in w['selected']]for w in written.explorer(work)));written.explorer(work,close=True);electron.command('chat-local-link',action='preview',label='字面百分号',selected='actual%20file.md');electron.command('capture',path=str(output/f'{size}-electron-percent.png'));electron.command('chat-local-link',action='preview',label='目录链接',selected='');state=electron.command('chat-local-link',action='query');assert state['draft']==DRAFT;assert not model.requests
            finally:electron.close();written.explorer(work,close=True)
        print(json.dumps({'size':size,'source':source,'reference':reference,'requests':len(model.requests),'fixture':str(work)},ensure_ascii=False),flush=True)
    finally:server.shutdown();server.server_close()
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda v:Path(v).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');p.add_argument('--output',type=lambda v:Path(v).resolve(),default=ROOT/'artifacts/native-validation/chat-links');p.add_argument('--source',choices=['assistant','user','skill','custom'],default='assistant');a=p.parse_args();a.output.mkdir(parents=True,exist_ok=True);run(a.native_exe,a.output,a.size,a.reference,a.source)
