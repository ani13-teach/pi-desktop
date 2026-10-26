import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { mkdtemp, writeFile, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const fixture = `
import React from 'react';
import {createRoot} from 'react-dom/client';
import {GrillDialog} from './components/GrillDialog';
import {GrillTaskBar} from './components/GrillTaskBar';
import {I18nProvider} from './hooks/useI18n';
localStorage.setItem('pi-locale','zh-CN');
// IPC reaches a single serialized file store shared by both renderer fixtures.
window.draftWrites=0;window.lastSavedText="";
window.fetch=async(url,opts)=>({ok:true,json:async()=>{const c=JSON.parse(opts.body);if(c.action==="write")window.draftWrites++;const data=await window.draftBridge.command(c);if(c.action==="write"&&!data.conflict)window.lastSavedText=data.current.text;return {success:true,data};}});
const root=createRoot(document.getElementById('root'));
window.results=[];window.renderErrors=[];window.respondMode='ok';window.pending=[];
const onRespond=(request,response)=>{window.results.push({id:request.id,...response,savedText:window.lastSavedText});if(window.respondMode==='throw')throw Error('fixture');if(window.respondMode==='false')return Promise.resolve(false);if(window.respondMode==='reject')return Promise.reject(Error('fixture'));if(window.respondMode==='defer')return new Promise(resolve=>window.pending.push(resolve));};
window.showTask=(overrides={})=>{const task={kind:'pi-grill-me/task',version:1,sessionId:'s',revision:'1',status:'paused',title:'整理本地工作流程',...overrides.task};root.render(<I18nProvider><GrillTaskBar task={task} busy={overrides.busy} onAction={async action=>{window.results.push({action});if(window.respondMode==='reject')throw Error('fixture');if(window.respondMode==='defer')await new Promise(resolve=>window.pending.push(resolve));}}/></I18nProvider>);};
window.addEventListener('error', e=>window.renderErrors.push(e.message));
window.addEventListener('unhandledrejection', e=>window.renderErrors.push(String(e.reason)));
const actions=[{kind:'answer',option:'只在我电脑上用'},{kind:'answer',option:'同事也要用'},{kind:'custom',option:'我来补充'},{kind:'edit',option:'返回上一项',targetId:'q0'},{kind:'pause',option:'暂停'}];
window.show=(overrides={})=>{
 const metadata={kind:'pi-grill-me',version:1,sessionId:'s',revision:'1',screen:'question',stages:[{id:'scope',title:'使用方式',status:'active'},{id:'flow',title:'整理流程',status:'pending'},{id:'review',title:'确认',status:'pending'}],stageId:'scope',questionId:'q1',body:'只在自己电脑上用，还是和同事一起用？\\n推荐：只在本地使用。',actions,...overrides.grill};
 const request={type:'extension_ui_request',method:'select',id:overrides.id||'q1',title:'先定使用方式',options:metadata.actions.map(a=>a.option),...overrides,grill:metadata};
 window.current=request;
 window.draftBridge.register(overrides.draftScope||'chat-a',request);
 root.render(<I18nProvider><GrillDialog request={request} grill={metadata} draftScope={overrides.draftScope||'chat-a'} onRespond={onRespond}/></I18nProvider>);
};window.unmount=()=>root.render(null);window.show();
`;

async function checks() {
  const results=[];
  const assert=(ok,message)=>{if(!ok)throw Error(message);};
  const tick=async()=>{await new Promise(resolve=>setTimeout(resolve,40));await window.draftBridge.idle();await new Promise(resolve=>setTimeout(resolve,0));};
  const wait=async fn=>{for(let i=0;i<100;i++){if(fn())return;await tick();}throw Error('wait timed out');};
  const q=selector=>document.querySelector(selector);
  const all=selector=>Array.from(document.querySelectorAll(selector));
  const key=(target,value,extra={})=>target.dispatchEvent(new KeyboardEvent('keydown',{key:value,bubbles:true,cancelable:true,...extra}));
  const fresh=async overrides=>{window.results.length=0;window.show(overrides);await tick();await wait(()=>q('[role=dialog][aria-busy=false]'));};
  await wait(()=>q('[role=dialog][aria-busy=false]'));
  assert(all('[role=radio][aria-checked=true]').length===0,'No default answer');
  assert(q('[data-grill-submit-answer]').disabled,'Next must start disabled');
  assert(window.results.length===0,'Mount must not approve');
  q('[role=radio]').click();await tick();
  assert(all('[role=radio][aria-checked=true]').length===1,'Answer highlight');
  assert(window.results.length===0,'Selection must not submit');
  q('[data-grill-submit-answer]').click();q('[data-grill-submit-answer]').click();await tick();
  assert(window.results.length===1&&window.results[0].value==='只在我电脑上用','Explicit Next returns full option once: '+JSON.stringify(window.results)+' '+(q('[role=alert]')?.textContent||''));
  results.push('answer selection requires explicit Next; duplicate click ignored');

  await fresh({id:'q2',title:'终端完整上下文与当前问题',grill:{heading:'当前问题',body:'只在正文出现的完整内容'}});
  assert(q('h2').textContent==='当前问题','Native heading stays short instead of duplicating terminal context');
  assert(q('[data-grill-body]').textContent==='只在正文出现的完整内容','Full body remains separate from native heading');
  assert(q('[data-grill-submit-answer]').disabled&&all('[role=radio][aria-checked=true]').length===0,'ID change resets selection without remount');
  all('[role=radio]')[0].focus();key(all('[role=radio]')[0],'ArrowDown');await tick();
  assert(all('[role=radio]')[1].getAttribute('aria-checked')==='true','Arrow selects next answer');
  assert(document.activeElement===all('[role=radio]')[1]&&window.results.length===0,'Arrow focus only');
  key(document.activeElement,'Enter');await tick();assert(!window.results.length,'Enter never submits');
  const buttons=all('button:not(:disabled)');buttons.at(-1).focus();key(buttons.at(-1),'Tab');
  assert(document.activeElement===q('[data-grill-scroll]')||document.activeElement===buttons[0],'Tab focus remains in dialog');
  results.push('ID reset, arrows, Enter guard, Tab cycle');

  const overlay=q('[data-grill-overlay]');overlay.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
  key(q('[role=dialog]'),'Escape',{isComposing:true});key(q('[role=dialog]'),'Enter',{isComposing:true});
  q('[data-grill-action=pause]').click();await tick();assert(!window.results.length,'Composition cannot submit or cancel');
  overlay.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));
  const collapse=q('button[aria-expanded=true]');collapse.click();await tick();
  assert(!q('[role=dialog]')&&!window.results.length,'Collapse is not cancel');
  q('button[aria-expanded=false]').click();await tick();
  assert(all('[role=radio][aria-checked=true]').length===1,'Expand retains local selection');
  key(q('[role=dialog]'),'Escape');await tick();assert(window.results[0]?.cancelled===true,'Escape cancels');
  results.push('IME, collapse/expand and Escape cancellation');

  for(const kind of ['custom','edit','pause','skip','next']){
    await fresh({id:'action-'+kind,grill:{actions:[{kind,option:'完整动作 '+kind,...(kind==='edit'?{targetId:'q1'}:{})}]}});
    q('[data-grill-action='+kind+']').click();await tick();
    assert(window.results[0]?.value==='完整动作 '+kind,kind+' full option response');
  }
  results.push('custom/edit/back/pause/skip/next return the exact current option');

  const reviewBody='完整 query\\n有效答案\\ninactive：旧答案失效\\nscopeChanges：范围修改\\n'+('完整 boundary '+ '<script>bad()</script>\\n').repeat(400)+'结尾不可截断';
  for(const screen of ['stage-review','final-review']){
    await fresh({id:screen,title:'确认这次的安排',grill:{screen,body:reviewBody,stages:[{id:'scope',title:'使用方式',status:'complete'},{id:'flow',title:'整理流程',status:'pending'},{id:'review',title:'确认',status:'active'}],actions:[{kind:'edit',option:'修改使用方式',targetId:'q1'},{kind:'edit',option:'修改分类方式',targetId:'q2'},{kind:'confirm',option:'确认并继续'}]}});
    assert(q('[data-grill-body]').textContent===reviewBody,'Full review body preserved');
    assert(!q('[data-grill-body] script'),'Body must remain plain text');
    assert(all('[data-grill-stage]').map(e=>e.dataset.grillStage).join(',')==='complete,pending,active','Use supplied stage status, never infer completion');
    const scroll=q('[data-grill-scroll]');assert(scroll.scrollHeight>scroll.clientHeight,'Long body scrolls');
    const footer=q('[data-grill-footer]').getBoundingClientRect();const dialog=q('[role=dialog]').getBoundingClientRect();
    assert(footer.bottom<=dialog.bottom+1&&footer.top<innerHeight,'Fixed footer remains visible');
    const confirm=q('[data-grill-action=confirm]');confirm.focus();key(confirm,'Enter');await tick();assert(!window.results.length,'Focused confirm and Enter do not authorize');
    assert(all('[data-grill-action=edit]').length===2,'Per-answer edit entries');
    all('[data-grill-action=edit]')[1].click();await tick();assert(window.results[0]?.value==='修改分类方式','Edit chooses exact target action');
  }
  await fresh({id:'final-explicit',grill:{screen:'final-review',actions:[{kind:'confirm',option:'完整确认并继续'}]}});
  const confirm=q('[data-grill-action=confirm]');confirm.click();await tick();assert(window.results[0]?.value==='完整确认并继续','Final confirmation requires explicit click');
  results.push('stage/final review preserves full body, inactive/scope/boundary, supplied stages, edit entries, manual confirmation');

  await fresh({id:'expires',expiresAt:Date.now()-1000});q('[data-grill-action=pause]').click();await tick();assert(!window.results.length,'Expired request cannot submit');
  window.unmount();await tick();assert(!q('[role=dialog]'),'Host close unmounts card');
  results.push('expired card cannot respond; host unmount closes it');
  assert(!window.renderErrors.length,window.renderErrors.join(';'));
  return results;
}

