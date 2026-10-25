import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { build } from "esbuild";

const root = fileURLToPath(new URL("../", import.meta.url));
const fixture = `
import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ChatWindow} from './components/ChatWindow';
import {I18nProvider} from './hooks/useI18n';
localStorage.clear();localStorage.setItem('pi-locale','en');
const f=window.fixture={requests:[],sources:[],pending:[],prompts:[],unexpected:[],errors:[],writes:[],mountSequence:0,revision:0,handled:[],running:true};
window.addEventListener('error',e=>f.errors.push(e.message));
window.addEventListener('unhandledrejection',e=>f.errors.push(String(e.reason)));
const nativeScrollTo=Element.prototype.scrollTo,topDescriptor=Object.getOwnPropertyDescriptor(Element.prototype,'scrollTop');
Element.prototype.scrollTo=function(...args){if(this.classList.contains('overflow-y-auto')&&!f.manual)f.writes.push({kind:'scrollTo',args});return nativeScrollTo.apply(this,args);};
Object.defineProperty(Element.prototype,'scrollTop',{...topDescriptor,set(value){if(this.classList.contains('overflow-y-auto')&&!f.manual)f.writes.push({kind:'scrollTop',value});topDescriptor.set.call(this,value);}});
f.wheelEvents=[];document.addEventListener('wheel',e=>f.wheelEvents.push({trusted:e.isTrusted,deltaY:e.deltaY}),{passive:true});
f.user=(label,height=83)=>({role:'user',content:label,timestamp:1,fixtureHeight:height});
f.assistant=(label,height=117)=>({role:'assistant',content:[{type:'text',text:label}],timestamp:2,fixtureHeight:height,api:'openai-responses',provider:'fixture',model:'fixture',stopReason:'stop',usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}});
f.context=(prefix='initial',count=64,hasMore=true)=>({messages:Array.from({length:count},(_,i)=>i%2?f.assistant(prefix+'-'+i,96+(i%5)*19):f.user(prefix+'-'+i,68+(i%3)*21)),entryIds:Array.from({length:count},(_,i)=>prefix+'-'+i),oldestEntryId:prefix==='initial'?'oldest':prefix+'-0',hasMore,thinkingLevel:'off',model:null});
f.seed=f.context();f.branchContext=f.context('branch',64,true);
window.EventSource=class {
  readyState=1;
  constructor(url){if(url!=='/api/agent/fixture/events')throw Error('Unexpected SSE '+url);this.url=url;f.sources.push(this);queueMicrotask(()=>this.emit({type:'connected',isStreaming:f.running}));}
  emit(data){if(this.readyState===1)this.onmessage?.({data:JSON.stringify(data)});}
  close(){this.readyState=2;}
};
window.fetch=async(input,options={})=>{
  const url=String(input),u=new URL(url,'https://fixture.invalid');
  const body=options.body?JSON.parse(options.body):null;
  f.requests.push({url,method:options.method||'GET',body});
  let data;
  if(u.pathname==='/api/sessions/fixture/context'){
    if(u.searchParams.has('before'))return new Promise(resolve=>f.pending.push({url,resolve,done:false}));
    data={context:f.branchContext};
  }else if(u.pathname==='/api/sessions/fixture/state'||(u.pathname==='/api/agent/fixture'&&options.method!=='POST'))data={running:f.running,runtimeActive:true,state:{isStreaming:f.running}};
  else if(u.pathname==='/api/sessions/fixture/questions')data={questions:[]};
  else if(u.pathname==='/api/sessions/fixture')data={sessionId:'fixture',filePath:'fixture',tree:[],leafId:'leaf-a',context:f.seed};
  else if(u.pathname==='/api/models')data={models:{},modelList:[]};
  else if(u.pathname==='/api/agent/fixture'&&options.method==='POST'&&body?.type==='ensure_session')data={success:true,data:{sessionId:'fixture'}};
  else if(u.pathname==='/api/agent/fixture'&&options.method==='POST'&&['get_tools','navigate_tree'].includes(body?.type))data={success:true,data:[]};
  else if(u.pathname==='/api/agent/fixture'&&options.method==='POST'&&body?.type==='prompt')return new Promise(resolve=>f.prompts.push({body,resolve}));
  else {f.unexpected.push({url,body});throw Error('Unexpected fixture request '+url);}
  return Response.json(data);
};
f.resolve=(request,context,status=200)=>{request.done=true;request.resolve(Response.json({context},{status}));};
f.event=event=>f.sources.at(-1).emit(event);
f.emit=message=>f.event({type:'message_end',message});
const session={id:'fixture',name:'Fixture',cwd:'fixture'};
const branch=(_tree,leaf,change)=>{f.leaf=leaf;f.changeBranch=change;};
function Harness(){const [state,setState]=useState({revision:0,searchTarget:null});f.render=next=>setState(s=>({...s,...next}));return <I18nProvider><ChatWindow key={state.revision} session={session} sessionRunning={f.running} newSessionCwd={null} newSessionDraftKey={null} searchTarget={state.searchTarget} onSearchTargetHandled={target=>{f.handled.push(target);setState(s=>({...s,searchTarget:null}));}} onBranchDataChange={branch}/></I18nProvider>;}
createRoot(document.getElementById('root')).render(<Harness/>);
`;

