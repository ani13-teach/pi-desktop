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
const f=window.fixture={requests:[],sources:[],pending:[],unexpected:[],errors:[],mountSequence:0,revision:0,handled:[]};
window.addEventListener('error',e=>f.errors.push(e.message));
window.addEventListener('unhandledrejection',e=>f.errors.push(String(e.reason)));
f.wheelEvents=[];document.addEventListener('wheel',e=>f.wheelEvents.push({trusted:e.isTrusted,deltaY:e.deltaY}),{passive:true});
f.user=(label,height=83)=>({role:'user',content:label,timestamp:1,fixtureHeight:height});
f.assistant=(label,height=117)=>({role:'assistant',content:[{type:'text',text:label}],timestamp:2,fixtureHeight:height,api:'openai-responses',provider:'fixture',model:'fixture',stopReason:'stop',usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}});
f.context=(prefix='initial',count=64,hasMore=true)=>({messages:Array.from({length:count},(_,i)=>i%2?f.assistant(prefix+'-'+i,96+(i%5)*19):f.user(prefix+'-'+i,68+(i%3)*21)),entryIds:Array.from({length:count},(_,i)=>prefix+'-'+i),oldestEntryId:prefix==='initial'?'oldest':prefix+'-0',hasMore,thinkingLevel:'off',model:null});
f.seed=f.context();f.branchContext=f.context('branch',64,true);
window.EventSource=class {
  readyState=1;
  constructor(url){if(url!=='/api/agent/fixture/events')throw Error('Unexpected SSE '+url);this.url=url;f.sources.push(this);queueMicrotask(()=>this.emit({type:'connected',isStreaming:true}));}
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
  }else if(u.pathname==='/api/sessions/fixture/state'||(u.pathname==='/api/agent/fixture'&&options.method!=='POST'))data={running:true,runtimeActive:true,state:{isStreaming:true}};
  else if(u.pathname==='/api/sessions/fixture/questions')data={questions:[]};
  else if(u.pathname==='/api/sessions/fixture')data={sessionId:'fixture',filePath:'fixture',tree:[],leafId:'leaf-a',context:f.seed};
  else if(u.pathname==='/api/models')data={models:{},modelList:[]};
  else if(u.pathname==='/api/agent/fixture'&&options.method==='POST'&&['get_tools','navigate_tree'].includes(body?.type))data={success:true,data:[]};
  else {f.unexpected.push({url,body});throw Error('Unexpected fixture request '+url);}
  return Response.json(data);
};
f.resolve=(request,context,status=200)=>{request.done=true;request.resolve(Response.json({context},{status}));};
f.emit=message=>f.sources.at(-1).emit({type:'message_end',message});
const session={id:'fixture',name:'Fixture',cwd:'fixture'};
const branch=(_tree,leaf,change)=>{f.leaf=leaf;f.changeBranch=change;};
function Harness(){const [state,setState]=useState({revision:0,searchTarget:null});f.render=next=>setState(s=>({...s,...next}));return <I18nProvider><ChatWindow key={state.revision} session={session} sessionRunning newSessionCwd={null} newSessionDraftKey={null} searchTarget={state.searchTarget} onSearchTargetHandled={target=>{f.handled.push(target);setState(s=>({...s,searchTarget:null}));}} onBranchDataChange={branch}/></I18nProvider>;}
createRoot(document.getElementById('root')).render(<Harness/>);
`;

const leaves = {
  MessageView: `import React,{useRef} from 'react';export function MessageView({message,entryId,searchBlock}){const id=useRef(null);if(!id.current)id.current=++window.fixture.mountSequence;const label=typeof message.content==='string'?message.content:message.content?.map(b=>b.text||b.thinking||b.toolName||'').join('|')||message.role;return <article data-fixture-message={label} data-mount={id.current} data-search-target={searchBlock?'true':undefined} style={{height:(message.fixtureHeight||107)+(label.split('\\n').length-1)*185,overflow:'hidden',borderBottom:'1px solid #ddd'}}>{label}</article>;}`,
  ChatInput: `import React,{forwardRef,useImperativeHandle} from 'react';export const ChatInput=forwardRef(function ChatInput(p,ref){useImperativeHandle(ref,()=>({addImages(){},focus(){}}));return <textarea aria-label="Fixture composer" style={{height:64,width:'100%',display:'block',resize:'none'}}/>;});`,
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
  const scroll=async top=>{const el=scroller(),before=el.scrollTop;let observed;const event=new Promise(resolve=>{observed=()=>{el.removeEventListener('scroll',observed);queueMicrotask(resolve);};el.addEventListener('scroll',observed,{once:true});});el.scrollTop=top;if(Math.abs(el.scrollTop-before)>0.5){await Promise.race([event,settle(500).then(()=>{throw Error('Native scroll event missing');})]);}el.removeEventListener('scroll',observed);await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));await settle(80);};
  const anchor=()=>{const top=scroller().getBoundingClientRect().top;const blocks=[...scroller().querySelectorAll('[data-scroll-key]')].filter(el=>el.getBoundingClientRect().height>0);const el=blocks.find(el=>{const r=el.getBoundingClientRect();return r.top<=top+16&&r.bottom>top+16;})||blocks.find(el=>el.getBoundingClientRect().bottom>top);assert(el,'Missing visible anchor');return {el,key:el.dataset.scrollKey,offset:offset(el)};};
  const stable=(a,label)=>{assert(a.el.isConnected,label+' anchor removed '+a.key);const delta=offset(a.el)-a.offset;assert(Math.abs(delta)<=2,label+' offset delta='+delta+' key='+a.key);return delta;};
  const reset=async(hasMore=true)=>{
    f.seed=f.context('initial',64,hasMore);f.branchContext=f.context('branch',64,true);
    f.pending=[];f.handled=[];f.directoryTarget=null;
    const sourceCount=f.sources.length;
    f.render({revision:++f.revision,searchTarget:null});
    await wait(()=>f.sources.length>sourceCount&&node('initial-63')&&f.leaf==='leaf-a'&&f.sources.at(-1)?.readyState===1,'reset');
    await settle(200);assert(scroller().clientHeight>400,'Real bounded scroll layout');assert(tail()<=2,'Initial tail distance '+tail());
  };
  const begin=async()=>{const pending=f.pending.find(r=>!r.done&&new URL(r.url,'https://fixture.invalid').searchParams.get('leafId')===f.leaf);if(pending){await scroll(0);return pending;}const n=f.pending.length;await scroll(0);await wait(()=>f.pending.length>n,'native IntersectionObserver history request');return f.pending.at(-1);};
  const results=[];
  const run=async(name,fn)=>{try{const measurements=await fn();results.push({name,ok:true,measurements});}catch(e){results.push({name,ok:false,error:e.stack});}};

  f.helpers={assert,settle,wait,scroller,node,offset,tail,scroll,anchor,stable,reset,begin};
  await wait(()=>node('initial-63')&&f.sources.length,'initial mount');
  if(windowOnly){await reset(false);return [];}
  await run('delayed prepend follows latest viewport after bottom round trip and live messages',async()=>{
    await reset();
    f.emit(f.assistant('live-before',133));await wait(()=>node('live-before'),'live message before request');
    const firstLive=node('live-before');
    const request=await begin();
    await scroll(scroller().scrollHeight);await scroll(scroller().scrollTop-487);
    f.emit(f.assistant('live-during',91));await wait(()=>node('live-during'),'live message during request');
    const secondLive=node('live-during');
    const a=anchor();const original=offset(firstLive);
    let commitDelta;
    const observer=new MutationObserver(()=>{if(node('older-0')&&commitDelta===undefined)commitDelta=offset(a.el)-a.offset;});
    observer.observe(scroller(),{childList:true,subtree:true});
    try{
      f.resolve(request,f.context('older',24,true));
      await wait(()=>node('older-0'),'older page rendered');await settle();
    }finally{observer.disconnect();}
    assert(commitDelta!==undefined&&Math.abs(commitDelta)<=2,'First prepend commit delta='+commitDelta);
    const delta=stable(a,'Delayed prepend');
    assert(node('live-before')===firstLive&&node('live-during')===secondLive,'Live DOM nodes remounted or reused after prepend');
    f.emit(f.assistant('live-after',145));await wait(()=>node('live-after'),'live after prepend');
    assert(node('live-after')!==firstLive&&node('live-after')!==secondLive,'New live message reused an existing message node');
    for(const label of ['live-before','live-during','live-after'])assert([...document.querySelectorAll('[data-fixture-message]')].filter(el=>el.dataset.fixtureMessage===label).length===1,'Live message duplicated '+label);
    stable(a,'Detached live append');
    return {delta,commitDelta,liveOffsetDelta:offset(firstLive)-original,historyRequests:f.pending.length};
  });
  await run('history response while at bottom preserves tail',async()=>{
    await reset();const request=await begin();await scroll(scroller().scrollHeight);
    f.resolve(request,f.context('tail-older',26,true));await wait(()=>node('tail-older-0'),'tail older page');await settle();
    assert(tail()<=2,'Tail distance after prepend='+tail());return {tailDistance:tail()};
  });
  await run('branch switch ignores stale page and releases the new branch history lock',async()=>{
    await reset();const old=await begin();
    await f.changeBranch('leaf-b');await wait(()=>node('branch-63'),'branch context');await settle();
    const current=await begin();
    f.resolve(old,f.context('stale',12,true));await settle();
    assert(!node('stale-0'),'Stale branch response contaminated DOM');
    f.resolve(current,f.context('branch-older',12,false));await wait(()=>node('branch-older-0'),'new branch history');
    assert(!node('initial-0')&&!node('stale-0'),'Old branch content survived');
    return {leaf:f.leaf,oldCursor:new URL(old.url,'https://fixture.invalid').searchParams.get('before'),newCursor:new URL(current.url,'https://fixture.invalid').searchParams.get('before')};
  });
  await run('automatic Agent grouping and manual expand/collapse use surviving neighbours without history',async()=>{
    await reset(false);
    f.emit(f.user('group-user',100));await wait(()=>node('group-user'),'group user');
    f.emit(f.assistant('group-process-1',570));await wait(()=>node('group-process-1'),'process one');
    f.emit(f.assistant('group-process-2',410));await wait(()=>node('group-process-2'),'process two');
    await scroll(scroller().scrollHeight);
    await scroll(scroller().scrollTop+offset(node('group-process-1'))+80);
    const disappearing=node('group-process-1');const user=node('group-user');const userOffset=offset(user);
    const agent=f.assistant('group-final',1600);agent.content.unshift({type:'toolCall',id:'fixture-agent-call',toolName:'Agent',arguments:{task:'fixture'}});
    f.emit(agent);await wait(()=>document.querySelector('button[aria-expanded]'),'automatic process group');await settle();
    assert(!disappearing.isConnected,'Automatic grouping did not remove the old process anchor');
    const autoDelta=offset(user)-userOffset;assert(Math.abs(autoDelta)<=2,'Automatic neighbour fallback delta='+autoDelta);
    let button=document.querySelector('button[aria-expanded]');assert(button.getAttribute('aria-expanded')==='false','Agent group must start collapsed');
    const answer=node('group-final');assert(answer,'Final answer outside collapsed group');
    await scroll(scroller().scrollTop+offset(answer)+70);const a=anchor();
    const beforeExpand={scrollTop:scroller().scrollTop,tail:tail(),key:a.key,offset:a.offset};
    button.click();await wait(()=>node('group-process-2'),'manual expansion');await settle();
    const expandDelta=offset(a.el)-a.offset;const afterExpand={scrollTop:scroller().scrollTop,tail:tail(),offset:offset(a.el)};
    await scroll(scroller().scrollTop+offset(node('group-process-2'))+50);
    const process=node('group-process-2');const group=process.closest('[data-scroll-key^="process-group-"]');
    assert(group,'Process nested under stable group');const groupOffset=offset(group);
    button=document.querySelector('button[aria-expanded]');button.click();await settle();
    assert(!process.isConnected,'Collapsed process remained rendered');
    const collapseDelta=offset(group)-groupOffset;
    assert(f.pending.length===0,'Grouping issued an unrelated history request');
    const measurements={autoDelta,expandDelta,collapseDelta,historyRequests:f.pending.length,beforeExpand,afterExpand};
    assert(Math.abs(expandDelta)<=2&&Math.abs(collapseDelta)<=2,'Manual group compensation '+JSON.stringify(measurements));
    return measurements;
  });
  await run('failed page retries and empty terminal page do not strand pagination',async()=>{
    await reset();const failed=await begin();f.resolve(failed,f.context('unused',0),503);await settle();
    const count=f.pending.length;await scroll(500);await scroll(0);
    await wait(()=>f.pending.length===count+1,'retry after HTTP failure');
    const retry=f.pending.at(-1);assert(new URL(retry.url,'https://fixture.invalid').searchParams.get('before')==='oldest','Failure moved history cursor');
    f.resolve(retry,{...f.context('empty',0,false),oldestEntryId:'oldest'});await settle();
    await scroll(500);await scroll(0);await settle();
    assert(f.pending.length===count+1,'Terminal empty page keeps requesting history');
    assert(node('initial-0'),'Empty page discarded loaded context');
    f.branchContext=f.context('after-empty',64,true);await f.changeBranch('leaf-after-empty');await wait(()=>node('after-empty-63'),'branch after empty page');
    const next=await begin();f.resolve(next,f.context('after-empty-older',12,false));await wait(()=>node('after-empty-older-0'),'pagination recovered after empty page');
    return {requests:f.pending.length,retryCursor:'oldest',terminalEmpty:true};
  });
  await run('empty metadata page advances to older visible messages',async()=>{
    await reset();const request=await begin();
    f.resolve(request,{...f.context('metadata',0,true),oldestEntryId:'metadata-0'});
    await wait(()=>f.pending.length===2,'pagination after empty metadata page');
    const next=f.pending.at(-1);
    assert(new URL(next.url,'https://fixture.invalid').searchParams.get('before')==='metadata-0','Metadata cursor not advanced');
    const a=anchor();
    f.resolve(next,f.context('beyond-metadata',10,false));await wait(()=>node('beyond-metadata-0'),'visible page beyond metadata');await settle();
    return {delta:stable(a,'Metadata page prepend'),historyRequests:f.pending.length};
  });
  await run('directory jump shares pending page and continues across pages',async()=>{
    await reset();const request=await begin();await scroll(900);
    f.directoryTarget='deep-4';document.querySelector('[data-fixture-directory]').click();await settle();
    assert(f.pending.length===1,'Directory duplicated pending request');
    f.resolve(request,f.context('middle',12,true));
    await wait(()=>f.pending.length===2,'directory continues after shared page');
    f.resolve(f.pending.at(-1),f.context('deep',10,false));
    await wait(()=>node('deep-4'),'deep directory target rendered');await settle();
    const target=node('deep-4').closest('[data-entry-id]');
    assert(Math.abs(offset(target)-16)<=2,'Deep directory target offset='+offset(target));
    return {targetOffset:offset(target),historyRequests:f.pending.length};
  });
  await run('explicit search wins over pending prepend compensation',async()=>{
    await reset();const request=await begin();await scroll(830);
    f.render({searchTarget:{sessionId:'fixture',entryId:'initial-40'}});
    await wait(()=>f.handled.length===1,'search target handled');await settle();
    const target=node('initial-40').closest('[data-entry-id]');const wanted=offset(target);
    assert(Math.abs(wanted-16)<=2,'Search target offset='+wanted);
    f.resolve(request,f.context('search-older',20,true));await wait(()=>node('search-older-0'),'search older');await settle();
    const delta=offset(target)-wanted;assert(Math.abs(delta)<=2,'Prepend overrode explicit search delta='+delta);
    return {searchOffset:wanted,delta};
  });
  await run('question directory jump wins over pending prepend compensation',async()=>{
    await reset();const request=await begin();await scroll(940);
    document.querySelector('[data-fixture-directory]').click();await settle();
    const target=node('initial-20').closest('[data-entry-id]');const wanted=offset(target);
    assert(Math.abs(wanted-16)<=2,'Directory target offset='+wanted);
    f.resolve(request,f.context('directory-older',18,true));await wait(()=>node('directory-older-0'),'directory older');await settle();
    const delta=offset(target)-wanted;assert(Math.abs(delta)<=2,'Prepend overrode directory jump delta='+delta);
    return {directoryOffset:wanted,delta};
  });
  await run('committed stream follows even when the event frame runs before React',async()=>{
    await reset(false);await scroll(scroller().scrollTop-200);await scroll(scroller().scrollHeight);
    const nativeFrame=window.requestAnimationFrame;const trace=[];
    window.requestAnimationFrame=callback=>{
      const id=nativeFrame(()=>{});
      queueMicrotask(()=>{trace.push(Boolean(node('early-frame-stream')));callback(performance.now());});
      return id;
    };
    try{f.sources.at(-1).emit({type:'message_start',message:f.assistant('early-frame-stream',480)});}
    finally{window.requestAnimationFrame=nativeFrame;}
    await wait(()=>node('early-frame-stream'),'early frame message commit');
    await wait(()=>tail()<=2,'Committed early-frame stream reaches tail; distance='+tail());
    assert(trace.length===1&&trace[0]===false,'Frame did not precede the message DOM commit '+JSON.stringify(trace));
    return {eventFrameBeforeDOM:true,tailDistance:tail()};
  });
  await run('streaming follows tail, detaches while reading, and reattaches at bottom',async()=>{
    await reset(false);await scroll(scroller().scrollTop-200);await scroll(scroller().scrollHeight);
    const stream=f.assistant('stream-follow',270);
    f.sources.at(-1).emit({type:'message_start',message:stream});await wait(()=>node('stream-follow'),'stream follow');await settle();
    await wait(()=>tail()<=2,'Attached stream reaches tail; distance='+tail());
    await scroll(scroller().scrollTop-650);const a=anchor();
    f.sources.at(-1).emit({type:'message_update',assistantMessageEvent:{type:'text_delta',contentIndex:0,delta:'\nstream-detached\nfixture line'}});
    await wait(()=>node('stream-follow\nstream-detached\nfixture line')?.getBoundingClientRect().height===640,'detached stream delta');await settle();
    const detachedDelta=stable(a,'Detached stream update');assert(tail()>300,'Detached stream unexpectedly followed');
    await scroll(scroller().scrollHeight);
    f.sources.at(-1).emit({type:'message_update',assistantMessageEvent:{type:'text_delta',contentIndex:0,delta:'\nstream-reattach\nfixture line'}});
    await wait(()=>node('stream-follow\nstream-detached\nfixture line\nstream-reattach\nfixture line')?.getBoundingClientRect().height===1010,'reattached stream delta');await settle();
    await wait(()=>tail()<=2,'Reattached stream reaches tail; distance='+tail());return {detachedDelta,tailDistance:tail()};
  });
  await run('window return repairs a displaced tail without a new message',async()=>{
    await reset(false);
    const composer=document.querySelector('textarea');composer.focus();composer.value='keep selection';composer.setSelectionRange(2,6);
    window.dispatchEvent(new Event('blur'));
    await scroll(scroller().scrollTop-1200);
    window.dispatchEvent(new Event('focus'));await settle(180);
    assert(tail()<=2,'Return without messages left tail distance='+tail());
    assert(document.activeElement===composer&&composer.selectionStart===2&&composer.selectionEnd===6,'Window return changed focus or text selection');
    f.sources.at(-1).emit({type:'message_start',message:f.assistant('after-return',190)});await wait(()=>node('after-return'),'message after return');await settle();
    assert(tail()<=2,'Window return did not retain live follow');return {tailDistance:tail()};
  });
  await run('background stream and resize preserve a historical reading anchor',async()=>{
    await reset(false);await scroll(scroller().scrollTop-1800);const a=anchor();
    window.dispatchEvent(new Event('blur'));
    await scroll(scroller().scrollTop-750);
    scroller().style.maxHeight='420px';
    f.emit(f.assistant('background-history',460));await wait(()=>node('background-history'),'background history message');
    window.dispatchEvent(new Event('focus'));await settle(180);
    const delta=stable(a,'Window return reading');assert(tail()>500,'History reader reattached');
    scroller().style.maxHeight='';await settle();
    return {delta,tailDistance:tail()};
  });
  await run('background updates preserve following through repeated blur and focus',async()=>{
    await reset(false);
    window.dispatchEvent(new Event('blur'));await scroll(scroller().scrollTop-1100);
    f.emit(f.assistant('background-follow',510));await wait(()=>node('background-follow'),'background following message');
    window.dispatchEvent(new Event('focus'));window.dispatchEvent(new Event('blur'));
    await scroll(scroller().scrollTop-950);await settle(100);
    window.dispatchEvent(new Event('focus'));await settle(180);
    assert(tail()<=2,'Repeated focus lost follow='+tail());return {tailDistance:tail()};
  });
  await run('explicit directory navigation supersedes window restoration',async()=>{
    await reset(false);window.dispatchEvent(new Event('blur'));
    document.querySelector('[data-fixture-directory]').click();await settle();
    const target=node('initial-20').closest('[data-entry-id]');const wanted=offset(target);
    window.dispatchEvent(new Event('focus'));await settle(180);
    assert(Math.abs(offset(target)-wanted)<=2,'Window return overrode directory navigation');
    assert(tail()>500,'Directory navigation unexpectedly followed latest');return {targetOffset:offset(target)};
  });
  await run('background directory navigation retains its target through delayed history prepend',async()=>{
    await reset();const request=await begin();await scroll(scroller().scrollHeight);
    window.dispatchEvent(new Event('blur'));
    document.querySelector('[data-fixture-directory]').click();await settle();
    const target=node('initial-20').closest('[data-entry-id]');const wanted=offset(target);
    assert(Math.abs(wanted-16)<=2,'Background directory target offset='+wanted);
    f.resolve(request,f.context('background-directory-older',18,true));
    await wait(()=>node('background-directory-older-0'),'background directory prepend');await settle();
    const prependDelta=offset(target)-wanted;
    window.dispatchEvent(new Event('focus'));await settle(180);
    const delta=offset(target)-wanted;
    assert(Math.abs(prependDelta)<=2&&Math.abs(delta)<=2,'Background navigation target moved: prepend='+prependDelta+' return='+delta);
    return {prependDelta,delta,targetOffset:offset(target)};
  });
  f.results=results;
  return results;
}

async function prepareWheel() {
  const f=window.fixture,h=f.helpers;
  await h.reset(false);await h.scroll(h.scroller().scrollHeight);
  f.wheelEvents=[];f.wheelBefore=h.scroller().scrollTop;
  const r=h.scroller().getBoundingClientRect();
  return {x:Math.round(r.left+200),y:Math.round(r.top+200)};
}
async function checkWheel() {
  const f=window.fixture,h=f.helpers;
  try{await h.wait(()=>h.scroller().scrollTop<f.wheelBefore-20,'Electron mouseWheel scroll');}catch(e){throw Error(e.message+'; wheel='+JSON.stringify({events:f.wheelEvents,before:f.wheelBefore,after:h.scroller().scrollTop}));}
  await h.settle(250);
  const moved=h.scroller().scrollTop-f.wheelBefore;
  h.assert(f.wheelEvents.some(e=>e.trusted&&e.deltaY<0),'No trusted Chromium wheel event');
  const a=h.anchor();
  f.sources.at(-1).emit({type:'message_start',message:f.assistant('wheel-detached-stream',450)});
  await h.wait(()=>h.node('wheel-detached-stream'),'wheel-detached stream');await h.settle();
  const detachedDelta=h.stable(a,'Real wheel detached stream');
  h.assert(h.tail()>200,'Wheel detachment did not persist');
  await h.scroll(h.scroller().scrollHeight);
  f.sources.at(-1).emit({type:'message_update',assistantMessageEvent:{type:'text_delta',contentIndex:0,delta:'\nwheel-reattached-stream\nfixture line'}});
  await h.wait(()=>h.node('wheel-detached-stream\nwheel-reattached-stream\nfixture line')?.getBoundingClientRect().height===820,'wheel reattachment delta');await h.settle();
  await h.wait(()=>h.tail()<=2,'Wheel reattachment reaches tail; distance='+h.tail());
  return {moved,detachedDelta,tailDistance:h.tail(),events:f.wheelEvents};
}

const css = `*{box-sizing:border-box}html,body,#root{height:100%;margin:0}body{font:14px Arial;color:#222}button{font:inherit}.flex{display:flex}.flex-col{flex-direction:column}.h-full{height:100%}.min-h-0{min-height:0}.min-w-0{min-width:0}.flex-1{flex:1 1 0%}.shrink-0{flex-shrink:0}.relative{position:relative}.overflow-hidden{overflow:hidden}.overflow-x-hidden{overflow-x:hidden}.overflow-y-auto{overflow-y:auto}.pt-4{padding-top:16px}.py-3{padding-top:12px;padding-bottom:12px}.text-center{text-align:center}`;