async function narrowChecks() {
  window.results.length=0;
  window.show({id:'narrow',grill:{interaction:'inline-v1',stages:Array.from({length:12},(_,i)=>({id:String(i),title:'动态阶段标题'+i,status:i===2?'active':'pending'})),body:'上下文'.repeat(900),actions:[{kind:'answer',option:'长选项'.repeat(40)},{kind:'pause',option:'暂停'},{kind:'edit',option:'返回上一项',targetId:'q0'}]}});
  await new Promise(r=>setTimeout(r,100));
  const dialog=document.querySelector('[role=dialog]'),footer=document.querySelector('[data-grill-footer]'),scroll=document.querySelector('[data-grill-scroll]');
  if(innerWidth!==320)throw Error('Narrow viewport must be exactly 320px, got '+innerWidth);
  if(document.documentElement.scrollWidth>innerWidth||dialog.scrollWidth>dialog.clientWidth+1)throw Error('Narrow horizontal overflow');
  const rect=footer.getBoundingClientRect();if(rect.bottom>innerHeight||rect.top<0)throw Error('Narrow footer invisible');
  if(scroll.scrollHeight<=scroll.clientHeight)throw Error('Narrow content not scrollable');
  return {width:innerWidth,height:innerHeight,stages:document.querySelectorAll('[data-grill-stage]').length};
}

