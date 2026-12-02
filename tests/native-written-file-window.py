import argparse,ctypes,http.server,importlib.util,json,os,shutil,subprocess,tempfile,threading,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('written_helpers',ROOT/'tests/native-keyboard-window.py');keyboard=importlib.util.module_from_spec(spec);spec.loader.exec_module(keyboard);helpers=keyboard.helpers;resources=keyboard.resources
TITLE='Written files fixture';NAME='报告 #1.ts';DRAFT='written-file draft 中文'
def until(check,seconds=25):
    end=time.time()+seconds
    while time.time()<end:
        value=check()
        if value:return value
        time.sleep(.15)
    raise RuntimeError('Written-file condition timed out')
def explorer(root,close=False):
    script=r'''[Console]::OutputEncoding=[Text.UTF8Encoding]::new();$shell=New-Object -ComObject Shell.Application;$out=@();foreach($w in @($shell.Windows())){try{$p=[string]$w.Document.Folder.Self.Path;if($p.StartsWith($env:PI_WRITTEN_ROOT,[StringComparison]::OrdinalIgnoreCase)){$selected=@($w.Document.SelectedItems()|ForEach-Object{$_.Path});$out+=@{hwnd=[long]$w.HWND;path=$p;selected=$selected};if($env:PI_WRITTEN_CLOSE -eq '1'){$w.Quit()}}}catch{}};ConvertTo-Json -Compress -Depth 5 -InputObject $out'''
    return json.loads(subprocess.check_output(['powershell.exe','-NoProfile','-Command',script],env=dict(os.environ,PI_WRITTEN_ROOT=str(root),PI_WRITTEN_CLOSE='1'if close else'0'),encoding='utf8').strip()or'[]')
def dismiss_alert(process):
    u=ctypes.windll.user32;found=[];callback_type=ctypes.WINFUNCTYPE(ctypes.c_bool,ctypes.c_void_p,ctypes.c_void_p)
    def visit(hwnd,_):
        pid=ctypes.c_ulong();u.GetWindowThreadProcessId(hwnd,ctypes.byref(pid));name=ctypes.create_unicode_buffer(256);u.GetClassNameW(hwnd,name,256)
        if pid.value!=process.pid or name.value!="#32770" or not u.IsWindowVisible(hwnd):return True
        texts=[]
        def child(child,_):
            text=ctypes.create_unicode_buffer(4096);u.GetWindowTextW(child,text,4096);texts.append(text.value);return True
        u.EnumChildWindows(hwnd,callback_type(child),0);body=" ".join(texts)
        if "无法在文件资源管理器中定位路径"in body:
            title=ctypes.create_unicode_buffer(256);u.GetWindowTextW(hwnd,title,256)
            button=u.GetDlgItem(hwnd,1);u.PostMessageW(button,0xF5,0,0);found.append((body,title.value))
        return True
    u.EnumWindows(callback_type(visit),0)
    if found:
        body,title=found[0];assert title=="pi-desktop",title;return body
    return None
def pointer(rect,double=False):
    x,y,w,h=rect;u=ctypes.windll.user32;u.SetThreadDpiAwarenessContext(ctypes.c_void_p(-4));u.SetCursorPos(round(x+w/2),round(y+h/2));time.sleep(.1)
    for _ in range(2 if double else 1):u.mouse_event(2,0,0,0,0);u.mouse_event(4,0,0,0,0);time.sleep(.1)
