import argparse,ctypes,http.server,importlib.util,json,os,shutil,subprocess,tempfile,threading,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('trust_helpers',ROOT/'tests/native-agent-family-window.py');family=importlib.util.module_from_spec(spec);spec.loader.exec_module(family);helpers=family.helpers;resources=family.resources
class Model(resources.helpers.MockModel):
    gate=threading.Event()
    def do_POST(self):
        body=json.loads(self.rfile.read(int(self.headers.get('Content-Length','0'))));type(self).requests.append(body);self.send_response(200);self.send_header('Content-Type','text/event-stream');self.end_headers()
        def chunk(text,finish=None):
            value={'id':'trust-fixture','object':'chat.completion.chunk','created':int(time.time()),'model':body['model'],'choices':[{'index':0,'delta':{'content':text}if text else{},'finish_reason':finish}]};self.wfile.write(('data: '+json.dumps(value)+'\n\n').encode());self.wfile.flush()
        chunk('Trust busy partial. ')
        if self.gate.wait(120):chunk('Trust completed.');chunk('', 'stop');self.wfile.write(b'data: [DONE]\n\n');self.wfile.flush()
def until(check):
    end=time.monotonic()+25
    while time.monotonic()<end:
        if check():return
        time.sleep(.1)
    raise AssertionError('Condition timed out')