async function inlineChecks() {
  const results=[];
  const assert=(ok,message)=>{if(!ok)throw Error(message);};
  const tick=async()=>{await new Promise(r=>setTimeout(r,50));await window.draftBridge.idle();await new Promise(r=>setTimeout(r,0));};
  const q=s=>document.querySelector(s);
  const all=s=>Array.from(document.querySelectorAll(s));
  const key=(target,value,extra={})=>target.dispatchEvent(new KeyboardEvent('keydown',{key:value,bubbles:true,cancelable:true,...extra}));
  const input=async text=>{const el=q('textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,text);el.dispatchEvent(new Event('input',{bubbles:true}));await tick();await new Promise(r=>setTimeout(r,210));await window.draftBridge.idle();};
  const fresh=async(id,extra={})=>{window.results.length=0;window.respondMode='ok';window.show({id,...extra,grill:{interaction:'inline-v1',questionId:id,...extra.grill}});for(let i=0;i<100;i++){await tick();if(q('[role=dialog][aria-busy=false]'))return;}throw Error('Draft load timed out');};
  const decoded=()=>JSON.parse(window.results.at(-1).value.slice('pi-grill-response:'.length));
  await fresh('text');
  assert(q('textarea')&&q('label').textContent==='或者，写下你的想法','Persistent inline field');
  await input('只需要管理本地文件');
  const enter=new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true});q('textarea').dispatchEvent(enter);
  assert(!enter.defaultPrevented,'Textarea Enter allows newline');
  q('[data-grill-submit-answer]').click();await tick();
  assert(decoded().intent==='answer'&&decoded().text==='只需要管理本地文件'&&!decoded().option,'Pure text answer');
  await fresh('inline-raw');q('[role=radio]').click();await tick();q('[data-grill-submit-answer]').click();await tick();
  assert(window.results[0].value==='只在我电脑上用','Inline option without extra text remains the exact option');
  await fresh('combined',{grill:{actions:[{kind:'answer',option:'machine-value',label:'本地优先（推荐）'},{kind:'pause',option:'暂停'}]}});
  assert(q('[role=radio]').textContent.includes('本地优先（推荐）')&&!q('[role=radio]').textContent.includes('machine-value'),'Display label, recommendation visible');
  q('[role=radio]').click();await tick();await input('同时保留导出能力');
  assert(!window.results.length,'Selection plus text still needs explicit click');
  q('[data-grill-submit-answer]').click();await tick();
  assert(decoded().option==='machine-value'&&decoded().text==='同时保留导出能力','Original option plus free text');
  const rawLong='字'.repeat(500),wireLong='1. '+rawLong+'（推荐）';
  await fresh('long-option',{grill:{actions:[{kind:'answer',option:wireLong,label:rawLong+'（推荐）'},{kind:'pause',option:'暂停'}]}});
  assert(q('[role=radio]').textContent.includes(rawLong+'（推荐）'),'Full 500-character recommended label is visible');
  q('[role=radio]').click();await tick();q('[data-grill-submit-answer]').click();await tick();
  assert(window.results[0]?.value===wireLong&&!q('[role=alert]'),'Rendered legal 500-character option persists and answers');
  await fresh('burst');const beforeWrites=window.draftWrites;
  const typeNow=text=>{const e=q('textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(e,text);e.dispatchEvent(new Event('input',{bubbles:true}));};
  for(let i=0;i<50;i++)typeNow('快速输入'+i);
  await new Promise(r=>setTimeout(r,300));await window.draftBridge.idle();
  assert(window.draftWrites-beforeWrites===1,'50 rapid edits cause only one background write');
  typeNow('提交前最后一个字');await new Promise(r=>setTimeout(r,0));
  q('[data-grill-submit-answer]').click();await tick();
  assert(decoded().text==='提交前最后一个字'&&window.results.at(-1).savedText==='提交前最后一个字','Explicit submit immediately persists final character before responding');
  results.push('500-character recommended option; bounded burst write; submit flush includes final character');
  await fresh('limit');q('[role=radio]').click();await tick();await input('字'.repeat(4000));
  assert(q('[data-grill-submit-answer]').disabled&&q('[role=alert]'),'Combined limit, not only textarea limit');
  q('[data-grill-submit-answer]').click();assert(!window.results.length,'Over-limit blocked');
  await input('补充');
  const overlay=q('[data-grill-overlay]');overlay.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
  key(q('textarea'),'Escape',{isComposing:true});q('[data-grill-submit-answer]').click();await tick();
  assert(!window.results.length&&q('[role=dialog]'),'Inline IME neither submits nor collapses');
  overlay.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));
  const buttons=all('button:not(:disabled)');buttons.at(-1).focus();key(buttons.at(-1),'Tab');
  assert(document.activeElement===buttons[0],'Tab loops with textarea present');
  q('textarea').focus();key(q('textarea'),'Tab');assert(!window.results.length,'Textarea participates in focus order');
  key(q('textarea'),'Escape');await tick();assert(!q('[role=dialog]')&&!window.results.length,'Inline Escape only collapses');
  q('[aria-expanded=false]').click();await tick();assert(q('textarea').value==='补充','Collapse preserves text');
  results.push('pure text / option+text / labels / 4000 combined limit / inline IME / textarea Enter / focus trap / Escape collapse');

  const sections=[{title:'使用范围',body:'完整范围\n不省略末尾'},{title:'验收方案',body:'<script>不可执行</script>\n完整验收'}];
  await fresh('review',{grill:{screen:'final-review',heading:'很长的终审标题不应重复',sections,body:sections.map(s=>s.title+'：\n'+s.body).join('\n\n'),actions:[{kind:'confirm',option:'原始最终批准'},{kind:'pause',option:'暂停'}]}});
  assert(q('h2').textContent==='确认方案'&&q('[data-grill-action=confirm]').textContent==='确认并继续','Short final title and explicit confirmation');
  assert(all('[data-grill-body] section').length===2&&q('[data-grill-body]').textContent.includes('完整验收')&&!q('[data-grill-body] script'),'Complete safe grouped content');
  assert(q('label').textContent==='需要调整？直接补充','Persistent review feedback');
  await input('请调整验收条件');
  assert(!q('[data-grill-action=confirm]')&&q('[data-grill-submit-feedback]'),'Feedback cannot be ignored by approval');
  key(q('textarea'),'Enter');assert(!window.results.length,'Feedback is not Enter-submit');
  q('[data-grill-submit-feedback]').click();await tick();assert(decoded().intent==='feedback'&&decoded().text==='请调整验收条件','Feedback intent, never approval');
  results.push('grouped complete safe body; final title; review feedback replaces approval');

  const shared={draftScope:'chat-a',grill:{questionId:'draft-question',body:'草稿对应同一题目'}};
  await fresh('draft-first',shared);q('[role=radio]').click();await tick();await input('暂停后应恢复的草稿');
  q('[data-grill-action=pause]').click();await tick();assert(decoded().intent==='pause','Pause is structured intent');
  window.unmount();await tick();
  await fresh('draft-scope-b',{...shared,draftScope:'chat-b',grill:{...shared.grill,revision:'2'}});
  assert(q('textarea').value===''&&!q('[role=radio][aria-checked=true]'),'Real chat scope isolates drafts');
  await fresh('draft-resume',{...shared,grill:{...shared.grill,revision:'3'}});
  assert(q('textarea').value==='暂停后应恢复的草稿'&&q('[role=radio][aria-checked=true]'),'Unmount and revision restore exact draft');
  await fresh('draft-changed',{...shared,grill:{...shared.grill,body:'题目已经改变'}});
  assert(q('textarea').value===''&&!q('[role=radio][aria-checked=true]'),'Changed content cannot reuse old draft');
  await fresh('draft-resume-again',{...shared,grill:{...shared.grill,revision:'4'}});
  await input('修改后的有效内容');q('[data-grill-submit-answer]').click();await tick();
  await fresh('draft-after-success',{...shared,grill:{...shared.grill,revision:'5'}});
  assert(q('textarea').value==='','Successful explicit submit clears draft');
  results.push('pause/unmount/revision restore; chat scope and content isolation; success-only clearing');

  for(const mode of ['false','throw','reject']) {
    await fresh('failure-'+mode);await input('失败后仍可重试');window.respondMode=mode;
    q('[data-grill-submit-answer]').click();await tick();
    assert(q('[role=alert]')&&q('textarea').value==='失败后仍可重试'&&!q('[data-grill-submit-answer]').disabled,'Failed response restores retry: '+mode);
    window.respondMode='ok';q('[data-grill-submit-answer]').click();await tick();assert(window.results.length===2,'Retry works: '+mode);
  }
  await fresh('late-old');await input('旧题');window.respondMode='defer';q('[data-grill-submit-answer]').click();q('[data-grill-submit-answer]').click();await tick();assert(window.results.length===1,'Async duplicate prevented');
  await fresh('late-new');await input('新题草稿');window.pending.shift()(true);await tick();
  window.unmount();await tick();await fresh('late-new-request',{grill:{questionId:'late-new'}});
  assert(q('textarea').value==='新题草稿','Late old completion cannot clear new question');
  await fresh('same-content-old',{grill:{questionId:'same-content'}});await input('同题旧草稿');window.respondMode='defer';q('[data-grill-submit-answer]').click();await tick();
  await fresh('same-content-new',{grill:{questionId:'same-content',revision:'2'}});await input('同题更新草稿');window.pending.shift()(true);await tick();
  window.unmount();await tick();await fresh('same-content-check',{grill:{questionId:'same-content',revision:'3'}});
  assert(q('textarea').value==='同题更新草稿','Late completion compare-and-delete protects newer edit');
  await fresh('same-unedited-old',{grill:{questionId:'same-unedited'}});await input('新修订恢复的草稿');window.respondMode='defer';q('[data-grill-submit-answer]').click();await tick();
  await fresh('same-unedited-new',{grill:{questionId:'same-unedited',revision:'2'}});window.pending.shift()(true);await tick();window.unmount();await tick();
  await fresh('same-unedited-check',{grill:{questionId:'same-unedited',revision:'3'}});assert(q('textarea').value==='','Read-only mount never rewrites stamp; accepted same draft can be cleared');
  results.push('async false/rejection/sync throw retry; duplicate suppression; stale completion isolation');
  await fresh('accepted-before-close',{grill:{questionId:'accepted-before-close'}});await input('已提交的草稿');window.respondMode='defer';q('[data-grill-submit-answer]').click();await tick();
  window.unmount();await tick();window.pending.shift()(true);await tick();
  await fresh('accepted-after-close',{grill:{questionId:'accepted-before-close',revision:'2'}});
  assert(q('textarea').value==='','Successful server response clears the old draft even if SSE closed the dialog first');

  await fresh('end');q('[data-grill-end]').click();await tick();assert(!window.results.length&&q('[data-grill-confirm-end]'),'End needs confirmation');
  q('[data-grill-confirm-end]').click();await tick();assert(decoded().intent==='cancel'&&!window.results[0].cancelled,'Explicit end uses cancel intent');
  await fresh('save-failure');window.draftBridge.setFailure(true);await input('仅留本窗');
  assert(q('[role=alert]')&&q('textarea').value==='仅留本窗','Save failure retains visible input');
  q('[data-grill-submit-answer]').click();await tick();assert(!window.results.length,'Submission waits for successful own save');
  window.draftBridge.setFailure(false);q('[role=alert] button').click();await tick();assert(!q('[role=alert]'),'Explicit retry persists input');
  q('[data-grill-submit-answer]').click();await tick();assert(window.results.length===1,'Saved retry can submit');
  results.push('storage failure retains local input, blocks unsaved submission and offers retry');
  await fresh('failed-pause');window.draftBridge.setFailure(true);await input('暂停时本窗未保存内容');
  q('[data-grill-action=pause]').click();await tick();
  assert(decoded().intent==='pause'&&q('[role=alert]')&&q('textarea').value==='暂停时本窗未保存内容','Storage failure cannot prevent actual pause or claim saved input');
  window.draftBridge.setFailure(false);
  await fresh('failed-cancel');window.draftBridge.setFailure(true);await input('结束前未保存');
  q('[data-grill-end]').click();await tick();q('[data-grill-confirm-end]').click();await tick();
  assert(decoded().intent==='cancel'&&q('[role=alert]')&&q('textarea').value==='结束前未保存','Storage failure cannot prevent version-bound explicit cancel');
  window.draftBridge.setFailure(false);
  window.draftBridge.setFailure(true);
  await fresh('failed-confirm',{grill:{screen:'final-review',actions:[{kind:'confirm',option:'confirm'},{kind:'pause',option:'暂停'}]}});
  q('[data-grill-action=confirm]').click();await tick();
  assert(!window.results.length&&q('[role=alert]'),'Approval cannot proceed without reading its actual draft');
  window.draftBridge.setFailure(false);
  await fresh('failed-feedback',{grill:{screen:'final-review',actions:[{kind:'confirm',option:'confirm'},{kind:'pause',option:'暂停'}]}});
  window.draftBridge.setFailure(true);await input('反馈不能丢失');q('[data-grill-submit-feedback]').click();await tick();
  assert(!window.results.length&&q('[role=alert]')&&q('textarea').value==='反馈不能丢失','Feedback must not bypass failed persistence');
  window.draftBridge.setFailure(false);
  results.push('storage fault allows explicit pause/cancel with unsaved alert; answer/feedback/approval remain persistence-gated');
  await fresh('normal-shot',{grill:{taskTitle:'本地资料整理',stages:[{id:'scope',title:'确认使用范围',status:'active'}],heading:'谁会使用这项工具？',body:'先确定使用范围，再细化整理与导出流程。\n推荐：从本地单人使用开始，保留后续协作空间。',actions:[{kind:'answer',option:'只在我电脑上用',label:'只在我的电脑上使用（推荐）'},{kind:'answer',option:'同事也要用',label:'需要和同事一起使用'},{kind:'pause',option:'暂停'}]}});
  q('[role=radio]').click();await tick();await input('需要保留按项目导出的能力。');
  assert(!window.renderErrors.length,window.renderErrors.join(';'));
  return results;
}