const leaves = {
  MessageView: `import React,{useRef} from 'react';export function MessageView({message,entryId,searchBlock}){const id=useRef(null);if(!id.current)id.current=++window.fixture.mountSequence;const label=typeof message.content==='string'?message.content:message.content?.map(b=>b.text||b.thinking||b.toolName||'').join('|')||message.role;return <article data-fixture-message={label} data-mount={id.current} data-search-target={searchBlock?'true':undefined} style={{height:(message.fixtureHeight||107)+(label.split('\\n').length-1)*185,overflow:'hidden',borderBottom:'1px solid #ddd'}}>{label}</article>;}`,
  ChatInput: `import React,{forwardRef,useImperativeHandle} from 'react';export const ChatInput=forwardRef(function ChatInput(p,ref){useImperativeHandle(ref,()=>({addImages(){},focus(){}}));return <div><textarea aria-label="Fixture composer" style={{height:64,width:'100%',display:'block',resize:'none'}}/><button data-fixture-send disabled={p.isStreaming} onClick={()=>p.onSend(window.fixture.sendText||'sent-prompt')}>Send</button></div>;});`,
  ChatMinimap: `import React from 'react';export function ChatMinimap(p){window.fixture.minimap=p;return <nav style={{width:36,flexShrink:0}}><button data-fixture-directory onClick={()=>p.onJumpToQuestion(window.fixture.directoryTarget||'initial-20')}>Jump</button></nav>;}`,
  ExtensionStatusBar: `export function ExtensionStatusBar(){return null;}`,
  MarkdownBody: `export function MarkdownBody(){return null;}`,
  AnsiText: `export function AnsiText(){return null;}`,
  image: `export default function Image(){return null;}`,
  useKeyboardShortcuts: `export function registerAbortHandler(){return ()=>{};}`,
};