def run(binary,output,size,reference,busy,theme):
    work=Path(tempfile.mkdtemp(prefix='pi-native-chat-trust-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
    for path in[project,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
    Model.requests=[];Model.gate.clear();server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Model);threading.Thread(target=server.serve_forever,daemon=True).start();sid=resources.helpers.fixture(agent,project,server.server_port,history=True);ledger=work/'loaded.jsonl';reference_ledger=work/'reference-loaded.jsonl';ext=project/'.pi/extensions/trust-fixture.ts';ext.parent.mkdir(parents=True,exist_ok=True);ext.write_text('import {appendFileSync} from "node:fs";export default function(pi){pi.on("session_start",()=>{appendFileSync(process.env.PI_TRUST_LEDGER,JSON.stringify({event:"session_start"})+"\\n");});pi.registerTool({name:"trust_fixture_tool",label:"Trust fixture",description:"TRUST_FIXTURE_LOADED",parameters:{type:"object",properties:{}},async execute(){return{content:[{type:"text",text:"done"}],details:{}};}});}',encoding='utf8');(agent/'native-ui.json').write_text(json.dumps({'version':1,'theme':theme,'locale':'zh-CN','soundEnabled':False}),encoding='utf8')
    from PIL import Image
    image=work/'draft.png';Image.new('RGB',(128,64),'#2563eb').save(image);models=json.loads((agent/'models.json').read_text(encoding='utf8'));models['providers']['memory-fixture']['models'][0]['input']=['text','image'];(agent/'models.json').write_text(json.dumps(models),encoding='utf8');reference_agent=work/'reference-agent';shutil.copytree(agent,reference_agent)
    env=dict(os.environ)
    for key in list(env):
        if key.upper().startswith(('PI_','XDG_','WEBVIEW2_'))or any(word in key.upper()for word in['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
    env.pop('NODE_OPTIONS',None);env.pop('NODE_PATH',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project),PI_NATIVE_SESSION=sid,PI_TRUST_LEDGER=str(ledger))
    launch=binary
    if binary in[ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
        env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
        for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
    with(output/f'{size}-chat-trust.log').open('w',encoding='utf8')as log:
        process=subprocess.Popen([str(launch),'--size',size],cwd=project,env=env,stdout=log,stderr=subprocess.STDOUT);ui=helpers.NativeUi(process)
        def shot(step):time.sleep(.35);resources.helpers.capture_native(process,output/f'{size}-{step}.png');print(json.dumps({'step':step}),flush=True)
        def open_dialog():ui.command('invoke',role='Button',name='受限模式');ui.command(role='Window',name='信任此项目？')
        def assert_not_trusted():assert not(agent/'trust.json').exists();assert not ledger.exists()
        try:
            ui.command(role='Button',name='受限模式');assert_not_trusted();shot('restricted');open_dialog();shot('trust-dialog');ui.command('invoke',role='Button',name='取消');assert_not_trusted();open_dialog();resources.helpers.position_native_window(process);ctypes.windll.user32.SetCursorPos(50,100);ctypes.windll.user32.mouse_event(2,0,0,0,0);time.sleep(.08);ctypes.windll.user32.mouse_event(4,0,0,0,0);ui.command('query',role='Edit',name='消息');assert_not_trusted()
            if busy:
                ui.command('value',role='Edit',name='消息',value='busy trust fixture');ui.command('invoke',role='Button',name='发送');until(lambda:len(Model.requests)>0);ui.command(role='Text',name='Trust busy partial.');open_dialog();ui.command('invoke',role='Button',name='信任项目');ui.command(role='Text',contains='信任');until(lambda:bool(ui.command('snapshot',role='Text',pattern='(Wait for|等待|结束|完成)')['items']));shot('busy-trust-error');assert_not_trusted();Model.gate.set();ui.command('invoke',role='Button',name='取消');ui.command(role='Text',name='Trust busy partial. Trust completed.');time.sleep(1)
            ui.command('value',role='Edit',name='消息',value='trust draft 中文');subprocess.run(['powershell.exe','-NoProfile','-STA','-Command',"Add-Type -AssemblyName PresentationCore;Add-Type -AssemblyName WindowsBase;$bitmap=[System.Windows.Media.Imaging.BitmapImage]::new([Uri]'"+str(image).replace("'","''")+"');[System.Windows.Clipboard]::SetImage($bitmap)"],check=True,capture_output=True);ui.command('focus',role='Edit',name='消息');ctypes.windll.user32.keybd_event(0x11,0,0,0);ctypes.windll.user32.keybd_event(0x56,0,0,0);time.sleep(.08);ctypes.windll.user32.keybd_event(0x56,0,2,0);ctypes.windll.user32.keybd_event(0x11,0,2,0);ui.command(role='Button',name='移除图片');open_dialog();ui.command('invoke',role='Button',name='信任项目');until(lambda:(agent/'trust.json').exists());ui.command('query',role='Edit',name='消息',expectedValue='trust draft 中文');ui.command(role='Button',name='移除图片');until(lambda:not ui.command('snapshot',role='Button',pattern='^受限模式$')['items']);shot('trusted-draft-preserved');ui.command('invoke',role='Button',name='工具定义');ui.command(role='Button',name='trust_fixture_tool');until(lambda:ledger.exists());shot('trusted-extension-loaded');assert len(Model.requests)==(1 if busy else 0);assert len(ledger.read_text(encoding='utf8').splitlines())==1
        except Exception:shot('failure');print('Retained fixture: '+str(work),flush=True);raise
        finally:Model.gate.set();ui.close();resources.helpers.close_window(process)
    if reference:
        Model.requests=[];Model.gate.clear();electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_TRUST_LEDGER=str(reference_ledger),PI_COMPARE_THEME=theme),work)
        def trust(action,**kwargs):return electron.command('chat-trust',action=action,**kwargs)
        def capture(step):electron.command('capture',path=str(output/f'{size}-electron-{step}.png'))
        try:
            width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);trust('query',warning=True);capture('restricted');trust('open');capture('trust-dialog');trust('cancel');assert not(reference_agent/'trust.json').exists();assert not reference_ledger.exists()
            if busy:
                electron.command('draft-set',text='busy trust fixture');trust('send',contains='Trust busy partial.');trust('open');trust('confirm',error=True);capture('busy-trust-error');assert not(reference_agent/'trust.json').exists();assert not reference_ledger.exists();Model.gate.set();trust('cancel');trust('query',contains='Trust completed.');time.sleep(1)
            electron.command('draft-set',text='trust draft 中文');electron.command('images-add',paths=[str(image)]);trust('open');trust('confirm',warning=False);until(lambda:(reference_agent/'trust.json').exists());assert electron.command('composer-value')=='trust draft 中文';assert electron.command('draft-images')==1;capture('trusted-draft-preserved');electron.command('inspection-toggle',panel='tools');electron.command('inspection-tool',name='trust_fixture_tool');until(lambda:reference_ledger.exists());capture('trusted-extension-loaded');assert len(Model.requests)==(1 if busy else 0);assert len(reference_ledger.read_text(encoding='utf8').splitlines())==1;print(json.dumps({'size':size,'reference':'passed','requests':len(Model.requests)}),flush=True)
        finally:Model.gate.set();electron.close()
    server.shutdown();server.server_close();print(json.dumps({'size':size,'busy':busy,'passed':['real-trust-state','cancel-and-scrim-no-write','trust-persists','text-image-draft-preserved','explicit-only-extension-load','zero-implicit-model']+(['busy-409-keeps-dialog','retry-after-settled']if busy else[]),'fixture':str(work)},ensure_ascii=False),flush=True)
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda v:Path(v).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');p.add_argument('--busy',action='store_true');p.add_argument('--theme',default='light',choices=['light','dark']);p.add_argument('--output',type=lambda v:Path(v).resolve(),default=ROOT/'artifacts/native-validation/chat-trust');a=p.parse_args();a.output.mkdir(parents=True,exist_ok=True);run(a.native_exe,a.output,a.size,a.reference,a.busy,a.theme)
