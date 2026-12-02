import argparse,ctypes,http.server,importlib.util,json,os,shutil,subprocess,tempfile,threading,time,uuid
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('search_window',ROOT/'tests/native-session-search-window.py');search=importlib.util.module_from_spec(spec);spec.loader.exec_module(search);helpers=search.helpers;resources=search.resources

def run(binary,output,size,reference):
    work=Path(tempfile.mkdtemp(prefix='pi-native-sidebar-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in[project,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
    model=resources.helpers.MockModel;model.requests=[];server=http.server.ThreadingHTTPServer(('127.0.0.1',0),model);threading.Thread(target=server.serve_forever,daemon=True).start();sid=resources.helpers.fixture(agent,project,server.server_port,history=True);main=agent/'sessions/memory-fixture/history.jsonl';rows=[json.loads(line)for line in main.read_text(encoding='utf8').splitlines()];rows=rows[:6];rows[2]['message']['content']=[{'type':'text','text':'主会话 中文正文。'}];rows.append({'type':'session_info','id':'name-main','parentId':rows[-1]['id'],'timestamp':'2026-01-01T00:00:00.000Z','name':'主会话'});main.write_text(''.join(json.dumps(row)+'\n'for row in rows),encoding='utf8')
    files={'主会话':main}
    for title in['待确认删除','Shift直接删除']:
        data=json.loads(json.dumps(rows));data[0]['id']=str(uuid.uuid4());data[-1]['name']=title;path=main.parent/(title+'.jsonl');path.write_text(''.join(json.dumps(row)+'\n'for row in data),encoding='utf8');files[title]=path
    (agent/'native-ui.json').write_text(json.dumps({'version':1,'theme':'light','locale':'zh-CN','soundEnabled':False}),encoding='utf8');reference_agent=work/'reference-agent';shutil.copytree(agent,reference_agent)
    env=dict(os.environ)
    for key in list(env):
        if key.upper().startswith(('PI_','XDG_','WEBVIEW2_'))or any(word in key.upper()for word in['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
    env.pop('NODE_OPTIONS',None);env.pop('NODE_PATH',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project),PI_NATIVE_SESSION=sid)
    launch=binary
    if binary in[ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
        env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
        for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    user=ctypes.windll.user32;user.SetThreadDpiAwarenessContext(ctypes.c_void_p(-4))
    def key(code):user.keybd_event(code,0,0,0);user.keybd_event(code,0,2,0)
    def last_name(path):
        return next((row['name']for row in reversed([json.loads(line)for line in path.read_text(encoding='utf8').splitlines()])if row['type']=='session_info'),None)
    def wait_name(path,name):
        end=time.monotonic()+15
        while time.monotonic()<end:
            if last_name(path)==name:return
            time.sleep(.1)
        raise AssertionError({'path':str(path),'name':last_name(path),'expected':name})
    with(output/f'{size}-sidebar.log').open('w',encoding='utf8')as log:
        process=subprocess.Popen([str(launch),'--size',size],cwd=project,env=env,stdout=log,stderr=subprocess.STDOUT);ui=helpers.NativeUi(process)
        def shot(step):time.sleep(.3);resources.helpers.capture_native(process,output/f'{size}-{step}.png');print(json.dumps({'step':step}),flush=True)
        def hover(title):
            resources.helpers.position_native_window(process);rect=ui.command(role='Button',name=title)['rect'];user.SetCursorPos(int(rect[0]+rect[2]/2),int(rect[1]+rect[3]/2));ui.command(role='Button',name='重命名')
        def check_row_colors():
            from PIL import Image
            with Image.open(output/f"{size}-renamed.png")as hovered,Image.open(output/f"{size}-delete-confirm.png")as confirmed:
                scale=hovered.width/int(size.split("x")[0]);point=lambda x,y:(int(x*scale),int(y*scale));a=hovered.convert("RGB").getpixel(point(120,174));b=confirmed.convert("RGB").getpixel(point(120,174));assert max(abs(x-y)for x,y in zip(a,b))<=2,{"selectedHover":a,"selected":b};danger=confirmed.convert("RGB").getpixel(point(150,284));baseline=hovered.convert("RGB").getpixel(point(150,284));assert abs(danger[0]-baseline[0])<4 and baseline[1]-danger[1]>5 and baseline[2]-danger[2]>5,{"confirmBackground":danger,"baseline":baseline}
        def rename(title,value,finish):
            hover(title);ui.command('invoke',role='Button',name='重命名');ui.command('query',role='Edit',name='重命名',expectedValue=title);ui.command('value',role='Edit',name='重命名',value=value);ui.command('focus',role='Edit',name='重命名');shot('rename-'+finish)
            if finish=='blur':ui.command('focus',role='Edit',name='消息')
            else:key(0x1B if finish=='cancel'else 0x0D)
        try:
            ui.command(role='Button',name='主会话');ui.command('value',role='Edit',name='消息',value='rename delete draft 中文');shot('loaded');original=main.read_bytes();rename('主会话','取消的新名字','cancel');ui.command(role='Button',name='主会话');assert main.read_bytes()==original;rename('主会话','重命名 中文完成','enter');wait_name(main,'重命名 中文完成');ui.command(role='Button',name='重命名 中文完成');ui.command('query',role='Edit',name='消息',expectedValue='rename delete draft 中文');rename('重命名 中文完成','失焦保存 中文','blur');wait_name(main,'失焦保存 中文');ui.command(role='Button',name='失焦保存 中文');shot('renamed');hover('待确认删除');ui.command('invoke',role='Button',contains='删除（按住');ui.command(role='Button',name='取消');shot('delete-confirm');check_row_colors();ui.command('invoke',role='Button',name='取消');assert files['待确认删除'].exists();hover('待确认删除');ui.command('invoke',role='Button',contains='删除（按住');ui.command('invoke',role='Button',name='删除');end=time.monotonic()+15
            while files['待确认删除'].exists()and time.monotonic()<end:time.sleep(.1)
            assert not files['待确认删除'].exists();ui.command('query',role='Edit',name='消息',expectedValue='rename delete draft 中文');shot('other-deleted');hover('Shift直接删除');user.keybd_event(0x10,0,0,0)
            try:
                rect=ui.command(role='Button',contains='删除（按住')['rect'];user.SetCursorPos(int(rect[0]+rect[2]/2),int(rect[1]+rect[3]/2));time.sleep(.1);user.mouse_event(0x0002,0,0,0,0);time.sleep(.08);user.mouse_event(0x0004,0,0,0,0)
                end=time.monotonic()+15
                while files['Shift直接删除'].exists()and time.monotonic()<end:time.sleep(.1)
            finally:user.keybd_event(0x10,0,2,0)
            assert not files['Shift直接删除'].exists();hover('失焦保存 中文');ui.command('invoke',role='Button',contains='删除（按住');ui.command('invoke',role='Button',name='删除');end=time.monotonic()+15
            while main.exists()and time.monotonic()<end:time.sleep(.1)
            assert not main.exists();ui.command('query',role='Edit',name='消息',expectedValue='');shot('active-deleted');assert not model.requests
        except Exception:shot('failure');print('Retained fixture: '+str(work),flush=True);raise
        finally:ui.close();resources.helpers.close_window(process)
    if reference:
        electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME='light'),work)
        def side(action,**kwargs):return electron.command('session-sidebar',action=action,**kwargs)
        def capture(step):electron.command('capture',path=str(output/f'{size}-electron-{step}.png'))
        try:
            width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);electron.command('draft-set',text='rename delete draft 中文');capture('loaded');side('rename',title='主会话',value='取消的新名字',finish='cancel');side('rename',title='主会话',value='重命名 中文完成',finish='enter');side('query',contains='重命名 中文完成');side('rename',title='重命名 中文完成',value='失焦保存 中文',finish='blur');side('query',contains='失焦保存 中文');capture('renamed');side('delete',title='待确认删除');capture('delete-confirm');side('cancel');side('delete',title='待确认删除');side('confirm');side('query',absent='待确认删除');capture('other-deleted');side('delete',title='Shift直接删除',shift=True);side('query',absent='Shift直接删除');side('delete',title='失焦保存 中文');side('confirm');side('query',absent='失焦保存 中文',draft='');capture('active-deleted');assert not model.requests;print(json.dumps({'size':size,'reference':'passed','requests':len(model.requests)}),flush=True)
        finally:electron.close()
    server.shutdown();server.server_close();print(json.dumps({'size':size,'passed':['row-display','rename-input','escape-cancel','enter-and-blur-save','selected-draft-retained','delete-cancel-confirm','shift-delete','active-delete-new-draft','zero-model'],'fixture':str(work)},ensure_ascii=False),flush=True)
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda v:Path(v).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');p.add_argument('--output',type=lambda v:Path(v).resolve(),default=ROOT/'artifacts/native-validation/sidebar');a=p.parse_args();a.output.mkdir(parents=True,exist_ok=True);run(a.native_exe,a.output,a.size,a.reference)
