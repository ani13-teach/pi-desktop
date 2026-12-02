import argparse,http.server,importlib.util,json,os,shutil,subprocess,tempfile,threading,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('extension_helpers',ROOT/'tests/native-plugin-window.py');helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers);resources=helpers.resources
def run(binary,output,size,reference,reject=False,reference_only=False,unknown=False,fresh=False):
 work=Path(tempfile.mkdtemp(prefix='pi-native-extension-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
 for path in [project,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
 model=resources.helpers.MockModel;model.requests=[];server=http.server.ThreadingHTTPServer(('127.0.0.1',0),model);threading.Thread(target=server.serve_forever,daemon=True).start();sid=resources.helpers.fixture(agent,project,server.server_port,history=not fresh);ledger=work/'answers.jsonl'
 extension=agent/'extensions/requests.ts';extension.parent.mkdir(exist_ok=True);extension.write_text('''import {appendFileSync} from "node:fs";
const ledger=%s;
export default function(pi){pi.on("before_agent_start",async(event,ctx)=>{if(!event.prompt?.includes("extension fixture"))return;
const confirmed=await ctx.ui.confirm("Confirm fixture","Continue **the local fixture** response?");if(!confirmed)throw Error("Fixture cancelled");
const selected=await ctx.ui.select("Select fixture\\n中文标题\\nLong title preserves line breaks\\nAdditional detail",["**First** option "+"Long option content ".repeat(14),"Second 中文 option","Third option"]);
const input=await ctx.ui.input("Input fixture","填写中文内容");const editor=await ctx.ui.editor("Editor fixture","原始第一行\\n原始第二行");
const expired=await ctx.ui.confirm("Timeout fixture","Wait for the server to close this request.",{timeout:4000});
appendFileSync(ledger,JSON.stringify({confirmed,selected,input,editor,expired})+"\\n");});}
'''%json.dumps(str(ledger)),encoding='utf8')
 if unknown:
  code=extension.read_text(encoding='utf8').replace('export default function(pi){','export default function(pi){pi.on("session_start",(_event,ctx)=>{const runtime=[...globalThis.__piSessions.values()].find(value=>value.sessionId===ctx.sessionManager.getSessionId());if(!runtime)throw Error("Fixture session missing");const original=runtime.send.bind(runtime);runtime.send=async command=>{const result=await original(command);return command.type==="prompt"&&command.message?.includes("extension fixture")?{...result,__nativePromptUnknown:true}:result;};});')
  extension.write_text(code,encoding='utf8')
 if reject:extension.write_text('''import {appendFileSync} from "node:fs";const ledger=%s;export default function(pi){pi.on("input",async(event,ctx)=>{if(!event.text?.includes("extension fixture"))return {action:"continue"};const confirmed=await ctx.ui.confirm("Confirm fixture","Continue **the local fixture** response?");if(!confirmed){const runtime=[...globalThis.__piSessions.values()].find(value=>value.inner?.sessionId===ctx.sessionManager.getSessionId());if(!runtime)throw Error("Fixture session missing");runtime.inner.agent.state.model=undefined;appendFileSync(ledger,JSON.stringify({confirmed,modelRemoved:runtime.inner.model==null})+"\\n");}return {action:"continue"};});}'''%json.dumps(str(ledger)),encoding='utf8')
 (agent/'native-ui.json').write_text(json.dumps({'version':1,'theme':'light','locale':'zh-CN','soundEnabled':False}),encoding='utf8');reference_agent=work/'reference-agent';shutil.copytree(agent,reference_agent);ref_ledger=work/'reference-answers.jsonl';ref_extension=reference_agent/'extensions/requests.ts';ref_extension.write_text(ref_extension.read_text(encoding='utf8').replace(json.dumps(str(ledger)),json.dumps(str(ref_ledger))),encoding='utf8')
 env=dict(os.environ)
 for key in list(env):
  if key.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in key.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
 env.pop('NODE_PATH',None);env.pop('NODE_OPTIONS',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project),PI_NATIVE_SESSION=sid)
 if fresh:env.pop('PI_NATIVE_SESSION',None)
 unknown_ledger=work/'unknown-response.jsonl'
 if unknown:env.update(NODE_OPTIONS='--import='+(ROOT/'tests/fixtures/native-prompt-preload.mjs').as_uri(),PI_NATIVE_PROMPT_UNKNOWN_LEDGER=str(unknown_ledger))
 launch=binary
 if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
  env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
  for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
 events=[{'t':6,'type':'tap','key':'composer'},{'t':7,'paste':'extension fixture'},{'t':8,'type':'tap','key':'send'},{'t':13,'type':'move','key':'message-text-50'},{'t':14,'type':'mark','name':'confirm'},{'t':14.1,'type':'tap','key':'composer'},{'t':14.2,'paste':'probe'},{'t':14.3,'type':'key','name':'a','cmd':True},{'t':14.4,'type':'key','name':'c','cmd':True},{'t':14.5,'type':'mark','name':'initial-input-cleared'},{'t':14.6,'type':'key','name':'Backspace'},{'t':15,'type':'tap','key':'extension-collapse'},{'t':17,'type':'mark','name':'collapsed'},{'t':18,'type':'tap','key':'composer'},{'t':18.2,'type':'key','name':'a','cmd':True},{'t':19,'paste':'draft while permission pending'},{'t':20,'type':'key','name':'a','cmd':True},{'t':20.2,'type':'key','name':'c','cmd':True},{'t':21,'type':'mark','name':'draft-editable'},{'t':22,'type':'tap','key':'extension-expand'},{'t':24,'type':'tap','key':'allow'},{'t':26,'type':'mark','name':'select'},{'t':26.8,'type':'tap','key':'extension-collapse'},{'t':27.3,'type':'mark','name':'select-collapsed'},{'t':28.5,'type':'tap','key':'extension-expand'},{'t':27,'type':'key','name':'Home'},{'t':28,'type':'key','name':'ArrowDown'},{'t':29,'type':'key','name':'Enter'},{'t':30.5,'type':'tap','key':'extension-input'},{'t':31,'paste':'输入完成'},{'t':32,'type':'key','name':'Enter'},{'t':34,'type':'mark','name':'editor'},{'t':34.2,'type':'drag','key':'extension-editor-resize','dx':0,'dy':50,'dur':0.4},{'t':35,'type':'tap','key':'extension-editor'},{'t':35.3,'type':'mark','name':'editor-resized'},{'t':36,'type':'key','name':'a','cmd':True},{'t':37,'paste':'第一行\n第二行'},{'t':38,'type':'key','name':'Enter','cmd':True},{'t':40,'type':'move','key':'extension-countdown'},{'t':40.5,'type':'mark','name':'timeout'},{'t':45,'type':'mark','name':'completed'}]
 if reject:events=[{'t':6,'type':'tap','key':'composer'},{'t':7,'paste':'extension fixture'},{'t':8,'type':'tap','key':'send'},{'t':13,'type':'move','key':'message-text-50'},{'t':14,'type':'mark','name':'confirm'},{'t':15,'type':'tap','key':'deny'},{'t':19,'type':'move','key':'send'},{'t':20,'type':'tap','key':'composer'},{'t':20.2,'type':'key','name':'a','cmd':True},{'t':20.3,'type':'key','name':'c','cmd':True},{'t':21,'type':'mark','name':'rejected'}]
 if not reject:
  for event in events:
   if event['t']>=27 and event.get('key')!='extension-expand' and event.get('name')!='select-collapsed':event['t']+=2
 if fresh:
  for event in events:
   if event.get('key')=='message-text-50':event['key']='message-text-0'
 expected={'confirmed':True,'selected':'Second 中文 option','input':'输入完成','editor':'第一行\n第二行','expired':False}
 def verify(path):
  rows=[json.loads(line) for line in path.read_text(encoding='utf8').splitlines()];assert rows==[expected],rows
 script=work/'actions.json';script.write_text(json.dumps({'events':events}),encoding='utf8');log=output/f'{size}-extension.log'
 try:
  if not reference_only:
   with log.open('w',encoding='utf8') as handle:
    process=subprocess.Popen([str(launch),'--window-script',str(script),'--size',size],cwd=project,env=env,stdout=handle,stderr=subprocess.STDOUT)
    try:
     for event in events:
      if event.get('type')!='mark':continue
      marker=event['name'];resources.wait_for(process,log,marker)
      if marker=='initial-input-cleared':assert helpers.clipboard_text()=='probe',helpers.clipboard_text()
      if marker=='draft-editable':assert helpers.clipboard_text()=='draft while permission pending'
      if marker=='rejected':assert helpers.clipboard_text()=='extension fixture',helpers.clipboard_text();assert [json.loads(line) for line in ledger.read_text(encoding='utf8').splitlines()]==[{'confirmed':False,'modelRemoved':True}]
      if marker=='completed':
       verify(ledger);assert len(model.requests)==1,len(model.requests)
       if unknown:assert len(unknown_ledger.read_text(encoding='utf8').splitlines())==1
      else:assert not model.requests,len(model.requests)
      resources.helpers.capture_native(process,output/f'{size}-{marker}.png');print(json.dumps({'size':size,'step':marker}),flush=True)
    except Exception:
     if process.poll() is None:resources.helpers.capture_native(process,output/f'{size}-failure.png')
     print('Retained fixture: '+str(work),flush=True);raise
    finally:resources.helpers.close_window(process)
  if reject:
   if reference:
    model.requests=[];electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME='light'),work)
    try:
     width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);electron.command('prompt',message='extension fixture');electron.command('extension-wait',title='Confirm fixture');assert electron.command('composer-value')=='';electron.command('extension-action',action='cancel');electron.command('extension-wait',closed=True);deadline=time.monotonic()+10
     while electron.command('composer-value')!='extension fixture' and time.monotonic()<deadline:time.sleep(0.05)
     assert electron.command('composer-value')=='extension fixture';assert not model.requests;electron.command('capture',path=str(output/f'{size}-electron-rejected.png'))
    finally:electron.close()
   print(json.dumps({'size':size,'mode':'reference-only' if reference_only else 'comparison','passed':['real-sdk-model-preflight-rejected','initial-input-cleared','optimistic-user-visible','draft-restored','zero-model-requests']+(['same-as-original'] if reference else []),'workspace':str(work)},ensure_ascii=False),flush=True);return
  if reference:
   model.requests=[];electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(reference_agent),PI_COMPARE_THEME='light'),work)
   try:
    width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);electron.command('prompt',message='extension fixture');electron.command('extension-wait',title='Confirm fixture');assert electron.command('composer-value')=='';electron.command('capture',path=str(output/f'{size}-electron-confirm.png'));electron.command('extension-action',action='collapse');electron.command('capture',path=str(output/f'{size}-electron-collapsed.png'));electron.command('draft-set',text='draft while permission pending');electron.command('extension-action',action='expand',title='Confirm fixture');electron.command('extension-action',action='confirm');electron.command('extension-wait',title='Select fixture');(output/f'{size}-electron-focus.json').write_text(json.dumps(electron.command('extension-style')),encoding='utf8');electron.command('capture',path=str(output/f'{size}-electron-select.png'));electron.command('extension-action',action='collapse');electron.command('capture',path=str(output/f'{size}-electron-select-collapsed.png'));electron.command('extension-action',action='expand',title='Select fixture');electron.command('extension-action',action='choose',index=1);electron.command('extension-wait',title='Input fixture');electron.command('extension-action',action='value',value='输入完成');electron.command('extension-action',action='submit');electron.command('extension-wait',title='Editor fixture');electron.command('capture',path=str(output/f'{size}-electron-editor.png'));resize=electron.command('extension-resize',delta=50);assert resize['after']>=resize['before']+20;electron.command('capture',path=str(output/f'{size}-electron-editor-resized.png'));electron.command('extension-action',action='value',value='第一行\n第二行');electron.command('extension-action',action='submit');electron.command('extension-wait',title='Timeout fixture');electron.command('capture',path=str(output/f'{size}-electron-timeout.png'));electron.command('extension-wait',closed=True);deadline=time.monotonic()+10
    while (not ref_ledger.exists() or len(model.requests)!=1) and time.monotonic()<deadline:time.sleep(0.05)
    verify(ref_ledger);assert len(model.requests)==1;assert electron.command('composer-value')=='draft while permission pending'
    if unknown:assert len(unknown_ledger.read_text(encoding='utf8').splitlines())==(1 if reference_only else 2)
   finally:electron.close()
  print(json.dumps({'size':size,'mode':'reference-only' if reference_only else 'comparison','passed':['real-sdk-four-dialog-methods','initial-input-cleared','optimistic-user-visible','collapsed-composer-editing','select-keyboard','input-enter','editor-control-enter','editor-drag-resize','long-title-and-options','unicode-multiline','server-timeout-closes','no-model-before-responses','one-model-request']+(['unknown-delivery-no-resend'] if unknown else [])+(['fresh-session'] if fresh else [])+(['same-as-original'] if reference else []),'workspace':str(work)},ensure_ascii=False),flush=True)
 finally:server.shutdown();server.server_close()
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda value:Path(value).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/extension-dialog');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');p.add_argument('--reject',action='store_true');p.add_argument('--reference-only',action='store_true');p.add_argument('--unknown',action='store_true');p.add_argument('--fresh',action='store_true');args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.reference or args.reference_only,args.reject,args.reference_only,args.unknown,args.fresh)
