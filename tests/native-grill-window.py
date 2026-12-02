import argparse,ctypes,http.server,importlib.util,json,os,shutil,subprocess,tempfile,threading,time,uuid
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('grill_helpers',ROOT/'tests/native-status-window.py');helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers);resources=helpers.resources
SUPPLEMENT=' 保留全文 中文🙂\n第二行补充 '
REMOTE='Other window 中文'
FINAL_TEXT='最终补充 中文🙂'
QUESTION='Grill scope 中文'

def wait_for(test,timeout=15):
 end=time.monotonic()+timeout
 while not test():
  if time.monotonic()>end:raise AssertionError('Fixture state timed out')
  time.sleep(.08)
def run(binary,output,size,reference):
 work=Path(tempfile.mkdtemp(prefix='pi-native-grill-'));project,agent,home=work/'中文项目',work/'agent',work/'home'
 for path in [project,home/'roaming',home/'local']:path.mkdir(parents=True,exist_ok=True)
 model=resources.helpers.MockModel;model.requests=[];server=http.server.ThreadingHTTPServer(('127.0.0.1',0),model);threading.Thread(target=server.serve_forever,daemon=True).start();sid=resources.helpers.fixture(agent,project,server.server_port,history=True);ledger=work/'grill.jsonl'
 extension=agent/'extensions/grill-fixture.ts';extension.parent.mkdir(exist_ok=True)
 extension.write_text(r'''import {appendFileSync} from 'node:fs';
let resumeAttempts=0;const ledger=%s;const task='fixture-grill-task',revision='fixture-revision';
export default function(pi){
 const base={kind:'pi-grill-me',version:1,sessionId:task,revision,interaction:'inline-v1',stages:[{id:'scope',title:'使用范围',status:'active'},{id:'plan',title:'实施方案',status:'pending'}],stageId:'scope',taskTitle:'Local fixture task 中文'};
 const answers=[{kind:'answer',option:'Local only',label:'Local only（推荐）'},{kind:'answer',option:'Shared 中文',label:'Shared 中文'}];const pause={kind:'pause',option:'Pause fixture',label:'暂停问答'};
 const ask=async(ctx,screen,extra)=>{const grill={...base,screen,...extra};const value=await ctx.ui.select('Grill fixture title',grill.actions.map(a=>a.option),{grill});appendFileSync(ledger,JSON.stringify({screen,questionId:grill.questionId,value})+'\n');return value;};
 const later=ctx=>ask(ctx,'question',{questionId:'later',heading:'Grill paused question',body:'Restore the same draft after pausing.',actions:[...answers,pause]});
 pi.on('session_start',(_event,ctx)=>{const runtime=[...globalThis.__piSessions.values()].find(value=>value.sessionId===ctx.sessionManager.getSessionId());if(!runtime)throw Error('Fixture runtime missing');const send=runtime.send.bind(runtime);runtime.send=async command=>{if(command.type==='prompt'&&command.message===`/grill-resume ${task} ${revision}`){if(++resumeAttempts===1)throw Error('Isolated task retry');ctx.ui.setStatus('pi-grill-me/task',JSON.stringify({kind:'pi-grill-me/task',version:1,sessionId:task,revision,status:'open',title:'Local paused task 中文'}));await later(ctx);ctx.ui.setStatus('pi-grill-me/task',undefined);return {accepted:true};}return send(command);};});
 pi.on('before_agent_start',async(event,ctx)=>{if(!event.prompt?.includes('grill fixture'))return;
 await ask(ctx,'question',{questionId:'scope',heading:'Grill scope 中文',body:'Full requirement HEAD <b>literal</b> 中文🙂\n'+Array.from({length:55},(_,i)=>'Requirement line '+i+' keeps every word.').join('\n'),actions:[...answers,pause]});
 const sections=[{title:'当前需求',body:'Preserve literal <script>text</script> 中文.'},{title:'累计问答',body:'First question answered.'}];
 await ask(ctx,'stage-review',{sections,body:sections.map(s=>s.title+'：\n'+s.body).join('\n\n'),actions:[{kind:'confirm',option:'Approve stage'},pause,{kind:'edit',option:'Edit scope',label:'修改使用范围',targetId:'scope'}]});
 await ask(ctx,'final-review',{body:'当前需求：\nKeep all original text.\n\n完整边界：\nLocal fixture only.',actions:[{kind:'confirm',option:'Approve final'},pause]});
 await later(ctx);ctx.ui.setStatus('pi-grill-me/task',JSON.stringify({kind:'pi-grill-me/task',version:1,sessionId:task,revision,status:'paused',title:'Local paused task 中文'}));
 });}
'''%json.dumps(str(ledger)),encoding='utf8')
 (agent/'native-ui.json').write_text(json.dumps({'version':1,'theme':'light','locale':'zh-CN','soundEnabled':False}),encoding='utf8');ref_agent=work/'reference-agent';shutil.copytree(agent,ref_agent);ref_ledger=work/'reference-grill.jsonl';path=ref_agent/'extensions/grill-fixture.ts';path.write_text(path.read_text(encoding='utf8').replace(json.dumps(str(ledger)),json.dumps(str(ref_ledger))),encoding='utf8')
 env=dict(os.environ)
 for key in list(env):
  if key.upper().startswith(('PI_','XDG_','WEBVIEW2_')) or any(word in key.upper() for word in ['API_KEY','TOKEN','SECRET','PASSWORD','CREDENTIAL','ELECTRON_RUN_AS_NODE']):env.pop(key,None)
 env.pop('NODE_PATH',None);env.pop('NODE_OPTIONS',None);env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(home/'roaming'),LOCALAPPDATA=str(home/'local'),PI_CODING_AGENT_DIR=str(agent),PI_OFFLINE='1',PI_TELEMETRY='0',PI_NATIVE_CWD=str(project),PI_NATIVE_SESSION=sid)
 launch=binary
 if binary in [ROOT/'native/target/debug/rust-pi.exe',ROOT/'native/target/release/rust-pi.exe']:
  env.update(PI_NATIVE_ROOT=str(ROOT),PI_NATIVE_NODE=subprocess.check_output(['where.exe','node'],text=True).splitlines()[0]);launch=work/'rust-pi.exe';shutil.copy2(binary,launch)
  for dll in binary.parent.glob('*.dll'):shutil.copy2(dll,launch.parent/dll.name)
 def rows(path):return [json.loads(line) for line in path.read_text(encoding='utf8').splitlines()] if path.exists() else []
 def stored(agent,text):
  try:return any(row['draft']['text']==text for row in json.loads((agent/'grill-drafts-v2.json').read_text(encoding='utf8')))
  except (FileNotFoundError,json.JSONDecodeError):return False
 def alter_remote(agent):
  path=agent/'grill-drafts-v2.json';data=json.loads(path.read_text(encoding='utf8'));row=data[0];row.update(stamp=str(uuid.uuid4()),clientId='other-window',editSeq=99);row['draft']={'text':REMOTE,'option':'Local only'};path.write_text(json.dumps(data),encoding='utf8')
 def check_ledger(path):
  values=rows(path);assert len(values)==5,values
  decoded=[json.loads(row['value'].removeprefix('pi-grill-response:')) if row.get('value','').startswith('pi-grill-response:') else row.get('value') for row in values]
  assert decoded[0]['intent']=='answer' and decoded[0]['option']=='Shared 中文' and decoded[0]['text']==FINAL_TEXT,decoded
  assert decoded[1]['intent']=='feedback' and decoded[1]['text']=='调整边界 中文',decoded
  assert decoded[2]=='Approve final' and decoded[3]['intent']=='pause' and decoded[4]['intent']=='cancel',decoded
  return decoded
 user=ctypes.windll.user32;user.SetThreadDpiAwarenessContext(ctypes.c_void_p(-4))
 def key(vk,shift=False):
  if shift:user.keybd_event(0x10,0,0,0)
  user.keybd_event(vk,0,0,0);time.sleep(.04);user.keybd_event(vk,0,2,0)
  if shift:user.keybd_event(0x10,0,2,0)
  time.sleep(.2)
 try:
  with (output/f'{size}-grill.log').open('w',encoding='utf8') as log:
   process=subprocess.Popen([str(launch),'--size',size],cwd=project,env=env,stdout=log,stderr=subprocess.STDOUT);ui=helpers.NativeUi(process)
   def capture(step):resources.helpers.capture_native(process,output/f'{size}-{step}.png');print(json.dumps({'size':size,'step':step}),flush=True)
   def scroll_bottom():
    x,y,w,h=ui.command(name=QUESTION,role='Group')['rect'];user.SetCursorPos(int(x+min(70,w/2)),int(y+h/2));time.sleep(.12)
    for _ in range(12):user.mouse_event(0x0800,0,0,ctypes.c_ulong(-600).value,0);time.sleep(.08)
    time.sleep(.3)
   def edit(value):ui.command('value',role='Edit',name='或者，写下你的想法',value=value)
   def click(name,role='Button',**kw):return ui.command('invoke',name=name,role=role,enabled=True,**kw)
   try:
    ui.command(contains='Memory comparison history 159');ui.command('value',role='Edit',value='grill fixture');click('发送');ui.command(name=QUESTION,role='Window');capture('question');assert not model.requests
    body=ui.command(contains='Full requirement HEAD',role='Text');before=body['rect'];x,y,w,h=ui.command(name=QUESTION,role='Group')['rect'];user.SetCursorPos(int(x+min(70,w/2)),int(y+h/2));time.sleep(.12);user.mouse_event(0x0800,0,0,ctypes.c_ulong(-1200).value,0);time.sleep(.45);after=ui.command(contains='Full requirement HEAD',role='Text')['rect'];assert after[1]<before[1]-40;scroll_bottom();capture('long-body-scrolled')
    click('○ Local only（推荐）',role='RadioButton');edit(SUPPLEMENT);wait_for(lambda:stored(agent,SUPPLEMENT));click('新建会话');time.sleep(.3);ui.command('invoke',contains='Memory comparison history 0',role='Button',enabled=True);ui.command(name=QUESTION,role='Window');scroll_bottom();ui.command('query',role='Edit',name='或者，写下你的想法',expectedValue=SUPPLEMENT);capture('session-draft-restored')
    alter_remote(agent);edit('Unsaved local 中文');ui.command(contains='其他窗口',role='Text');ui.command('query',role='Edit',name='或者，写下你的想法',expectedValue='Unsaved local 中文');assert not rows(ledger);capture('draft-conflict');click('加载其他窗口草稿');ui.command('query',role='Edit',name='或者，写下你的想法',expectedValue=REMOTE)
    path=agent/'grill-drafts-v2.json';saved=path.read_bytes();path.write_text('{invalid fixture',encoding='utf8');edit(FINAL_TEXT);ui.command(contains='草稿保存失败',role='Text');assert not rows(ledger);capture('draft-save-failed');path.write_bytes(saved);click('重试保存');wait_for(lambda:stored(agent,FINAL_TEXT));click('○ Shared 中文',role='RadioButton');click('下一步')
    ui.command(name='阶段回顾',role='Window');ui.command('value',role='Edit',name='需要调整？直接补充',value='调整边界 中文');ui.command(name='提交调整',role='Button',enabled=True);assert not ui.command('snapshot',role='Button',pattern='^确认并继续$')['items'];capture('review-feedback');click('提交调整')
    ui.command(name='确认方案',role='Window');ui.command('focus',name='确认并继续',role='Button');key(0x0D);assert len(rows(ledger))==2;capture('final-explicit-confirm');click('确认并继续')
    ui.command(name='Grill paused question',role='Window');edit('Paused draft 中文');wait_for(lambda:stored(agent,'Paused draft 中文'));click('暂停问答');ui.command(contains='Rune memory fixture response');assert len(model.requests)==1;ui.command(name='继续任务',role='Button',enabled=True);capture('paused-task');click('继续任务');ui.command(contains='操作失败，请重试。',role='Text');capture('paused-task-retry');click('继续任务');ui.command(name='Grill paused question',role='Window');ui.command('query',role='Edit',name='或者，写下你的想法',expectedValue='Paused draft 中文');capture('resumed-draft')
    click('结束任务');ui.command(contains='确定结束这项任务？',role='Text');click('保留任务');assert len(rows(ledger))==4;click('结束任务');click('结束任务');wait_for(lambda:len(rows(ledger))==5);check_ledger(ledger);assert len(model.requests)==1;capture('completed')
   except Exception:
    if process.poll() is None:capture('failure')
    print('Retained fixture: '+str(work),flush=True);raise
   finally:ui.close();resources.helpers.close_window(process)
  if reference:
   model.requests=[];electron=resources.helpers.Electron(dict(env,PI_CODING_AGENT_DIR=str(ref_agent),PI_COMPARE_THEME='light'),work)
   try:
    width,height=map(int,size.split('x'));electron.command('resize',width=width,height=height);electron.command('prompt',message='grill fixture');electron.command('extension-wait',title=QUESTION);electron.command('capture',path=str(output/f'{size}-electron-question.png'));state=electron.command('grill',scroll=1000);assert state['scrollTop']>40 and 'literal' in state['text'];assert not model.requests
    electron.command('grill',action='choose',index=0);electron.command('grill',action='value',value=SUPPLEMENT);wait_for(lambda:stored(ref_agent,SUPPLEMENT));electron.command('chat-new');electron.command('session-activity',name='Memory comparison history 0',state='running',activate=True);electron.command('extension-wait',title=QUESTION);assert electron.command('grill')['value']==SUPPLEMENT;electron.command('capture',path=str(output/f'{size}-electron-restored.png'))
    alter_remote(ref_agent);electron.command('grill',action='value',value='Unsaved local 中文');wait_for(lambda:'其他窗口' in electron.command('grill')['text']);assert not rows(ref_ledger);electron.command('grill',action='label',label='加载其他窗口草稿');wait_for(lambda:electron.command('grill')['value']==REMOTE)
    path=ref_agent/'grill-drafts-v2.json';saved=path.read_bytes();path.write_text('{invalid fixture',encoding='utf8');electron.command('grill',action='value',value=FINAL_TEXT);wait_for(lambda:'草稿保存失败' in electron.command('grill')['text']);assert not rows(ref_ledger);path.write_bytes(saved);electron.command('grill',action='label',label='重试保存');wait_for(lambda:stored(ref_agent,FINAL_TEXT));electron.command('grill',action='choose',index=1);electron.command('grill',action='next')
    electron.command('extension-wait',title='阶段回顾');state=electron.command('grill',action='value',value='调整边界 中文');assert not any(button['text']=='确认并继续' for button in state['buttons']);electron.command('capture',path=str(output/f'{size}-electron-feedback.png'));electron.command('grill',action='feedback');electron.command('extension-wait',title='确认方案');electron.command('grill',key='Enter');assert len(rows(ref_ledger))==2;electron.command('grill',action='confirm')
    electron.command('extension-wait',title='Grill paused question');electron.command('grill',action='value',value='Paused draft 中文');wait_for(lambda:stored(ref_agent,'Paused draft 中文'));electron.command('grill',action='pause');electron.command('agent-idle');assert len(model.requests)==1;electron.command('capture',path=str(output/f'{size}-electron-paused.png'));electron.command('grill',action='label',label='继续任务');wait_for(lambda:'操作失败，请重试。' in electron.command('grill')['text']);electron.command('grill',action='label',label='继续任务');electron.command('extension-wait',title='Grill paused question');assert electron.command('grill')['value']=='Paused draft 中文';electron.command('grill',action='end');electron.command('grill',action='label',label='保留任务');assert len(rows(ref_ledger))==4;electron.command('grill',action='end');electron.command('grill',action='confirm-end');wait_for(lambda:len(rows(ref_ledger))==5);assert check_ledger(ref_ledger)==check_ledger(ledger);assert len(model.requests)==1
   finally:electron.close()
  print(json.dumps({'size':size,'passed':['real-sdk-grill-protocol','long-plain-body-scroll','selection-and-supplement','cross-session-draft','explicit-conflict-load','failed-save-keeps-local','retry-before-submit','review-feedback-hides-approve','enter-does-not-approve','pause-keeps-draft','paused-task-resume','end-two-confirmations','zero-model-before-answer','one-model-request']+(['same-as-original'] if reference else []),'workspace':str(work)},ensure_ascii=False),flush=True)
 finally:server.shutdown();server.server_close()
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--native-exe',type=lambda value:Path(value).resolve(),default=ROOT/'native/target/debug/rust-pi.exe');p.add_argument('--output',type=lambda value:Path(value).resolve(),default=ROOT/'artifacts/native-validation/grill');p.add_argument('--size',default='900x650');p.add_argument('--reference',action='store_true');args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True);run(args.native_exe,args.output,args.size,args.reference)