test('isolated Electron: real ChatWindow history and viewport anchoring', {timeout:120000}, async(t)=>{
  const dir=await mkdtemp(join(tmpdir(),'pi-chat-scroll-test-'));
  let child;
  try {
    const inputs=['components/ChatWindow.tsx','hooks/useAgentSession.ts','hooks/useChatViewportAnchor.ts','lib/chat-viewport.ts'];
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
app.setPath('userData',${JSON.stringify(join(dir,'user-data'))});app.setPath('sessionData',${JSON.stringify(join(dir,'session-data'))});app.disableHardwareAcceleration();
app.on('window-all-closed',()=>{});
let win,other;app.whenReady().then(async()=>{try{
// Offscreen rendering keeps Chromium frame and intersection callbacks active while hidden.
win=new BrowserWindow({width:1000,height:760,show:false,webPreferences:{contextIsolation:true,backgroundThrottling:false,offscreen:true}});
win.webContents.setFrameRate(60);
const network=[];win.webContents.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},(details,callback)=>{network.push(details.url);callback({cancel:true});});
await win.loadFile(${JSON.stringify(join(dir,'index.html'))});
const results=await win.webContents.executeJavaScript('('+${JSON.stringify(checks.toString())}+')()');
try{const point=await win.webContents.executeJavaScript('('+${JSON.stringify(prepareWheel.toString())}+')()');win.webContents.focus();win.webContents.sendInputEvent({type:'mouseMove',...point});win.webContents.sendInputEvent({type:'mouseWheel',...point,deltaX:0,deltaY:240,canScroll:true});const measurements=await win.webContents.executeJavaScript('('+${JSON.stringify(checkWheel.toString())}+')()');results.push({name:'trusted Electron mouseWheel detaches live follow and bottom reattaches',ok:true,measurements});}catch(e){results.push({name:'trusted Electron mouseWheel detaches live follow and bottom reattaches',ok:false,error:e.stack});}
if(process.env.PI_CHAT_SCROLL_WINDOWS==='1')try{
  win.destroy();
  win=new BrowserWindow({width:1000,height:760,show:true,webPreferences:{contextIsolation:true,backgroundThrottling:false}});
  await win.loadFile(${JSON.stringify(join(dir,'index.html'))});
  await win.webContents.executeJavaScript('('+${JSON.stringify(checks.toString())}+')(true)');
  win.focus();
  await win.webContents.executeJavaScript("fixture.helpers.wait(()=>document.hasFocus(),'main window focused')");
  other=new BrowserWindow({width:360,height:240,show:false,webPreferences:{contextIsolation:true,backgroundThrottling:false}});
  await other.loadURL('about:blank');
  for(const reading of [false,true]){
    await win.webContents.executeJavaScript("(async()=>{const h=fixture.helpers;await h.reset(false);"+(reading?"await h.scroll(h.scroller().scrollTop-1600);":"")+"fixture.returnAnchor=h.anchor();const c=document.querySelector('textarea');c.focus();c.value='unchanged';c.setSelectionRange(1,4);})()");
    other.show();other.focus();
    await win.webContents.executeJavaScript("fixture.helpers.wait(()=>!document.hasFocus(),'main window blurred')");
    await win.webContents.executeJavaScript("(async()=>{const h=fixture.helpers;await h.scroll(h.scroller().scrollTop-800);fixture.emit(fixture.assistant('two-window-update',380));await h.wait(()=>h.node('two-window-update'),'background append');})()");
    win.focus();
    const measurements=await win.webContents.executeJavaScript("(async()=>{const h=fixture.helpers;await h.wait(()=>document.hasFocus(),'main window returned');await h.settle(200);const c=document.querySelector('textarea');h.assert(document.activeElement===c&&c.selectionStart===1&&c.selectionEnd===4,'Window switch changed composer focus/selection');"+(reading?"const delta=h.stable(fixture.returnAnchor,'Two window reading');h.assert(h.tail()>500,'Reader attached');return {delta,tailDistance:h.tail()};":"h.assert(h.tail()<=2,'Two window follow tail='+h.tail());return {tailDistance:h.tail()};")+"})()");
    results.push({name:'two visible Electron windows: '+(reading?'preserve history':'follow latest'),ok:true,measurements});
  }
}catch(e){results.push({name:'two visible Electron windows return',ok:false,error:e.stack});}
else results.push({name:'two visible Electron windows return',skipped:true,reason:'Requires PI_CHAT_SCROLL_WINDOWS=1 and an interactive Windows desktop; automated foreground return was blocked in this environment.'});
const isolation=await win.webContents.executeJavaScript('({unexpected:fixture.unexpected,errors:fixture.errors,requests:fixture.requests.length})');
console.log('CHAT_SCROLL_RESULTS '+JSON.stringify({results,isolation,network,inputVersions:${JSON.stringify(inputVersions)}}));
if(results.some(r=>!r.ok&&!r.skipped)||isolation.unexpected.length||isolation.errors.length||network.length)process.exitCode=1;
}catch(e){console.error(e.stack);process.exitCode=1;}finally{other?.destroy();win?.destroy();app.exit(process.exitCode||0);}});`;
    await writeFile(join(dir,'runner.cjs'),runner);
    const require=createRequire(import.meta.url),env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
    const result=await new Promise((resolve,reject)=>{
      child=spawn(require('electron'),[join(dir,'runner.cjs')],{env,windowsHide:true});let output='';
      const timer=setTimeout(()=>{child.kill();reject(Error('Electron fixture timed out\n'+output));},110000);
      child.stdout.on('data',data=>output+=data);child.stderr.on('data',data=>output+=data);
      child.on('error',error=>{clearTimeout(timer);reject(error);});child.on('close',code=>{clearTimeout(timer);resolve({code,output});});
    });
    console.log(result.output);
    assert.equal(result.code,0,result.output);assert.match(result.output,/CHAT_SCROLL_RESULTS/);
    const report=JSON.parse(result.output.match(/CHAT_SCROLL_RESULTS (.*)/)[1]);
    for(const entry of report.results.filter(r=>r.skipped)){
      await t.test(entry.name,{skip:entry.reason},()=>{});
    }
  }finally{if(child&&child.exitCode===null)child.kill();await rm(dir,{recursive:true,force:true,maxRetries:8,retryDelay:150});}
});