async function checks(windowOnly = false) {
  const f=window.fixture;
  const assert=(ok,message)=>{if(!ok)throw Error(message);};
  const settle=(ms=100)=>new Promise(r=>setTimeout(r,ms));
  const wait=async(fn,label)=>{for(let i=0;i<70;i++){if(fn())return;await settle(40);}throw Error('Timed out: '+label+'; '+JSON.stringify({pending:f.pending.length,unexpected:f.unexpected,errors:f.errors,body:document.body.textContent.slice(0,200)}));};
  const scroller=()=>document.querySelector('.overflow-y-auto');
  const node=label=>[...document.querySelectorAll('[data-fixture-message]')].find(el=>el.dataset.fixtureMessage===label);
  const offset=el=>el.getBoundingClientRect().top-scroller().getBoundingClientRect().top;
  const tail=()=>scroller().scrollHeight-scroller().clientHeight-scroller().scrollTop;
  const scroll=async top=>{f.manual=true;try{scroller().scrollTop=top;}finally{f.manual=false;}await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));await settle(80);};
  const noWrites=label=>assert(f.writes.length===0,label+' script scroll writes '+JSON.stringify(f.writes));
  const reset=async(hasMore=true,count=64,running=true,searchTarget=null)=>{
    f.seed=f.context('initial',count,hasMore);f.branchContext=f.context('branch',64,true);f.running=running;
    f.pending=[];f.prompts=[];f.handled=[];f.directoryTarget=null;f.sendText=null;f.writes=[];
    const sourceCount=f.sources.length;
    f.render({revision:++f.revision,searchTarget});
    await wait(()=>f.sources.length>sourceCount&&node('initial-'+(count-1))&&f.leaf==='leaf-a'&&f.sources.at(-1)?.readyState===1,'reset');
    await settle(200);assert(scroller().clientHeight>400,'Real bounded scroll layout');
    if(!searchTarget)assert(tail()<=2,'Initial tail distance '+tail());
    const initialWrites=f.writes.slice();f.writes=[];return initialWrites;
  };
  const begin=async()=>{const pending=f.pending.find(r=>!r.done&&new URL(r.url,'https://fixture.invalid').searchParams.get('leafId')===f.leaf);if(pending){await scroll(0);return pending;}const n=f.pending.length;await scroll(0);await wait(()=>f.pending.length>n,'native IntersectionObserver history request');return f.pending.at(-1);};
  const results=[];
  const run=async(name,fn)=>{try{results.push({name,ok:true,measurements:await fn()});}catch(e){results.push({name,ok:false,error:e.stack});}};
  f.helpers={assert,settle,wait,scroller,node,offset,tail,scroll,noWrites,reset,begin};
  await wait(()=>node('initial-63')&&f.sources.length,'initial mount');
  if(windowOnly){await reset(false);return [];}

  await run('initial load and session remount jump to bottom once; active search takes priority',async()=>{
    let writes=await reset(false);assert(writes.length===1,'Initial load writes='+JSON.stringify(writes));
    await scroll(scroller().scrollTop-1000);noWrites('Manual scroll');
    writes=await reset(false);assert(writes.length===1&&tail()<=2,'Remount restored an old reading position');
    await reset(false,64,true,{sessionId:'fixture',entryId:'initial-20'});
    await wait(()=>f.handled.length===1,'initial search handled');await settle();
    const target=node('initial-20').closest('[data-entry-id]');
    assert(Math.abs(offset(target)-16)<=2,'Initial search target offset='+offset(target));
    f.event({type:'message_start',message:f.assistant('after-search',470)});await wait(()=>node('after-search'),'stream after search');await settle();noWrites('Stream after initial search');
    return {searchOffset:offset(target),initialWrites:writes.length};
  });
  await run('delayed prepend never compensates coordinates and preserves stable live nodes',async()=>{
    await reset();f.emit(f.assistant('live-before',133));await wait(()=>node('live-before'),'live before');
    const first=node('live-before'),request=await begin();await scroll(scroller().scrollHeight);await scroll(scroller().scrollTop-487);
    f.emit(f.assistant('live-during',91));await wait(()=>node('live-during'),'live during');const second=node('live-during');
    const before=scroller().scrollTop,oldOffset=offset(first);
    f.resolve(request,f.context('older',24,true));await wait(()=>node('older-0'),'older page');await settle();
    noWrites('Delayed prepend');assert(scroller().scrollTop===before,'Prepend changed scrollTop');
    assert(offset(first)>oldOffset+500,'Prepend unexpectedly compensated reading offset');
    assert(node('live-before')===first&&node('live-during')===second,'Live nodes remounted');
    f.emit(f.assistant('live-after',145));await wait(()=>node('live-after'),'live after');noWrites('Append');
    for(const label of ['live-before','live-during','live-after'])assert([...document.querySelectorAll('[data-fixture-message]')].filter(el=>el.dataset.fixtureMessage===label).length===1,'Duplicate '+label);
    return {scrollTop:before,readingOffsetShift:offset(first)-oldOffset};
  });
  await run('history arriving at bottom does not preserve the tail',async()=>{
    await reset();const request=await begin();await scroll(scroller().scrollHeight);const before=scroller().scrollTop;
    f.resolve(request,f.context('tail-older',26,true));await wait(()=>node('tail-older-0'),'tail older');await settle();
    noWrites('Tail prepend');assert(scroller().scrollTop===before&&tail()>500,'Tail was followed');return {tailDistance:tail()};
  });
  await run('branch switch ignores stale history and releases the new branch request lock',async()=>{
    await reset();const old=await begin();await f.changeBranch('leaf-b');await wait(()=>node('branch-63'),'branch context');await settle();
    const current=await begin();f.resolve(old,f.context('stale',12,true));await settle();assert(!node('stale-0'),'Stale branch content');
    f.resolve(current,f.context('branch-older',12,false));await wait(()=>node('branch-older-0'),'new branch history');
    assert(!node('initial-0')&&!node('stale-0'),'Old context survived');noWrites('Branch and history');return {leaf:f.leaf};
  });
  await run('automatic process grouping and manual expansion/collapse do not compensate',async()=>{
    await reset(false);f.emit(f.user('group-user',100));f.emit(f.assistant('group-process-1',570));f.emit(f.assistant('group-process-2',410));
    await wait(()=>node('group-process-2'),'process messages');await scroll(scroller().scrollHeight);
    const agent=f.assistant('group-final',1600);agent.content.unshift({type:'toolCall',id:'fixture-agent-call',toolName:'Agent',arguments:{task:'fixture'}});
    f.emit(agent);await wait(()=>document.querySelector('button[aria-expanded]'),'automatic process group');await settle();
    noWrites('Automatic grouping');const button=document.querySelector('button[aria-expanded]');assert(button.getAttribute('aria-expanded')==='false','Group not collapsed');
    button.click();await wait(()=>node('group-process-2'),'expanded process');await settle();noWrites('Expand');
    button.click();await settle();assert(!node('group-process-2'),'Process stayed rendered');noWrites('Collapse');
    assert(f.pending.length===0,'Grouping requested history');return {historyRequests:f.pending.length};
  });
  await run('failed page retries, terminal empty page stops, and branch pagination recovers',async()=>{
    await reset();const failed=await begin();f.resolve(failed,f.context('unused',0),503);await settle();
    const n=f.pending.length;await scroll(500);await scroll(0);await wait(()=>f.pending.length===n+1,'retry');
    assert(new URL(f.pending.at(-1).url,'https://fixture.invalid').searchParams.get('before')==='oldest','Failure moved cursor');
    f.resolve(f.pending.at(-1),{...f.context('empty',0,false),oldestEntryId:'oldest'});await settle();await scroll(500);await scroll(0);await settle();
    assert(f.pending.length===n+1&&node('initial-0'),'Empty page damaged pagination');
    f.branchContext=f.context('after-empty',64,true);await f.changeBranch('leaf-after-empty');await wait(()=>node('after-empty-63'),'branch after empty');
    const next=await begin();f.resolve(next,f.context('after-empty-older',12,false));await wait(()=>node('after-empty-older-0'),'recovered history');noWrites('Retry and empty page');return {requests:f.pending.length};
  });
  await run('empty metadata page advances to older visible messages without compensation',async()=>{
    await reset();const request=await begin();f.resolve(request,{...f.context('metadata',0,true),oldestEntryId:'metadata-0'});
    await wait(()=>f.pending.length===2,'metadata continuation');const next=f.pending.at(-1);assert(new URL(next.url,'https://fixture.invalid').searchParams.get('before')==='metadata-0','Metadata cursor');
    f.resolve(next,f.context('beyond-metadata',10,false));await wait(()=>node('beyond-metadata-0'),'visible older page');await settle();noWrites('Metadata prepend');return {requests:f.pending.length};
  });
  await run('directory shares pending history and continues across pages',async()=>{
    await reset();const request=await begin();await scroll(900);f.directoryTarget='deep-4';document.querySelector('[data-fixture-directory]').click();await settle();assert(f.pending.length===1,'Duplicate directory request');
    f.resolve(request,f.context('middle',12,true));await wait(()=>f.pending.length===2,'deep page request');f.resolve(f.pending.at(-1),f.context('deep',10,false));
    await wait(()=>node('deep-4'),'deep directory target');await settle();const target=node('deep-4').closest('[data-entry-id]');assert(Math.abs(offset(target)-16)<=2,'Directory offset='+offset(target));assert(f.writes.length===1,'Directory should navigate once');return {offset:offset(target),requests:f.pending.length};
  });
  for(const navigation of ['search','directory'])await run(navigation+' navigates once; later prepend does not repair its reading offset',async()=>{
    await reset();const request=await begin();await scroll(830);
    if(navigation==='search')f.render({searchTarget:{sessionId:'fixture',entryId:'initial-40'}});else document.querySelector('[data-fixture-directory]').click();
    if(navigation==='search')await wait(()=>f.handled.length===1,'search handled');await settle();
    const target=node(navigation==='search'?'initial-40':'initial-20').closest('[data-entry-id]');assert(Math.abs(offset(target)-16)<=2,'Navigation target offset='+offset(target));assert(f.writes.length===1,'Navigation writes='+f.writes.length);f.writes=[];
    const top=scroller().scrollTop;f.resolve(request,f.context('navigation-older',20,true));await wait(()=>node('navigation-older-0'),'navigation prepend');await settle();noWrites('Post-navigation prepend');assert(scroller().scrollTop===top&&offset(target)>500,'Prepend compensated target');return {offset:offset(target),scrollTop:top};
  });
  await run('stream start, updates and completion never follow, including after manual return to bottom',async()=>{
    await reset(false);const before=scroller().scrollTop;
    f.event({type:'message_start',message:f.assistant('stream',270)});await wait(()=>node('stream'),'stream start');await settle();noWrites('Stream start');assert(scroller().scrollTop===before&&tail()>100,'Stream followed');
    for(const atBottom of [false,true]){
      await scroll(atBottom?scroller().scrollHeight:scroller().scrollTop-650);const top=scroller().scrollTop;
      f.event({type:'message_update',assistantMessageEvent:{type:'text_delta',contentIndex:0,delta:'\nline'}});await settle();noWrites('Stream update');assert(scroller().scrollTop===top,'Stream moved viewport');
    }
    f.emit(f.assistant('stream\nline\nline',270));await settle();f.running=false;f.event({type:'agent_end'});f.event({type:'agent_settled'});await settle();noWrites('Completion');return {tailDistance:tail()};
  });
  for(const count of [2,64])await run((count===2?'short':'long')+' session send aligns once with fixed spacer through stream, finish and resize',async()=>{
    await reset(false,count,false);const send=document.querySelector('[data-fixture-send]');assert(!send.disabled,'Composer unexpectedly busy');send.click();
    await wait(()=>node('sent-prompt')&&f.prompts.length===1,'prompt dispatched');await settle();
    const prompt=node('sent-prompt').closest('[data-entry-id], [data-scroll-key]');assert(prompt,'Prompt wrapper');
    assert(f.writes.length===1,'Send positioning writes='+JSON.stringify(f.writes));assert(Math.abs(offset(prompt)-16)<=2,'Send prompt offset='+offset(prompt));
    const spacer=prompt.parentElement.lastElementChild,height=spacer.style.height;assert(parseFloat(height)>0,'Short response needs send spacer');f.writes=[];
    const top=scroller().scrollTop;f.running=true;f.event({type:'agent_start'});f.event({type:'message_start',message:f.assistant('sent-response',170)});await wait(()=>node('sent-response'),'response starts');
    f.event({type:'message_update',assistantMessageEvent:{type:'text_delta',contentIndex:0,delta:'\nresponse grows\nmore'}});await settle();noWrites('Send stream');assert(scroller().scrollTop===top,'Send stream followed');assert(spacer.style.height===height,'Spacer changed during stream');
    await scroll(Math.max(0,top-70));const manualTop=scroller().scrollTop;
    f.seed={...f.seed,messages:[...f.seed.messages,f.user('sent-prompt',107),f.assistant('sent-response\nresponse grows\nmore',170)],entryIds:[...f.seed.entryIds,'sent-id','response-id']};
    f.emit(f.seed.messages.at(-1));f.running=false;f.event({type:'agent_end'});f.event({type:'prompt_done'});f.event({type:'agent_settled'});f.prompts.at(-1).resolve(Response.json({success:true}));await settle(220);
    noWrites('Send completion');assert(scroller().scrollTop===manualTop,'Completion moved reading position');assert(spacer.isConnected&&spacer.style.height===height,'Completion removed or changed spacer');
    scroller().style.maxHeight='420px';window.dispatchEvent(new Event('resize'));await settle();noWrites('Resize');assert(spacer.style.height===height,'Resize changed spacer');scroller().style.maxHeight='';await settle();
    await wait(()=>!document.querySelector('[data-fixture-send]').disabled,'composer idle');f.sendText='second-prompt';document.querySelector('[data-fixture-send]').click();await wait(()=>node('second-prompt')&&f.prompts.length===2,'second prompt');await settle();assert(f.writes.length===1,'Second send must position once');const second=node('second-prompt').closest('[data-entry-id], [data-scroll-key]');assert(Math.abs(offset(second)-16)<=2,'Second send offset='+offset(second));
    return {firstSpacerHeight:height,secondSpacerHeight:spacer.style.height,secondOffset:offset(second)};
  });
  await run('blur, background stream, resize and focus never restore coordinates or selection',async()=>{
    await reset(false);const composer=document.querySelector('textarea');composer.focus();composer.value='keep selection';composer.setSelectionRange(2,6);
    window.dispatchEvent(new Event('blur'));await scroll(scroller().scrollTop-1200);scroller().style.maxHeight='420px';const top=scroller().scrollTop;
    f.emit(f.assistant('background',460));await wait(()=>node('background'),'background message');window.dispatchEvent(new Event('focus'));await settle(180);
    noWrites('Window return');assert(scroller().scrollTop===top,'Window return restored coordinates');assert(document.activeElement===composer&&composer.selectionStart===2&&composer.selectionEnd===6,'Window return changed selection');scroller().style.maxHeight='';return {scrollTop:top,tailDistance:tail()};
  });
  f.results=results;return results;
}