async function taskBarChecks() {
  const tick=()=>new Promise(r=>setTimeout(r,50));const q=s=>document.querySelector(s);
  const assert=(ok,message)=>{if(!ok)throw Error(message);};
  window.results.length=0;window.respondMode='ok';window.showTask({task:{status:'open'}});await tick();assert(!q('[data-grill-task-bar]'),'Open task bar hidden');
  window.showTask({busy:true});await tick();assert(q('[data-grill-task-action=resume]').disabled&&q('[data-grill-task-action=cancel]').disabled,'Busy disables both actions');
  q('[data-grill-task-action=resume]').click();assert(!window.results.length,'Busy does not resume');
  window.showTask();await tick();window.respondMode='reject';q('[data-grill-task-action=resume]').click();await tick();assert(q('[role=alert]')&&!q('[data-grill-task-action=resume]').disabled,'Task bar error and retry');
  window.respondMode='defer';q('[data-grill-task-action=resume]').click();q('[data-grill-task-action=resume]').click();await tick();assert(window.results.length===2&&q('[data-grill-task-action=cancel]').disabled,'Pending task action duplicate blocked');
  window.pending.shift()();await tick();window.respondMode='ok';q('[data-grill-task-action=cancel]').click();await tick();assert(window.results.at(-1).action==='cancel','Task bar delegates single lightweight end confirmation to backend');
  assert(q('[data-grill-task-bar]').textContent.includes('当前澄清已暂停；独立任务请新建会话')&&!q('[data-grill-task-bar]').textContent.includes('sessionId'),'Paused status has no wire JSON');
  assert(document.documentElement.scrollWidth<=innerWidth,'Paused narrow layout has no horizontal overflow');
  assert(!window.renderErrors.length,window.renderErrors.join(';'));
  return ['open hidden; busy/pending disabled; error retry; resume/cancel delegated; paused text and narrow layout'];
}