def configure(agent,project,port,theme):
    sid=resources.helpers.fixture(agent,project,port,history=True);history=agent/'sessions/memory-fixture/history.jsonl';rows=[json.loads(line)for line in history.read_text(encoding='utf8').splitlines()][:2];parent=rows[-1]['id'];n=0
    def add(message):
        nonlocal parent,n
        n+=1;entry=f'written-{n}';rows.append({'type':'message','id':entry,'parentId':parent,'timestamp':'2026-01-01T00:00:00.000Z','message':message});parent=entry
    add({'role':'user','content':[{'type':'text','text':TITLE}],'timestamp':1000})
    calls=[('write-1','write',{'path':NAME,'content':'export const WRITTEN_CONTENT = "中文";'}),('edit-1','edit',{'path':'sub/../'+NAME,'oldText':'old','newText':'new'}),('write-2','write',{'path':'sub/README.md','content':'# Written markdown'}),('write-3','functions.write',{'file_path':'extensionless','content':'EXTENSIONLESS_CONTENT'}),('failed','write',{'path':'failed.txt','content':'FAILED'}),('read','read',{'path':'read-only.txt'}),('bash','bash',{'command':'echo not written'})]
    usage={'input':10,'output':10,'cacheRead':0,'cacheWrite':0,'totalTokens':20,'cost':{'input':0,'output':0,'cacheRead':0,'cacheWrite':0,'total':0}}
    add({'role':'assistant','content':[{'type':'toolCall','id':id,'name':name,'arguments':args}for id,name,args in calls],'api':'openai-completions','provider':'memory-fixture','model':'fixture-model','timestamp':2000,'stopReason':'toolUse','usage':usage})
    for id,name,args in calls:add({'role':'toolResult','toolCallId':id,'toolName':name,'content':[{'type':'text','text':'failed'if id=='failed'else'success'}],'isError':id=='failed','timestamp':3000})
    add({'role':'assistant','content':[{'type':'text','text':'WRITTEN_FINAL 中文。Also mentioned NOT_WRITTEN.txt without writing it.'}],'api':'openai-completions','provider':'memory-fixture','model':'fixture-model','timestamp':4000,'stopReason':'stop','usage':usage})
    history.write_text(''.join(json.dumps(row)+'\n'for row in rows),encoding='utf8');(agent/'native-ui.json').write_text(json.dumps({'version':1,'theme':theme,'locale':'zh-CN','soundEnabled':False}),encoding='utf8');(project/'sub').mkdir();(project/NAME).write_text('export const WRITTEN_CONTENT = "中文";',encoding='utf8');(project/'sub/README.md').write_text('# Written markdown\n',encoding='utf8');(project/'extensionless').write_text('EXTENSIONLESS_CONTENT',encoding='utf8');(project/'read-only.txt').write_text('READ_ONLY_CONTENT',encoding='utf8');return sid

