import argparse,ctypes,http.server,importlib.util,json,os,shutil,subprocess,tempfile,threading,time
from ctypes import wintypes as wt
from pathlib import Path
from PIL import ImageGrab
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('tray_helpers',ROOT/'tests/native-status-window.py');helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers);resources=helpers.resources
user=ctypes.WinDLL('user32',use_last_error=True);shell=ctypes.WinDLL('shell32',use_last_error=True)
user.GetWindowThreadProcessId.argtypes=[wt.HWND,ctypes.POINTER(wt.DWORD)];user.GetWindowTextW.argtypes=[wt.HWND,wt.LPWSTR,ctypes.c_int];user.GetClassNameW.argtypes=[wt.HWND,wt.LPWSTR,ctypes.c_int];user.IsWindow.argtypes=[wt.HWND];user.IsWindowVisible.argtypes=[wt.HWND];user.PostMessageW.argtypes=[wt.HWND,wt.UINT,wt.WPARAM,wt.LPARAM];user.SendMessageW.argtypes=[wt.HWND,wt.UINT,wt.WPARAM,wt.LPARAM];user.SetForegroundWindow.argtypes=[wt.HWND];user.SetThreadDpiAwarenessContext.argtypes=[wt.HANDLE];user.SetThreadDpiAwarenessContext.restype=wt.HANDLE
class IconId(ctypes.Structure):_fields_=[('cbSize',wt.DWORD),('hwnd',wt.HWND),('id',wt.UINT),('guid',ctypes.c_ubyte*16)]
shell.Shell_NotifyIconGetRect.argtypes=[ctypes.POINTER(IconId),ctypes.POINTER(wt.RECT)]
def windows(pid):
    result=[]
    @ctypes.WINFUNCTYPE(wt.BOOL,wt.HWND,wt.LPARAM)
    def each(hwnd,_):
        owner=wt.DWORD();user.GetWindowThreadProcessId(hwnd,ctypes.byref(owner))
        if owner.value==pid:
            name=ctypes.create_unicode_buffer(256);kind=ctypes.create_unicode_buffer(256);user.GetWindowTextW(hwnd,name,256);user.GetClassNameW(hwnd,kind,256);result.append((hwnd,name.value,kind.value,bool(user.IsWindowVisible(hwnd))))
        return True
    user.EnumWindows(each,0);return result

def until(check,timeout=20):
    end=time.monotonic()+timeout
    while time.monotonic()<end:
        result=check()
        if result:return result
        time.sleep(.15)
    raise TimeoutError(str(check))

def is_popup(row):
    rect=wt.RECT();user.GetClientRect.argtypes=[wt.HWND,ctypes.POINTER(wt.RECT)];user.GetClientRect(row[0],ctypes.byref(rect));return row[1] in ['Pi Desktop','pi-desktop'] and 0<rect.right<600