test('native GrillDialog real Electron events, reviews and narrow layout', {timeout:120000}, async()=>{
  const temporary=await mkdtemp(join(tmpdir(),'pi-grill-dialog-'));let child;
  const screenshots=join(root,'output','grill-ui-validation');await mkdir(screenshots,{recursive:true});
  try {
    const bundle=await build({stdin:{contents:fixture,resolveDir:root,loader:'tsx'},bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',alias:{'@':root},define:{'process.env.NODE_ENV':'"production"'}});
    await writeFile(join(temporary,'fixture.js'),bundle.outputFiles[0].text);
    await build({entryPoints:[join(root,'lib/grill-draft-store.ts')],outfile:join(temporary,'store.cjs'),bundle:true,platform:'node',format:'cjs',plugins:[{name:'isolated-agent-directory',setup(b){b.onResolve({filter:/^@earendil-works\/pi-coding-agent$/},()=>({path:'isolated-sdk',namespace:'fixture'}));b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export const getAgentDir=()=>'+JSON.stringify(temporary)}));}}]});
    await writeFile(join(temporary,'preload.cjs'),"const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('draftBridge',{register:(scope,request)=>ipcRenderer.send('draft-register',scope,request),command:command=>ipcRenderer.invoke('draft-command',command),setFailure:value=>ipcRenderer.send('draft-failure',value),idle:()=>ipcRenderer.invoke('draft-idle')});");
    await writeFile(join(temporary,'index.html'),`<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}html,body,#root{height:100%;width:100%;margin:0}body{background:#263140;font:14px system-ui;--bg:#18202b;--bg-panel:#263140;--text:#eee;--text-dim:#aaa;--text-muted:#bbb;--border:#465363;--accent:#27c4a0;--accent-contrast:#10241d}#root{position:relative}button:focus-visible{outline:2px solid var(--accent)}</style><div id="root"></div><script src="fixture.js"></script>`);
    const runner=`const {app,BrowserWindow,ipcMain}=require('electron');const {GrillDraftStore,draftTarget}=require(${JSON.stringify(join(temporary,'store.cjs'))});app.setPath('userData',${JSON.stringify(join(temporary,'user-data'))});app.setPath('sessionData',${JSON.stringify(join(temporary,'session-data'))});const store=new GrillDraftStore(${JSON.stringify(join(temporary,'drafts-v2.json'))});const requests=new Map();const failures=new Set();ipcMain.handle('draft-idle',()=>store.execute({action:'read'},()=>undefined));ipcMain.on('draft-failure',(event,value)=>{if(value)failures.add(event.sender.id);else failures.delete(event.sender.id);});ipcMain.on('draft-register',(event,scope,request)=>{requests.set(event.sender.id+':'+request.id,{scope,request});void store.observe(draftTarget(scope,request.title,request.grill));});ipcMain.handle('draft-command',(event,command)=>{if(failures.has(event.sender.id))throw Error('storage unavailable');return store.execute(command,()=>{const value=requests.get(event.sender.id+':'+command.requestId);return value&&value.request.grill.revision===command.revision?draftTarget(value.scope,value.request.title,value.request.grill):undefined;});});app.disableHardwareAcceleration();app.whenReady().then(async()=>{let win;try{win=new BrowserWindow({width:1000,height:760,show:false,webPreferences:{contextIsolation:true,backgroundThrottling:false,offscreen:true,preload:${JSON.stringify(join(temporary,'preload.cjs'))}}});const network=[];win.webContents.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(d,cb)=>{network.push(d.url);cb({cancel:true})});await win.loadFile(${JSON.stringify(join(temporary,'index.html'))});console.log('GRILL_UI_STAGE checks');const results=await win.webContents.executeJavaScript('('+${JSON.stringify(checks.toString())}+')()');console.log('GRILL_UI_STAGE inline');const inline=await win.webContents.executeJavaScript('('+${JSON.stringify(inlineChecks.toString())}+')()');require('fs').writeFileSync(${JSON.stringify(join(root,'output','grill-ui-validation','normal.png'))},(await win.webContents.capturePage()).toPNG());win.setContentSize(320,540);const measured=await win.webContents.executeJavaScript('({width:innerWidth,height:innerHeight})');if(measured.width!==320||measured.height!==540)win.setContentSize(640-measured.width,1080-measured.height);const narrow=await win.webContents.executeJavaScript('('+${JSON.stringify(narrowChecks.toString())}+')()');require('fs').writeFileSync(${JSON.stringify(join(root,'output','grill-ui-validation','narrow.png'))},(await win.webContents.capturePage()).toPNG());const taskBar=await win.webContents.executeJavaScript('('+${JSON.stringify(taskBarChecks.toString())}+')()');require('fs').writeFileSync(${JSON.stringify(join(root,'output','grill-ui-validation','paused.png'))},(await win.webContents.capturePage()).toPNG());const second=new BrowserWindow({show:false,webPreferences:{contextIsolation:true,backgroundThrottling:false,offscreen:true,preload:${JSON.stringify(join(temporary,'preload.cjs'))}}});await second.loadFile(${JSON.stringify(join(temporary,'index.html'))});const exec=(w,code)=>w.webContents.executeJavaScript(code);const pause=()=>new Promise(r=>setTimeout(r,300));const show="window.show({id:'two',draftScope:'shared',grill:{interaction:'inline-v1',questionId:'two'}})";await Promise.all([exec(win,show),exec(second,show)]);await pause();const input=text=>"(()=>{const e=document.querySelector('textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(e,"+JSON.stringify(text)+");e.dispatchEvent(new Event('input',{bubbles:true}));})()";await exec(win,input('window A'));await pause();await exec(second,input('window B'));await pause();if(!await exec(second,"document.querySelector('[role=alert]').textContent.includes('其他窗口')"))throw Error('Two-window conflict missing');await exec(second,"document.querySelector('[role=alert] button').click()");await pause();if(await exec(second,"document.querySelector('textarea').value")!=='window A')throw Error('Explicit remote load failed');await exec(win,"window.respondMode='defer';document.querySelector('[data-grill-submit-answer]').click()");await pause();await exec(second,input('new B'));await pause();await exec(win,"window.pending.shift()(true)");await pause();await exec(second,"window.unmount()");await pause();await exec(second,show);await pause();if(await exec(second,"document.querySelector('textarea').value")!=='new B')throw Error('Late response cleared other window');second.destroy();if(network.length)throw Error('Unexpected network');console.log('GRILL_UI_RESULTS '+JSON.stringify({results,inline,narrow,taskBar,twoWindows:'conflict, explicit load, late clear protected',network}));app.exit(0);}catch(e){console.error(e.stack);app.exit(1);}finally{win?.destroy();}});`;
    await writeFile(join(temporary,'runner.cjs'),runner);
    const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
    const run=await new Promise((resolve,reject)=>{
      child=spawn(createRequire(import.meta.url)('electron'),[join(temporary,'runner.cjs')],{env,windowsHide:true});let output='';
      const timer=setTimeout(()=>{child.kill();reject(Error('Electron timeout '+output));},100000);
      child.stdout.on('data',d=>output+=d);child.stderr.on('data',d=>output+=d);
      child.on('error',e=>{clearTimeout(timer);reject(e)});child.on('close',code=>{clearTimeout(timer);resolve({code,output})});
    });
    console.log(run.output);assert.equal(run.code,0,run.output);assert.match(run.output,/GRILL_UI_RESULTS/);
  } finally {if(child&&child.exitCode===null)child.kill();await rm(temporary,{recursive:true,force:true,maxRetries:4,retryDelay:150});}
});