async function prepareWheel() {
  const f=window.fixture,h=f.helpers;await h.reset(false);await h.scroll(h.scroller().scrollHeight);f.wheelEvents=[];f.wheelBefore=h.scroller().scrollTop;
  const r=h.scroller().getBoundingClientRect();return {x:Math.round(r.left+200),y:Math.round(r.top+200)};
}
async function checkWheel() {
  const f=window.fixture,h=f.helpers;await h.wait(()=>h.scroller().scrollTop<f.wheelBefore-20,'Electron mouseWheel scroll');await h.settle(250);
  h.assert(f.wheelEvents.some(e=>e.trusted&&e.deltaY<0),'No trusted Chromium wheel event');const moved=h.scroller().scrollTop-f.wheelBefore;
  f.event({type:'message_start',message:f.assistant('wheel-stream',450)});await h.wait(()=>h.node('wheel-stream'),'wheel stream');await h.settle();h.noWrites('Wheel stream');
  await h.scroll(h.scroller().scrollHeight);const top=h.scroller().scrollTop;f.event({type:'message_update',assistantMessageEvent:{type:'text_delta',contentIndex:0,delta:'\nmore\nlines'}});await h.settle();h.noWrites('Wheel bottom stream');h.assert(h.scroller().scrollTop===top&&h.tail()>200,'Manual bottom reattached follow');return {moved,tailDistance:h.tail(),events:f.wheelEvents};
}