def toggle(tray,button='left',icon_id=1):
    user.SetThreadDpiAwarenessContext(wt.HANDLE(-4));icon=IconId(ctypes.sizeof(IconId),tray,icon_id);rect=wt.RECT();status=shell.Shell_NotifyIconGetRect(ctypes.byref(icon),ctypes.byref(rect));print(json.dumps({'trayRect':[rect.left,rect.top,rect.right,rect.bottom],'status':status}),flush=True)
    if status==0 and rect.right>rect.left and rect.bottom>rect.top and 0<=rect.left<user.GetSystemMetrics(0) and 0<=rect.top<user.GetSystemMetrics(1):
        owner=wt.DWORD();user.GetWindowThreadProcessId(tray,ctypes.byref(owner));down,up=(2,4) if button=='left' else (8,16)
        for attempt in range(3):
            shell.Shell_NotifyIconGetRect(ctypes.byref(icon),ctypes.byref(rect));user.SetCursorPos((rect.left+rect.right)//2,(rect.top+rect.bottom)//2);time.sleep(.1);user.mouse_event(down,0,0,0,0);user.mouse_event(up,0,0,0,0);time.sleep(.4)
            if any(is_popup(w) and w[3]for w in windows(owner.value)):return 'mouse-'+button
        raise RuntimeError('Tray pointer click did not open this process popup')
    user.PostMessageW(tray,0x8000+71,0,0x400 if button=='left' else 0x7b);return 'windows-notification-'+button

class SlowModel(http.server.BaseHTTPRequestHandler):
    requests=[];started=threading.Event();release=threading.Event()
    def log_message(self,*_):pass
    def do_POST(self):
        type(self).requests.append(json.loads(self.rfile.read(int(self.headers['Content-Length']))));self.send_response(200);self.send_header('Content-Type','text/event-stream');self.end_headers()
        def chunk(text,finish=None):self.wfile.write(('data: '+json.dumps({'id':'tray-fixture','object':'chat.completion.chunk','model':'fixture-model','choices':[{'index':0,'delta':{'content':text},'finish_reason':finish}]})+'\n\n').encode());self.wfile.flush()
        chunk('TRAY_BUSY_PARTIAL 中文');type(self).started.set();assert type(self).release.wait(150),'Busy tray model gate timed out';chunk(' TRAY_BUSY_COMPLETE 中文','stop');self.wfile.write(b'data: [DONE]\n\n');self.wfile.flush()

def icon_for(pid):
    handles=[row[0]for row in windows(pid)];user.FindWindowExW.argtypes=[wt.HWND,wt.HWND,wt.LPCWSTR,wt.LPCWSTR];user.FindWindowExW.restype=wt.HWND;previous=None
    for _ in range(300):
        previous=user.FindWindowExW(wt.HWND(-3),previous,None,None)
        if not previous:break
        owner=wt.DWORD();user.GetWindowThreadProcessId(previous,ctypes.byref(owner))
        if owner.value==pid:handles.append(previous)
    for hwnd in handles:
        for icon_id in range(1,65):
            identity=IconId(ctypes.sizeof(IconId),hwnd,icon_id);rect=wt.RECT()
            if shell.Shell_NotifyIconGetRect(ctypes.byref(identity),ctypes.byref(rect))==0:return hwnd,icon_id
    raise RuntimeError("Process notification icon unavailable")

def run(binary,output,size,sleep,busy=False,reference=False,duplicate=False,theme="light"):
    work=Path(tempfile.mkdtemp(prefix='pi-native-tray-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in [project,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
    model=SlowModel if busy else resources.helpers.MockModel;model.requests=[];SlowModel.started=threading.Event();SlowModel.release=threading.Event();server=http.server.ThreadingHTTPServer(('127.0.0.1',0),model);threading.Thread(target=server.serve_forever,daemon=True).start();sid=resources.helpers.fixture(agent,project,server.server_port,history=True);(agent/'native-ui.json').write_text(json.dumps({'version':1,'theme':theme,'locale':'zh-CN','soundEnabled':False}))
    env=dict(os.environ)
    for key in list(env):
        if key.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in key.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
    env.pop('NODE_OPTIONS',None);env.pop('NODE_PATH',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project),PI_NATIVE_SESSION=sid)
    reference_agent=work/'reference-agent';shutil.copytree(agent,reference_agent)
    launch=binary
    if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
        env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
        for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    methods=[];snapshots={};handles=[]
    kernel=ctypes.WinDLL('kernel32',use_last_error=True);kernel.OpenProcess.argtypes=[wt.DWORD,wt.BOOL,wt.DWORD];kernel.OpenProcess.restype=wt.HANDLE;kernel.WaitForSingleObject.argtypes=[wt.HANDLE,wt.DWORD];kernel.CloseHandle.argtypes=[wt.HANDLE]
    with (output/f'{size}-tray.log').open('w',encoding='utf8')as log:
        process=subprocess.Popen([str(launch),'--size',size],cwd=project,env=env,stdout=log,stderr=subprocess.STDOUT);ui=helpers.NativeUi(process)
        def shot(step):
            visible=[w for w in windows(process.pid) if w[3]];rect=wt.RECT()
            if visible:
                user.GetWindowRect.argtypes=[wt.HWND,ctypes.POINTER(wt.RECT)];user.GetWindowRect(visible[0][0],ctypes.byref(rect));ImageGrab.grab((rect.left,rect.top,rect.right,rect.bottom)).save(output/f'{size}-{step}.png')
            print(json.dumps({'step':step,'windows':windows(process.pid)}),flush=True)
        def sample(stage):
            value=resources.helpers.sample([process.pid],samples=1);snapshots[stage]=value;assert not any('msedgewebview2' in row['name'].lower()for row in value['detail']);(output/f'{size}-process-tree.json').write_text(json.dumps(snapshots,indent=2),encoding='utf8');return value
        try:
            ui.command(contains='Memory comparison history 159');ui.command(role='Edit',name='消息');ui.command('value',role='Edit',name='消息',value='托盘恢复草稿 中文');ui.command('query',role='Edit',name='消息',expectedValue='托盘恢复草稿 中文');main=until(lambda:next((w[0]for w in windows(process.pid)if w[1]=='pi-desktop' and not is_popup(w)),None));tray=until(lambda:next((w[0]for w in windows(process.pid)if w[2]=='pi-desktop-native-tray'),None));assert user.SendMessageW(main,0x007f,0,0)!=0 and user.SendMessageW(main,0x007f,1,0)!=0,'Original main icon missing';shot('main');initial=sample('open')
            methods.append(toggle(tray));ui.command(role='Button',name='打开 pi-desktop',windowTitle='pi-desktop',windowMaxWidth=600);shot('popup');ui.command('invoke',role='Button',name='打开 pi-desktop',windowTitle='pi-desktop',windowMaxWidth=600);ui.command('query',role='Edit',name='消息',expectedValue='托盘恢复草稿 中文');until(lambda:not any(is_popup(w) and w[3]for w in windows(process.pid)))
            user.PostMessageW(main,0x10,0,0);until(lambda:not user.IsWindowVisible(main));assert process.poll()is None;time.sleep(1);assert user.IsWindow(main);methods.append(toggle(tray,'right'));ui.command(role='Button',name='退出',windowTitle='pi-desktop',windowMaxWidth=600);shot('closed-popup');ui.command('invoke',role='Button',name='打开 pi-desktop',windowTitle='pi-desktop',windowMaxWidth=600);ui.command('query',role='Edit',name='消息',expectedValue='托盘恢复草稿 中文');shot('restored')
            if duplicate:
                user.PostMessageW(main,0x10,0,0);until(lambda:not user.IsWindowVisible(main));second=subprocess.run([str(launch),'--size',size],cwd=project,env=env,stdout=log,stderr=subprocess.STDOUT,timeout=12);assert second.returncode==0;until(lambda:user.IsWindowVisible(main));ui.command('query',role='Edit',name='消息',expectedValue='托盘恢复草稿 中文');assert len([w for w in windows(process.pid)if w[1]=='pi-desktop' and not is_popup(w)])==1;print('SINGLE_INSTANCE_RESTORED',flush=True)
            if sleep:
                if busy:
                    ui.command('value',role='Edit',name='消息',value='Local tray busy verification');ui.command('invoke',role='Button',name='发送',enabled=True);assert SlowModel.started.wait(20);ui.command(contains='TRAY_BUSY_PARTIAL');ui.command('value',role='Edit',name='消息',value='托盘恢复草稿 中文')
                user.PostMessageW(main,0x10,0,0);until(lambda:not user.IsWindowVisible(main))
                if busy:
                    time.sleep(62);assert user.IsWindow(main),'Busy window released';assert process.poll()is None;print('BUSY_WINDOW_RETAINED',flush=True);SlowModel.release.set()
                until(lambda:not user.IsWindow(main),90);assert process.poll()is None;print('SLEEP_RELEASED_WINDOW',flush=True);asleep=sample('sleep');assert {row['pid']for row in initial['detail']if row['name'].startswith('node')}<={row['pid']for row in asleep['detail']};methods.append(toggle(tray));ui.command('invoke',role='Button',name='打开 pi-desktop',windowTitle='pi-desktop',windowMaxWidth=600);ui.command('query',role='Edit',name='消息',expectedValue='托盘恢复草稿 中文');shot('wake-restored')
                if busy:ui.command(contains='TRAY_BUSY_COMPLETE')
            assert len(model.requests)==(1 if busy else 0);last=sample('before-exit')
            for row in last['detail']:
                handle=kernel.OpenProcess(0x00100000,False,int(row['pid']))
                if handle:handles.append(handle)
            methods.append(toggle(tray));ui.command('invoke',role='Button',name='退出',windowTitle='pi-desktop',windowMaxWidth=600);process.wait(timeout=30);assert process.returncode==0,process.returncode;assert not user.IsWindow(tray);assert all(method.startswith('mouse-')for method in methods),methods;assert all(kernel.WaitForSingleObject(handle,10000)==0 for handle in handles),'Child process remained after explicit exit';print(json.dumps({'passed':['native-icon','left-right-popup','draft-restore','close-keeps-process','explicit-exit']+(['idle-sixty-second-window-release']if sleep else[]),'methods':methods,'fixture':str(work)},ensure_ascii=False),flush=True)
            if reference:
                model.requests=[];SlowModel.started=threading.Event();SlowModel.release=threading.Event();electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME=theme),work)
                try:
                    width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);electron.command('chat-directory',count=80);electron.command('draft-set',text='托盘恢复草稿 中文');electron.command('composer-settled',value='托盘恢复草稿 中文');original_tray,original_id=icon_for(electron.process.pid);print('ELECTRON_TRAY_ICON '+str((original_tray,original_id)),flush=True);reference_ui=helpers.NativeUi(electron.process);assert toggle(original_tray,icon_id=original_id)=='mouse-left'
                    try:
                        reference_ui.command(role='Button',name='打开 Pi Desktop',windowTitle='Pi Desktop');popup=next(row[0]for row in windows(electron.process.pid)if row[1]=='Pi Desktop'and row[3]);rect=wt.RECT();user.GetWindowRect(popup,ctypes.byref(rect));ImageGrab.grab((rect.left,rect.top,rect.right,rect.bottom)).save(output/f'{size}-electron-popup.png');reference_ui.command('invoke',role='Button',name='打开 Pi Desktop',windowTitle='Pi Desktop')
                    finally:reference_ui.close()
                    if busy:
                        electron.command('prompt',message='Local tray busy verification');assert SlowModel.started.wait(20);electron.command('draft-set',text='托盘恢复草稿 中文')
                    closed=electron.command('tray-lifecycle',action='close');assert not closed['visible'] and not closed['destroyed'],closed
                    if busy:time.sleep(62);assert not electron.command('tray-lifecycle',action='status')['destroyed'];SlowModel.release.set()
                    if sleep:until(lambda:electron.command('tray-lifecycle',action='status')['destroyed'],95)
                    electron.command('tray-lifecycle',action='resume');electron.command('composer-settled',value='托盘恢复草稿 中文');electron.command('capture',path=str(output/f'{size}-electron-restored.png'));assert len(model.requests)==(1 if busy else 0);print('ELECTRON_TRAY_LIFECYCLE_PASSED',flush=True)
                finally:SlowModel.release.set();electron.close()
        except Exception:
            print('Retained fixture: '+str(work),flush=True);shot('failure');raise
        finally:
            SlowModel.release.set();ui.close()
            for handle in handles:kernel.CloseHandle(handle)
            resources.helpers.close_window(process)
            server.shutdown();server.server_close()
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda v:Path(v).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--size',default='900x650');p.add_argument('--sleep',action='store_true');p.add_argument('--busy',action='store_true');p.add_argument('--reference',action='store_true');p.add_argument('--duplicate',action='store_true');p.add_argument('--theme',choices=['light','dark','mist','rose','pine','auto'],default='light');p.add_argument('--output',type=lambda v:Path(v).resolve(),default=ROOT/'artifacts/native-validation/tray');a=p.parse_args();a.output.mkdir(parents=True,exist_ok=True);run(a.native_exe,a.output,a.size,a.sleep or a.busy,a.busy,a.reference,a.duplicate,a.theme)
