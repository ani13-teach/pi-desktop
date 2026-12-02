import argparse,ctypes,http.server,importlib.util,json,os,shutil,subprocess,tempfile,threading,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('custom_helpers',ROOT/'tests/native-status-window.py');helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers);resources=helpers.resources
PASTE='粘贴中文🙂\nsecond paste'
TEXT='输入中文🙂'
def wait_for(check,timeout=12):
 end=time.monotonic()+timeout
 while not check():
  assert time.monotonic()<end,'Fixture state timed out'
  time.sleep(.08)
def run(binary,output,size,reference):
 work=Path(tempfile.mkdtemp(prefix='pi-native-custom-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
 for path in [project,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
 model=resources.helpers.MockModel;model.requests=[];server=http.server.ThreadingHTTPServer(('127.0.0.1',0),model);threading.Thread(target=server.serve_forever,daemon=True).start();sid=resources.helpers.fixture(agent,project,server.server_port,history=True);ledger=work/'custom.jsonl'
 extension=agent/'extensions/custom-fixture.ts';extension.parent.mkdir(exist_ok=True);extension.write_text(r'''import {appendFileSync} from 'node:fs';const ledger=%s;
export default function(pi){pi.on('before_agent_start',async(event,ctx)=>{if(!event.prompt?.includes('custom fixture'))return;
 ctx.ui.setTitle('Custom fixture title 中文');ctx.ui.setEditorText('inserted 中文');
 for(let panel=0;panel<2;panel++)await ctx.ui.custom((tui,_theme,_keys,done)=>{let tick=0;const write=value=>appendFileSync(ledger,JSON.stringify({panel,...value})+'\n');write({opened:true});const timer=setInterval(()=>{tick++;if(tick<=12)tui.requestRender();},400);return {render(width){return ['┌'+'─'.repeat(width-2)+'┐','│ \x1b[1;31mCustom HEAD '+panel+' 中文🙂\x1b[0m <b>literal</b> '+'wide '.repeat(70)+' │','│ tick '+tick+' \x1b_pi:c\x07│',...Array.from({length:65},(_,i)=>'│ Custom line '+i+' 中文 │'),'└'+'─'.repeat(width-2)+'┘'];},handleInput(data){write({data});if(data==='\x03')done('closed');},dispose(){clearInterval(timer);write({disposed:true});}};},{overlay:true,overlayOptions:{width:96}});
 ctx.ui.setEditorText('after');});}'''%json.dumps(str(ledger)),encoding='utf8')
 (agent/'native-ui.json').write_text(json.dumps({'version':1,'theme':'light','locale':'zh-CN','soundEnabled':False}),encoding='utf8');reference_agent=work/'reference-agent';shutil.copytree(agent,reference_agent);ref_ledger=work/'reference-custom.jsonl';path=reference_agent/'extensions/custom-fixture.ts';path.write_text(path.read_text(encoding='utf8').replace(json.dumps(str(ledger)),json.dumps(str(ref_ledger))),encoding='utf8')
 env=dict(os.environ)
 for key in list(env):
  if key.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in key.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
 env.pop('NODE_PATH',None);env.pop('NODE_OPTIONS',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project),PI_NATIVE_SESSION=sid)
 launch=binary
 if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
  env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
  for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
 def rows(path):return [json.loads(line) for line in path.read_text(encoding='utf8').splitlines()] if path.exists() else []
 def verify(path):
  data=rows(path);sent=[row['data'] for row in data if 'data' in row];assert sent==['\x1b[B','\n',TEXT,'\x1b[200~'+PASTE+'\x1b[201~','\x03','\x03'],data;assert sum(row.get('disposed',False) for row in data)==2;return data
 user=ctypes.windll.user32;user.SetThreadDpiAwarenessContext(ctypes.c_void_p(-4))
 def key(vk,shift=False,ctrl=False):
  for code,on in [(0x10,shift),(0x11,ctrl)]:
   if on:user.keybd_event(code,0,0,0)
  user.keybd_event(vk,0,0,0);time.sleep(.04);user.keybd_event(vk,0,2,0)
  for code,on in [(0x10,shift),(0x11,ctrl)]:
   if on:user.keybd_event(code,0,2,0)
  time.sleep(.15)
 try:
  with (output/f'{size}-custom.log').open('w',encoding='utf8') as log:
   process=subprocess.Popen([str(launch),'--size',size],cwd=project,env=env,stdout=log,stderr=subprocess.STDOUT);ui=helpers.NativeUi(process)
   def capture(step):
    if step=='loaded':
     title=subprocess.check_output(['powershell.exe','-NoProfile','-Command',f'(Get-Process -Id {process.pid}).MainWindowTitle'],encoding='utf8').strip();assert title=='中文项目 - pi-desktop',title
    resources.helpers.capture_native(process,output/f'{size}-{step}.png');print(json.dumps({'size':size,'step':step}),flush=True)
   try:
    ui.command(contains='Memory comparison history 159');ui.command('value',name='消息',role='Edit',value='custom fixture');ui.command('invoke',name='发送',role='Button',enabled=True);ui.command(contains='Custom HEAD 0',role='Text');ui.command('query',role='Edit',name='消息',expectedValue='inserted 中文');capture('loaded');assert not model.requests;ui.command('invoke',name='新建会话',role='Button');time.sleep(.25);ui.command('invoke',contains='Memory comparison history 0',role='Button');ui.command(contains='Custom HEAD 0',role='Text');ui.command('query',role='Edit',name='消息',expectedValue='inserted 中文');capture('session-restored')
    body=ui.command(contains='Custom HEAD 0',role='Text');before=body['rect'];x,y,w,h=ui.command(name='扩展面板',role='Group')['rect'];user.SetCursorPos(int(x+min(90,w/2)),int(y+h/2));time.sleep(.12);user.mouse_event(0x1000,0,0,1200,0);user.mouse_event(0x0800,0,0,ctypes.c_ulong(-1200).value,0);time.sleep(.5);after=ui.command(contains='Custom HEAD 0',role='Text')['rect'];assert after[0]<before[0]-40 and after[1]<before[1]-40,{'before':before,'after':after};capture('both-scroll-directions')
    ui.command('invoke',name='收起',role='Button');time.sleep(1);ui.command(contains='扩展面板',role='Button');assert not ui.command('snapshot',role='Text',pattern='^Custom HEAD')['items'];capture('collapsed-update');ui.command('invoke',contains='扩展面板',role='Button');ui.command(contains='Custom HEAD 0',role='Text');ui.command('focus',role='Edit',name='扩展终端输入');key(0x28);key(0x0D,shift=True);ui.command('value',role='Edit',name='扩展终端输入',value=TEXT)
    subprocess.run(['powershell.exe','-NoProfile','-Command',"Set-Clipboard -Value '"+PASTE+"'"],check=True,stdout=subprocess.DEVNULL);ui.command('focus',role='Edit',name='扩展终端输入');key(0x56,ctrl=True);wait_for(lambda:len([row for row in rows(ledger) if 'data' in row])==4);capture('unicode-and-paste');ui.command('invoke',name='关闭',role='Button');ui.command(contains='Custom HEAD 1',role='Text');capture('second-request');ui.command('focus',role='Edit',name='消息');key(0x23,ctrl=True);ui.command('invoke',name='关闭',role='Button');ui.command(contains='Rune memory fixture response');ui.command('query',role='Edit',name='消息',expectedValue='inserted 中文 after');ui.command(name='发送',role='Button',enabled=True);wait_for(lambda:len(model.requests)==1);verify(ledger);capture('completed')
   except Exception:
    if process.poll() is None:capture('failure')
    print('Retained fixture: '+str(work),flush=True);raise
   finally:ui.close();resources.helpers.close_window(process)
  if reference:
   model.requests=[];electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME='light'),work)
   try:
    width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);electron.command('prompt',message='custom fixture');electron.command('extension-wait',title='Custom HEAD 0');state=electron.command('custom-panel');assert state['title']=='中文项目 - pi-desktop' and '┌' not in state['text'] and '<b>literal</b>' in state['text'],state;assert electron.command('composer-value')=='inserted 中文',{'composer':electron.command('composer-value'),'state':state};assert any(color['color']=='rgb(187, 0, 0)' and color['weight']=='700' for color in state['colors']),state;electron.command('capture',path=str(output/f'{size}-electron-loaded.png'));electron.command('chat-new');electron.command('session-activity',name='Memory comparison history 0',state='running',activate=True);electron.command('extension-wait',title='Custom HEAD 0');assert electron.command('composer-value')=='inserted 中文';electron.command('capture',path=str(output/f'{size}-electron-restored.png'));state=electron.command('custom-panel',scroll=600,scrollX=500);assert state['scrollTop']>40 and state['scrollLeft']>40;electron.command('capture',path=str(output/f'{size}-electron-scrolled.png'))
    electron.command('custom-panel',action='collapse');time.sleep(1);assert electron.command('custom-panel')['collapsed'];assert not model.requests;electron.command('custom-panel',action='expand');electron.command('custom-panel',action='focus');electron.command('custom-panel',key='Down');electron.command('custom-panel',key='Enter',modifiers=['shift']);electron.command('custom-panel',text=TEXT);electron.command('custom-panel',paste=PASTE);wait_for(lambda:len([row for row in rows(ref_ledger) if 'data' in row])==4);electron.command('custom-panel',action='close');electron.command('extension-wait',title='Custom HEAD 1');electron.command('capture',path=str(output/f'{size}-electron-second.png'));electron.command('draft-set',text='inserted 中文');electron.command('custom-panel',action='close');electron.command('agent-idle');assert electron.command('composer-value')=='inserted 中文 after',{'value':electron.command('composer-value'),'ledger':rows(ref_ledger)};assert len(model.requests)==1;assert verify(ref_ledger)==verify(ledger)
   finally:electron.close()
  print(json.dumps({'size':size,'passed':['real-sdk-custom-factory','normalized-frame-and-ANSI','two-way-real-wheel','collapsed-updates-stay-collapsed','cross-session-pending-panel-and-draft','ordered-key-data','unicode-commit','bracketed-paste','close-waits-for-extension','new-request-disposes-old','editor-insert-keeps-draft','no-model-before-close','single-model-request']+(['same-as-original'] if reference else []),'workspace':str(work)},ensure_ascii=False),flush=True)
 finally:server.shutdown();server.server_close()
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda value:Path(value).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');p.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/custom');args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.reference)