const css = `*{box-sizing:border-box}html,body,#root{height:100%;margin:0}body{font:14px Arial;color:#222}button{font:inherit}.flex{display:flex}.flex-col{flex-direction:column}.h-full{height:100%}.min-h-0{min-height:0}.min-w-0{min-width:0}.flex-1{flex:1 1 0%}.shrink-0{flex-shrink:0}.relative{position:relative}.overflow-hidden{overflow:hidden}.overflow-x-hidden{overflow-x:hidden}.overflow-y-auto{overflow-y:auto}.pt-4{padding-top:16px}.py-3{padding-top:12px;padding-bottom:12px}.text-center{text-align:center}`;

test('isolated Electron: real ChatWindow one-shot positioning without runtime scroll writes', {timeout:120000}, async(t)=>{
  const dir=await mkdtemp(join(tmpdir(),'pi-chat-scroll-test-'));let child;
  try {
    const inputs=['components/ChatWindow.tsx','hooks/useAgentSession.ts','lib/chat-viewport.ts','lib/chat-lazy-load.ts'];
    const versions=async()=>Object.fromEntries(await Promise.all(inputs.map(async path=>[path,createHash('sha256').update(await readFile(join(root,path))).digest('hex')])));
    const inputVersions=await versions();
    const bundle=await build({stdin:{contents:fixture,resolveDir:root,loader:'tsx'},bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',alias:{'@':root},define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'chat-leaves-only',setup(builder){
      builder.onResolve({filter:/(?:^|\/)(MessageView|ChatInput|ChatMinimap|ExtensionStatusBar|MarkdownBody|AnsiText|useKeyboardShortcuts)$|^next\/image$/},args=>({path:args.path==='next/image'?'image':args.path.split('/').at(-1),namespace:'chat-leaf'}));
      builder.onLoad({filter:/.*/,namespace:'chat-leaf'},args=>({contents:leaves[args.path],loader:'tsx',resolveDir:root}));
    }}]});
    assert.deepEqual(await versions(),inputVersions,'Production sources changed during bundling; rerun this isolated test');
    await writeFile(join(dir,'fixture.js'),bundle.outputFiles[0].text);
    await writeFile(join(dir,'index.html'),`<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' 'unsafe-eval'; style-src 'unsafe-inline'; connect-src 'none'"><style>${css}</style><div id="root"></div><script src="./fixture.js"></script>`);
    const runner=`const {app,BrowserWindow}=require('electron');
app.setPath('userData',${JSON.stringify(join(dir,'user-data'))});app.setPath('sessionData',${JSON.stringify(join(dir,'session-data'))});app.disableHardwareAcceleration();app.on('window-all-closed',()=>{});
let win,other;app.whenReady().then(async()=>{try{
win=new BrowserWindow({width:1000,height:760,show:false,webPreferences:{contextIsolation:true,backgroundThrottling:false,offscreen:true}});win.webContents.setFrameRate(60);
const network=[];win.webContents.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},(details,callback)=>{network.push(details.url);callback({cancel:true});});
await win.loadFile(${JSON.stringify(join(dir,'index.html'))});const results=await win.webContents.executeJavaScript('('+${JSON.stringify(checks.toString())}+')()');
try{const point=await win.webContents.executeJavaScript('('+${JSON.stringify(prepareWheel.toString())}+')()');win.webContents.focus();win.webContents.sendInputEvent({type:'mouseMove',...point});win.webContents.sendInputEvent({type:'mouseWheel',...point,deltaX:0,deltaY:240,canScroll:true});const measurements=await win.webContents.executeJavaScript('('+${JSON.stringify(checkWheel.toString())}+')()');results.push({name:'trusted Electron wheel remains manual; bottom does not reattach',ok:true,measurements});}catch(e){results.push({name:'trusted Electron wheel remains manual; bottom does not reattach',ok:false,error:e.stack});}
if(process.env.PI_CHAT_SCROLL_WINDOWS==='1')try{
win.destroy();win=new BrowserWindow({width:1000,height:760,show:true,webPreferences:{contextIsolation:true,backgroundThrottling:false}});await win.loadFile(${JSON.stringify(join(dir,'index.html'))});await win.webContents.executeJavaScript('('+${JSON.stringify(checks.toString())}+')(true)');win.focus();await win.webContents.executeJavaScript("fixture.helpers.wait(()=>document.hasFocus(),'main window focused')");
other=new BrowserWindow({width:360,height:240,show:false,webPreferences:{contextIsolation:true,backgroundThrottling:false}});await other.loadURL('about:blank');
await win.webContents.executeJavaScript("(async()=>{const h=fixture.helpers;await h.scroll(h.scroller().scrollTop-1600);const c=document.querySelector('textarea');c.focus();c.value='unchanged';c.setSelectionRange(1,4);})()");other.show();other.focus();await win.webContents.executeJavaScript("fixture.helpers.wait(()=>!document.hasFocus(),'main window blurred')");
await win.webContents.executeJavaScript("(async()=>{const h=fixture.helpers;await h.scroll(h.scroller().scrollTop-800);fixture.backgroundTop=h.scroller().scrollTop;fixture.emit(fixture.assistant('two-window-update',380));await h.wait(()=>h.node('two-window-update'),'background append');})()");win.focus();
const measurements=await win.webContents.executeJavaScript("(async()=>{const h=fixture.helpers;await h.wait(()=>document.hasFocus(),'main window returned');await h.settle(200);const c=document.querySelector('textarea');h.assert(document.activeElement===c&&c.selectionStart===1&&c.selectionEnd===4,'Window switch changed selection');h.noWrites('Two windows');h.assert(h.scroller().scrollTop===fixture.backgroundTop,'Two windows restored coordinates');return {scrollTop:h.scroller().scrollTop};})()");results.push({name:'two visible Electron windows do not restore viewport',ok:true,measurements});
}catch(e){results.push({name:'two visible Electron windows return',ok:false,error:e.stack});}
else results.push({name:'two visible Electron windows return',skipped:true,reason:'Requires PI_CHAT_SCROLL_WINDOWS=1 and an interactive Windows desktop.'});
const isolation=await win.webContents.executeJavaScript('({unexpected:fixture.unexpected,errors:fixture.errors,requests:fixture.requests.length})');console.log('CHAT_SCROLL_RESULTS '+JSON.stringify({results,isolation,network,inputVersions:${JSON.stringify(inputVersions)}}));if(results.some(r=>!r.ok&&!r.skipped)||isolation.unexpected.length||isolation.errors.length||network.length)process.exitCode=1;
}catch(e){console.error(e.stack);process.exitCode=1;}finally{other?.destroy();win?.destroy();app.exit(process.exitCode||0);}});`;
    await writeFile(join(dir,'runner.cjs'),runner);
    const require=createRequire(import.meta.url),env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
    const result=await new Promise((resolve,reject)=>{
      child=spawn(require('electron'),[join(dir,'runner.cjs')],{env,windowsHide:true});let output='';
      const timer=setTimeout(()=>{child.kill();reject(Error('Electron fixture timed out\n'+output));},110000);
      child.stdout.on('data',data=>output+=data);child.stderr.on('data',data=>output+=data);
      child.on('error',error=>{clearTimeout(timer);reject(error);});child.on('close',code=>{clearTimeout(timer);resolve({code,output});});
    });
    console.log(result.output);assert.equal(result.code,0,result.output);assert.match(result.output,/CHAT_SCROLL_RESULTS/);
    const report=JSON.parse(result.output.match(/CHAT_SCROLL_RESULTS (.*)/)[1]);for(const entry of report.results.filter(r=>r.skipped))await t.test(entry.name,{skip:entry.reason},()=>{});
  }finally{if(child&&child.exitCode===null)child.kill();await rm(dir,{recursive:true,force:true,maxRetries:8,retryDelay:150});}
});