def run(binary,output,size,reference,theme):
    work=Path(tempfile.mkdtemp(prefix='pi-native-written-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in[project,home/'roaming',home/'local',home/'Desktop',home/'Documents',home/'Downloads']:path.mkdir(parents=True,exist_ok=True)
    model=resources.helpers.MockModel;model.requests=[];server=http.server.ThreadingHTTPServer(('127.0.0.1',0),model);threading.Thread(target=server.serve_forever,daemon=True).start();sid=configure(agent,project,server.server_port,theme);reference_agent=work/'reference-agent';shutil.copytree(agent,reference_agent)
    env=dict(os.environ)
    for key in list(env):
        if key.upper().startswith(('PI_','XDG_','WEBVIEW2_'))or any(word in key.upper()for word in['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
    env.pop('NODE_OPTIONS',None);env.pop('NODE_PATH',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project),PI_NATIVE_SESSION=sid)
    launch=binary
    if binary in[ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
        env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
        for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    try:
        with(output/f'{size}-written.log').open('w',encoding='utf8')as log:
            process=subprocess.Popen([str(launch),'--size',size],cwd=project,env=env,stdout=log,stderr=subprocess.STDOUT);ui=helpers.NativeUi(process)
            def shot(step):time.sleep(.25);resources.helpers.capture_native(process,output/f'{size}-{step}.png');print(json.dumps({'step':step}),flush=True)
            try:
                ui.command(role='Button',name='打开 '+NAME);ui.command(role='Button',name='打开 README.md');ui.command(role='Button',name='打开 extensionless');assert not ui.command('snapshot',pattern='打开 failed.txt|打开 read-only.txt|打开 NOT_WRITTEN.txt')['items'];ui.command('value',role='Edit',name='消息',value=DRAFT);shot('written-files')
                ui.command('invoke',role='Button',name='打开 '+NAME);ui.command(role='Edit',name='位置');ui.command(role='ListItem',name=NAME);shot('linked-selected');ui.command('query',role='Edit',name='消息',expectedValue=DRAFT);ui.command('focus',role='Button',name='查看文件内容');keyboard.keys(0x0D);ui.command(contains='WRITTEN_CONTENT');shot('source-open');ui.command('invoke',role='TabItem',name=str(project/NAME).replace(chr(92),'/'));ui.command(role='Edit',name='位置');ui.command('invoke',role='ListItem',name='sub');ui.command(role='ListItem',name='README.md');shot('subdirectory');ui.command('invoke',role='Button',name='返回上级目录');ui.command(role='ListItem',name=NAME)
                missing=str(project/'missing');ui.command('value',role='Edit',name='位置',value=missing);ui.command('focus',role='Edit',name='位置');keyboard.keys(0x0D);ui.command(role='Text',contains='未找到');shot('directory-error');ui.command('query',role='Edit',name='位置',expectedValue=missing);ui.command('value',role='Edit',name='位置',value=str(project/'extensionless'));ui.command('focus',role='Edit',name='位置');keyboard.keys(0x0D);ui.command(role='ListItem',name='extensionless');ui.command('invoke',role='Button',name='查看文件内容');ui.command(contains='EXTENSIONLESS_CONTENT');shot('second-source')
                ui.command('invoke',role='Button',name='隐藏面板');resources.helpers.position_native_window(process);rect=ui.command(role='Button',name='打开 '+NAME)['rect'];pointer(rect,double=True);until(lambda:any(str(project/NAME).lower()in[str(p).lower()for p in w['selected']]for w in explorer(work)));assert not ui.command('snapshot',role='Edit',pattern='位置')['items'];shot('system-reveal');explorer(work,close=True);resources.helpers.position_native_window(process);ui.command('query',role='Edit',name='消息',expectedValue=DRAFT);renamed=project/'renamed.ts';(project/NAME).rename(renamed)
                try:
                    pointer(ui.command(role='Button',name='打开 '+NAME)['rect'],double=True);body=until(lambda:dismiss_alert(process));assert '找不到请求的文件或资源。'in body,body;assert not ui.command('snapshot',role='Edit',pattern='位置')['items'];shot('system-error')
                finally:renamed.rename(project/NAME)
                assert not model.requests
            except Exception:
                if process.poll()is None:shot('failure')
                print('Retained fixture: '+str(work),flush=True);raise
            finally:ui.close();resources.helpers.close_window(process);explorer(work,close=True)
        if reference:
            electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME=theme),work)
            try:
                width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);electron.command('draft-set',text=DRAFT);state=electron.command('written-file',action='query');assert state['files']==['打开 '+NAME,'打开 README.md','打开 extensionless'],state;electron.command('capture',path=str(output/f'{size}-electron-written-files.png'));electron.command('written-file',action='open',name=NAME);electron.command('capture',path=str(output/f'{size}-electron-linked-selected.png'));electron.command('written-file',action='contents',contains='WRITTEN_CONTENT');electron.command('capture',path=str(output/f'{size}-electron-source-open.png'));electron.command('written-file',action='open',name=NAME);electron.command('written-file',action='entry',name='sub',endsWith='/sub');electron.command('capture',path=str(output/f'{size}-electron-subdirectory.png'));electron.command('written-file',action='parent',endsWith='/中文项目');state=electron.command('written-file',action='address',path=str(project/'missing'),error='未找到');assert state['directory']['address']==str(project/'missing');electron.command('capture',path=str(output/f'{size}-electron-directory-error.png'));electron.command('written-file',action='address',path=str(project/'extensionless'),selected='extensionless');electron.command('written-file',action='contents',contains='EXTENSIONLESS_CONTENT');electron.command('written-file',action='system',name=NAME);until(lambda:any(str(project/NAME).lower()in[str(p).lower()for p in w['selected']]for w in explorer(work)));state=electron.command('written-file',action='query');assert state['draft']==DRAFT;explorer(work,close=True);renamed=project/'renamed.ts';(project/NAME).rename(renamed)
                try:
                    state=electron.command('written-file',action='system-error',name=NAME);assert '找不到请求的文件或资源。'in state['alert'],state
                finally:renamed.rename(project/NAME)
                assert not model.requests
            finally:electron.close();explorer(work,close=True)
        print(json.dumps({'size':size,'reference':reference,'requests':len(model.requests),'fixture':str(work)},ensure_ascii=False),flush=True)
    finally:server.shutdown();server.server_close()
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda v:Path(v).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');p.add_argument('--theme',default='light');p.add_argument('--output',type=lambda v:Path(v).resolve(),default=ROOT/'artifacts/native-validation/written-files');a=p.parse_args();a.output.mkdir(parents=True,exist_ok=True);run(a.native_exe,a.output,a.size,a.reference,a.theme)
