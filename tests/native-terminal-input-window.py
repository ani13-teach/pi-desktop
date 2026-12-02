import argparse,ctypes,ctypes.wintypes,importlib.util,json,os,shutil,subprocess,tempfile,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('terminal_interactions',ROOT/'tests/native-written-file-window.py');helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers);resources=helpers.resources

def key(code,ctrl=False,alt=False,shift=False):
 u=ctypes.windll.user32
 modifiers=[vk for enabled,vk in [(ctrl,0x11),(alt,0x12),(shift,0x10)] if enabled]
 for vk in modifiers:u.keybd_event(vk,0,0,0)
 u.keybd_event(code,0,0,0);u.keybd_event(code,0,2,0)
 for vk in reversed(modifiers):u.keybd_event(vk,0,2,0)
 time.sleep(.15)
def type_text(value):
 class KeyboardInput(ctypes.Structure):_fields_=[("vk",ctypes.wintypes.WORD),("scan",ctypes.wintypes.WORD),("flags",ctypes.wintypes.DWORD),("time",ctypes.wintypes.DWORD),("extra",ctypes.c_size_t)]
 class Payload(ctypes.Union):_fields_=[("keyboard",KeyboardInput),("padding",ctypes.c_byte*32)]
 class Input(ctypes.Structure):_fields_=[("kind",ctypes.wintypes.DWORD),("payload",Payload)]
 send=ctypes.windll.user32.SendInput;send.argtypes=[ctypes.wintypes.UINT,ctypes.POINTER(Input),ctypes.c_int];send.restype=ctypes.wintypes.UINT
 raw=value.encode("utf-16-le")
 for index in range(0,len(raw),2):
  unit=int.from_bytes(raw[index:index+2],"little");events=(Input*2)(Input(1,Payload(keyboard=KeyboardInput(0,unit,4,0,0))),Input(1,Payload(keyboard=KeyboardInput(0,unit,6,0,0))));assert send(2,events,ctypes.sizeof(Input))==2;time.sleep(.1)

def clip(value=None):
 script='[Console]::OutputEncoding=[Text.UTF8Encoding]::new();'+('Set-Clipboard -Value $env:PI_TERMINAL_CLIP' if value is not None else 'Get-Clipboard -Raw')
 return subprocess.check_output(['powershell.exe','-NoProfile','-Command',script],env=dict(os.environ,PI_TERMINAL_CLIP=value or ''),encoding='utf8',creationflags=subprocess.CREATE_NO_WINDOW).strip()
