import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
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
import {I18nProvider} from './hooks/useI18n';
const root=createRoot(document.getElementById('root'));
window.results=[];window.renderErrors=[];
window.addEventListener('error', e=>window.renderErrors.push(e.message));
window.addEventListener('unhandledrejection', e=>window.renderErrors.push(String(e.reason)));
const actions=[{kind:'answer',option:'只在我电脑上用'},{kind:'answer',option:'同事也要用'},{kind:'custom',option:'我来补充'},{kind:'edit',option:'返回上一项',targetId:'q0'},{kind:'pause',option:'暂停'}];
window.show=(overrides={})=>{
 const metadata={kind:'pi-grill-me',version:1,sessionId:'s',revision:'1',screen:'question',stages:[{id:'scope',title:'使用方式',status:'active'},{id:'flow',title:'整理流程',status:'pending'},{id:'review',title:'确认',status:'pending'}],stageId:'scope',questionId:'q1',body:'只在自己电脑上用，还是和同事一起用？\\n推荐：只在本地使用。',actions,...overrides.grill};
 const request={type:'extension_ui_request',method:'select',id:overrides.id||'q1',title:'先定使用方式',options:metadata.actions.map(a=>a.option),...overrides,grill:metadata};
 window.current=request;
 root.render(<I18nProvider><GrillDialog request={request} grill={metadata} onRespond={(request,response)=>window.results.push({id:request.id,...response})}/></I18nProvider>);
};window.unmount=()=>root.render(null);window.show();
`;

async function checks() {
  const results=[];
  const assert=(ok,message)=>{if(!ok)throw Error(message);};
  const tick=()=>new Promise(resolve=>setTimeout(resolve,40));
  const wait=async fn=>{for(let i=0;i<100;i++){if(fn())return;await tick();}throw Error('wait timed out');};
  const q=selector=>document.querySelector(selector);
  const all=selector=>Array.from(document.querySelectorAll(selector));
  const key=(target,value,extra={})=>target.dispatchEvent(new KeyboardEvent('keydown',{key:value,bubbles:true,cancelable:true,...extra}));
  const fresh=async overrides=>{window.results.length=0;window.show(overrides);await tick();};
  await wait(()=>q('[role=dialog]'));
  assert(all('[role=radio][aria-checked=true]').length===0,'No default answer');
  assert(q('[data-grill-submit-answer]').disabled,'Next must start disabled');
  assert(window.results.length===0,'Mount must not approve');
  q('[role=radio]').click();await tick();
  assert(all('[role=radio][aria-checked=true]').length===1,'Answer highlight');
  assert(window.results.length===0,'Selection must not submit');
  q('[data-grill-submit-answer]').click();q('[data-grill-submit-answer]').click();await tick();
  assert(window.results.length===1&&window.results[0].value==='只在我电脑上用','Explicit Next returns full option once');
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
  window.show({id:'narrow',grill:{stages:Array.from({length:12},(_,i)=>({id:String(i),title:'动态阶段标题'+i,status:i===2?'active':'pending'})),body:'上下文'.repeat(900),actions:[{kind:'answer',option:'长选项'.repeat(40)},{kind:'pause',option:'暂停'},{kind:'edit',option:'返回上一项',targetId:'q0'}]}});
  await new Promise(r=>setTimeout(r,100));
  const dialog=document.querySelector('[role=dialog]'),footer=document.querySelector('[data-grill-footer]'),scroll=document.querySelector('[data-grill-scroll]');
  if(document.documentElement.scrollWidth>innerWidth||dialog.scrollWidth>dialog.clientWidth+1)throw Error('Narrow horizontal overflow');
  const rect=footer.getBoundingClientRect();if(rect.bottom>innerHeight||rect.top<0)throw Error('Narrow footer invisible');
  if(scroll.scrollHeight<=scroll.clientHeight)throw Error('Narrow content not scrollable');
  return {width:innerWidth,height:innerHeight,stages:document.querySelectorAll('[data-grill-stage]').length};
}

test('native GrillDialog real Electron events, reviews and narrow layout', {timeout:60000}, async()=>{
  const temporary=await mkdtemp(join(tmpdir(),'pi-grill-dialog-'));let child;
  try {
    const bundle=await build({stdin:{contents:fixture,resolveDir:root,loader:'tsx'},bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',alias:{'@':root},define:{'process.env.NODE_ENV':'"production"'}});
    await writeFile(join(temporary,'fixture.js'),bundle.outputFiles[0].text);
    await writeFile(join(temporary,'index.html'),`<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}html,body,#root{height:100%;width:100%;margin:0}body{font:14px Arial;--bg:#18202b;--bg-panel:#263140;--text:#eee;--text-dim:#aaa;--text-muted:#bbb;--border:#465363;--accent:#27c4a0;--accent-contrast:#10241d}#root{position:relative}button:focus-visible{outline:2px solid var(--accent)}</style><div id="root"></div><script src="fixture.js"></script>`);
    const runner=`const {app,BrowserWindow}=require('electron');app.setPath('userData',${JSON.stringify(join(temporary,'user-data'))});app.setPath('sessionData',${JSON.stringify(join(temporary,'session-data'))});app.disableHardwareAcceleration();app.whenReady().then(async()=>{let win;try{win=new BrowserWindow({width:1000,height:760,show:false,webPreferences:{contextIsolation:true,backgroundThrottling:false,offscreen:true}});const network=[];win.webContents.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(d,cb)=>{network.push(d.url);cb({cancel:true})});await win.loadFile(${JSON.stringify(join(temporary,'index.html'))});const results=await win.webContents.executeJavaScript('('+${JSON.stringify(checks.toString())}+')()');win.setContentSize(320,540);const narrow=await win.webContents.executeJavaScript('('+${JSON.stringify(narrowChecks.toString())}+')()');if(network.length)throw Error('Unexpected network');console.log('GRILL_UI_RESULTS '+JSON.stringify({results,narrow,network}));app.exit(0);}catch(e){console.error(e.stack);app.exit(1);}finally{win?.destroy();}});`;
    await writeFile(join(temporary,'runner.cjs'),runner);
    const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
    const run=await new Promise((resolve,reject)=>{
      child=spawn(createRequire(import.meta.url)('electron'),[join(temporary,'runner.cjs')],{env,windowsHide:true});let output='';
      const timer=setTimeout(()=>{child.kill();reject(Error('Electron timeout '+output));},50000);
      child.stdout.on('data',d=>output+=d);child.stderr.on('data',d=>output+=d);
      child.on('error',e=>{clearTimeout(timer);reject(e)});child.on('close',code=>{clearTimeout(timer);resolve({code,output})});
    });
    console.log(run.output);assert.equal(run.code,0,run.output);assert.match(run.output,/GRILL_UI_RESULTS/);
  } finally {if(child&&child.exitCode===null)child.kill();await rm(temporary,{recursive:true,force:true,maxRetries:4,retryDelay:150});}
});