def run(binary,size,output,reference=False,disconnect=False,keys=False):
 work=Path(tempfile.mkdtemp(prefix='pi-native-terminal-input-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
 for folder in [project,agent,home/'roaming',home/'local']:folder.mkdir(parents=True,exist_ok=True)
 (agent/'settings.json').write_text('{"packages":[]}',encoding='utf8')
 (project/'fixture.cjs').write_text("const fs=require('node:fs');fs.writeFileSync('child.pid',String(process.pid));process.stdout.write('\\x1b[2J\\x1b[HTERMINAL_COPY_WORD 中文\\r\\nREADY');process.stdin.setRawMode(true);process.stdin.resume();process.stdin.on('data',b=>{fs.appendFileSync('keys.txt',b.toString('hex')+'\\n');if(b.includes(3))process.exit(0)});",encoding='utf8')
 if keys:
  fixture=project/"fixture.cjs";fixture.write_text(fixture.read_text(encoding="utf8").replace("TERMINAL_COPY_WORD",r"\x1b[?2004hTERMINAL_COPY_WORD"),encoding="utf8")
 env=dict(os.environ)
 for name in list(env):
  if name.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in name.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(name,None)
 env.pop('NODE_OPTIONS',None);env.pop('NODE_PATH',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_NATIVE_CWD=str(project),PI_OFFLINE='1',PI_TELEMETRY='0')
 if disconnect:env.update(PI_NATIVE_TERMINAL_DROP_LEDGER=str(work/"terminal-stream.jsonl"),NODE_OPTIONS='--import="'+(ROOT/"tests/fixtures/native-terminal-stream-preload.mjs").as_uri()+'"')
 launch=binary
 if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
  env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
  for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,work/dll.name)
 with (output/f'{size}-terminal-input.log').open('w',encoding='utf8') as log:
  process=subprocess.Popen([str(launch),'--size',size],cwd=project,env=env,stdout=log,stderr=subprocess.STDOUT);ui=helpers.helpers.NativeUi(process)
  try:
   ui.command('invoke',role='Button',name='打开工作区终端');ui.command(name='已连接');
   if disconnect:helpers.until(lambda:(work/'terminal-stream.jsonl').exists() and len([line for line in (work/'terminal-stream.jsonl').read_text(encoding='utf8').splitlines() if json.loads(line).get('type')=='subscribe'])>=6);ui.command(name='已连接')
   clip('node fixture.cjs');helpers.pointer(ui.command(name='终端输出')['rect']);ui.command('focus',role='Edit',name='终端输入');key(0x56,True);key(0x0D);helpers.until(lambda:(project/'child.pid').exists());time.sleep(.5)
   rect=ui.command(name='终端输出')['rect'];u=ctypes.windll.user32;u.SetThreadDpiAwarenessContext(ctypes.c_void_p(-4));hwnd=u.WindowFromPoint(ctypes.wintypes.POINT(round(rect[0]+20),round(rect[1]+20)));scale=u.GetDpiForWindow(hwnd)/96.0
   x,y,w,h=rect;u.SetCursorPos(round(x+1),round(y+8*scale));u.mouse_event(2,0,0,0,0);time.sleep(.1)
   for i in range(1,11):u.SetCursorPos(round(x+18*7.8*scale*i/10),round(y+8*scale));time.sleep(.025)
   u.mouse_event(4,0,0,0,0);time.sleep(.2);key(0x43,True);copied=clip();assert copied=='TERMINAL_COPY_WORD',copied
   assert not (project/'keys.txt').exists(),'Copy with selection sent input to child'
   time.sleep(.6);u.SetCursorPos(round(x+8*7.8*scale),round(y+8*scale))
   for _ in range(2):u.mouse_event(2,0,0,0,0);u.mouse_event(4,0,0,0,0);time.sleep(.09)
   key(0x43,True);assert clip()=='TERMINAL_COPY_WORD','Double click did not select whole word'
   time.sleep(.6);u.SetCursorPos(round(x+8*7.8*scale),round(y+8*scale))
   for _ in range(3):u.mouse_event(2,0,0,0,0);u.mouse_event(4,0,0,0,0);time.sleep(.09)
   key(0x43,True);line=clip();assert line=='TERMINAL_COPY_WORD 中文',repr(line)
   assert not (project/'keys.txt').exists(),'Multi-click copy sent child input'
   if disconnect:
    events=[json.loads(line) for line in (work/'terminal-stream.jsonl').read_text(encoding='utf8').splitlines()];creates=[event for event in events if event.get('type')=='request' and event.get('method')=='POST' and event.get('path')=='/api/terminal'];assert len(creates)==1,creates;assert len([event for event in events if event.get('type')=='subscribe'])>=6,events
   resources.helpers.capture_native(process,output/f'{size}-selected-copy.png')
   helpers.pointer([x+200*scale,y+60*scale,10,10]);
   if keys:
    type_text("ab中文")
    for code,mods in [(0x26,{}),(0x25,{'ctrl':True}),(0x09,{'shift':True}),(0x74,{}),(0x0D,{}),(0x08,{})]:key(code,**mods)
    clip('中文\nsecond\x1bTEXT');ui.command('focus',role='Edit',name='终端输入');key(0x56,True);helpers.until(lambda:(project/'keys.txt').exists());time.sleep(.3)
    data=bytes.fromhex(''.join((project/'keys.txt').read_text().splitlines()));expected='ab中文\x1b[A\x1b[1;5D\x1b[Z\x1b[15~\r\x7f\x1b[200~中文\rsecond\x1bTEXT\x1b[201~'.encode();assert data==expected,(data,expected)
   key(0x43,True);helpers.until(lambda:(project/'keys.txt').exists());assert '03' in (project/'keys.txt').read_text(),(project/'keys.txt').read_text();print(json.dumps({'size':size,'copied':copied,'ctrlCWithoutSelection':'passed','fixture':str(work)},ensure_ascii=False),flush=True)
  except Exception:
   print('Retained fixture: '+str(work),flush=True)
   if process.poll() is None:
    try:resources.helpers.capture_native(process,output/f'{size}-failure.png')
    except Exception as capture_error:print(str(capture_error),flush=True)
   raise
  finally:ui.close();resources.helpers.close_window(process)
 if reference:
  if disconnect:env['PI_NATIVE_TERMINAL_DROP_LEDGER']=str(work/'reference-terminal-stream.jsonl')
  electron=resources.helpers.Electron(env,work)
  try:
   width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);electron.command('terminal-open');
   if disconnect:helpers.until(lambda:(work/'reference-terminal-stream.jsonl').exists() and len([line for line in (work/'reference-terminal-stream.jsonl').read_text(encoding='utf8').splitlines() if json.loads(line).get('type')=='subscribe'])>=6);time.sleep(.3)
   electron.command('terminal-input',message='node fixture.cjs');time.sleep(1)
   for clicks,expected in [(2,'TERMINAL_COPY_WORD'),(3,'TERMINAL_COPY_WORD 中文')]:
    result=electron.command('terminal-select',clicks=clicks);electron.command('capture',path=str(output/f'{size}-electron-{clicks}-clicks.png'));assert result['copied'].strip()==expected,repr(result)
   if keys:
    (project/'keys.txt').unlink(missing_ok=True);electron.command('terminal-focus');electron.command('terminal-keys',message='中文\nsecond\x1bTEXT');helpers.until(lambda:(project/'keys.txt').exists());time.sleep(.3);data=bytes.fromhex(''.join((project/'keys.txt').read_text().splitlines()));expected='ab中文\x1b[A\x1b[1;5D\x1b[Z\x1b[15~\r\x7f\x1b[200~中文\rsecond\x1bTEXT\x1b[201~'.encode();assert data==expected,(data,expected)
   electron.command('capture',path=str(output/f'{size}-electron-selection.png'));print(json.dumps({'reference':'Electron','size':size,'doubleTripleCopy':'passed'}),flush=True)
  finally:electron.close()
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda v:Path(v).resolve(),default=ROOT/'release/rust-pi/Rust Pi.exe');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');p.add_argument('--disconnect',action='store_true');p.add_argument('--keys',action='store_true');p.add_argument('--output',type=lambda v:Path(v).resolve(),default=ROOT/'artifacts/native-validation/terminal-input');a=p.parse_args();a.output.mkdir(parents=True,exist_ok=True);run(a.native_exe,a.size,a.output,a.reference,a.disconnect,a.keys)
