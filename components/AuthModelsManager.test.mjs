import assert from "node:assert/strict";
import test from "node:test";
import {readFile, mkdtemp, writeFile, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {createRequire} from "node:module";
import {spawn} from "node:child_process";
import {build} from "esbuild";
import {createJiti} from "jiti";
const jiti = createJiti(import.meta.url, {tsconfigPaths:true});
const {authModelMessages} = await jiti.import("../lib/i18n/messages/auth-models.ts");
const source = await readFile(new URL("./ModelsConfig.tsx",import.meta.url),"utf8");
const manager = await readFile(new URL("./AuthModelsManager.tsx",import.meta.url),"utf8");

test("auth list and credential detail have distinct sibling identifiers",()=>{
  assert.match(source, /AuthModelsManager key=\{\x60auth-models-\$\{providerId\}\x60\}/);
  assert.doesNotMatch(source, /AuthModelsManager key=\{providerId\}/);
});

test("save commits complete config with only edited selection lists and retains drafts on failure",()=>{
  assert.match(source,/JSON.stringify\(\{ config: nextConfig, authModelSelections: authSelections \}\)/);
  assert.match(source,/d\.partialSave \? "authModels.partialSave" : "authModels.saveFailed"/);
  assert.match(source,/window.dispatchEvent\(new Event\("pi-model-settings-changed"\)\)/);
  assert.match(source,/disabled=\{loading \|\| Boolean\(configLoadError\) \|\| saving \|\| savedOk \|\| invalidAuthContext \|\| authRefresh\?\.phase === "loading"\}/);
  assert.match(source,/if \(configLoadError\) return/);
  assert.match(manager,/aria-invalid=\{!valid\}/);
});

test("all auth management labels exist in every bundled language",()=>{
  const keys = [...manager.matchAll(/t\("authModels\.([^"]+)"/g)].map(match=>match[1]);
  for(const locale of ["zh-CN","zh-TW","en"]) {
    const messages=authModelMessages(locale);
    for(const key of keys) assert.ok(messages["authModels."+key], locale+" "+key);
    assert.ok(messages["authModels.contextHelp"]);
    assert.ok(messages["authModels.scopeHelp"]);
    assert.ok(messages["authModels.partialSave"]);
  }
});

test("model allowlist uses four aligned semantic columns and real draft actions", () => {
  assert.match(manager, /<table className="auth-model-table"/);
  assert.equal((manager.match(/<th scope="col">/g) ?? []).length, 4);
  assert.match(manager, /<td className="auth-model-id"><code title=\{model.id\}>\{model.id\}<\/code>/);
  assert.match(manager, /onClick=\{\(\) => selectShown\(true\)\}/);
  assert.match(manager, /onClick=\{\(\) => selectShown\(false\)\}/);
  assert.match(manager, /onContextChange\(model.id, ""\)/);
});

test("model settings keep a fixed footer, masked secrets and truthful provider status", () => {
  assert.ok(source.indexOf("</ConfigSplitView>") < source.indexOf("<ConfigFooter"));
  assert.match(source, /data-connected=\{provider.loggedIn\}/);
  assert.match(source, /data-connected=\{provider.configured\}/);
  assert.match(source, /new EventSource\(`/);
  assert.match(source, /type="password"/);
  assert.doesNotMatch(source, /type=\{visible|cardStyle|inputStyle/);
});

// This fixture intercepts all traffic and never reads or writes user configuration.
test("rendered model settings preserve drafts, OAuth, custom editors and responsive layout", {timeout: 60000}, async () => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const dir = await mkdtemp(join(tmpdir(), "pi-model-settings-test-"));
  const css = await readFile(new URL("../app/settings.css", import.meta.url), "utf8")
    + await readFile(new URL("../renderer/models-settings.css", import.meta.url), "utf8");
  const fixture = `
    import React from 'react';
    import {createRoot} from 'react-dom/client';
    import {ModelsConfig} from './components/ModelsConfig';
    import {I18nProvider} from './hooks/useI18n';
    localStorage.clear();
    localStorage.setItem('pi-locale', 'en');
    localStorage.setItem('pi-desktop:settings-navigation', JSON.stringify({selections:{models:JSON.stringify({type:'oauth',providerId:'openai-codex'})}}));
    const models = [
      {id:'alpha-model',name:'Alpha Model',contextWindow:128000},
      {id:'beta-model-with-a-very-long-id-that-must-wrap',name:'Beta Model',contextWindow:200000},
      {id:'gamma-model',name:'Gamma Model',contextWindow:64000}
    ];
    window.fixture = {requests:[],login:null,loggedIn:true,saveFail:false,opened:[],refreshFail:false};
    window.open = url => {window.fixture.opened.push(url);return null;};
    window.EventSource = class {
      constructor(url){this.url=url;window.fixture.login=this;}
      close(){this.closed=true;}
      emit(data){this.onmessage({data:JSON.stringify(data)});}
    };
    window.fetch = async (url, options={}) => {
      const body=options.body?JSON.parse(options.body):undefined;
      window.fixture.requests.push({url,method:options.method||'GET',body});
      let result;
      if(url==='/api/models-config' && options.method==='PUT') {
        if(window.fixture.saveFail)return {ok:false,status:500,json:async()=>({error:'fixture-failed'})};
        result={success:true};
      } else if(url==='/api/models-config')result={providers:{custom:{api:'anthropic-messages',baseUrl:'https://fixture.invalid/v1',apiKey:'masked-fixture-secret',models:[{id:'custom-model',name:'Custom Model',contextWindow:128000}]},'openai-codex':{modelOverrides:{'gamma-model':{contextWindow:64000}}}}};
      else if(url==='/api/auth/providers')result={oauthProviders:[{id:'openai-codex',name:'OpenAI Codex',loggedIn:window.fixture.loggedIn,usesCallbackServer:true}],apiKeyProviders:[{id:'openai',displayName:'OpenAI',configured:true,modelCount:3}]};
      else if(url==='/api/models-config/auth-models' && options.method==='POST'){
        if(window.fixture.refreshFail)return {ok:false,status:502,json:async()=>({error:'fixture-refresh-failed'})};
        await new Promise(resolve=>{window.fixture.finishRefresh=resolve;});
        if(!models.some(m=>m.id==='new-model'))models.push({id:'new-model',name:'New Model',contextWindow:256000});
        result={providers:{'openai-codex':{models,selectedIds:models.map(m=>m.id)},openai:{models,selectedIds:models.map(m=>m.id)}}};
      }
      else if(url==='/api/models-config/auth-models')result={providers:{'openai-codex':{models,selectedIds:models.map(m=>m.id)},openai:{models,selectedIds:models.map(m=>m.id)}}};
      else if(url==='/api/auth/logout/openai-codex'){window.fixture.loggedIn=false;result={success:true};}
      else if(url==='/api/models-config/test')result={ok:true,latencyMs:12,status:200,responseText:'fixture'};
      else if(url==='/api/models-config/discover')result={models:[{id:'discovered-model',name:'Discovered Model'}],endpoint:'fixture'};
      else if(url.startsWith('/api/models-config/catalog?'))result={recommendation:{preset:{name:'Catalog Model',maxTokens:8192},price:{status:'unreliable',reason:'no-exact-match'}}};
      else throw new Error('Unexpected fixture request: '+url);
      return {ok:true,status:200,json:async()=>JSON.parse(JSON.stringify(result))};
    };
    createRoot(document.getElementById('root')).render(<I18nProvider><ModelsConfig embedded onClose={()=>{}} /></I18nProvider>);
  `;
  try {
    const bundle=await build({stdin:{contents:fixture,resolveDir:root,loader:'tsx'},write:false,bundle:true,platform:'browser',format:'iife',jsx:'automatic',alias:{'@':root},define:{'process.env.NODE_ENV':'"production"'}});
    await writeFile(join(dir,'fixture.js'),bundle.outputFiles[0].text.replaceAll('/provider-icons.svg#', './provider-icons.svg#'));
    await writeFile(join(dir,'provider-icons.svg'),await readFile(join(root,'public/provider-icons.svg')));
    await writeFile(join(dir,'index.html'),`<!doctype html><html><head><meta charset="UTF-8"><style>:root{--bg:#17191c;--bg-panel:#202329;--border:#363b43;--accent:#80b7fa;--accent-contrast:#10151c;--text:#edf0f4;--text-muted:#afb7c3;--text-dim:#afb7c3;--bg-hover:#2c323b;--bg-selected:#34465d;--font-mono:Consolas,monospace}body{margin:0;font-family:Arial,sans-serif;background:var(--bg)}#root{height:100vh}*{box-sizing:border-box}${css}</style></head><body><div id="root"></div><script src="./fixture.js"></script></body></html>`);
    const checks=async function(){
      const assert=(v,m)=>{if(!v)throw new Error(m);};
      const $=s=>document.querySelector(s), all=s=>[...document.querySelectorAll(s)];
      const settle=()=>new Promise(r=>setTimeout(r,60));
      const wait=async(fn)=>{for(let i=0;i<100;i++){if(fn())return;await settle();}throw new Error('UI wait timed out');};
      const click=async(text,scope=document)=>{const buttons=[...scope.querySelectorAll('button')];const b=buttons.find(b=>b.textContent.trim()===text)||buttons.find(b=>b.textContent.trim().startsWith(text+'('));assert(b,'Missing button '+text);b.click();await settle();};
      const input=(el,value)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));};
      await wait(()=>all('.auth-model-row').length===3);
      assert($('.models-provider-heading h2').textContent==='OpenAI Codex','Provider title');
      assert($('.models-connection-status').dataset.connected==='true','Real connected status');
      assert(all('.auth-model-table th').length===4,'Four table columns');
      assert(all('.auth-model-row')[0].children.length===4,'Four data cells');
      assert($('.config-sidebar').getBoundingClientRect().width===240,'240px sidebar');
      assert(parseFloat(getComputedStyle($('.auth-model-name strong')).fontSize)===14,'Readable model text');
      const table=$('.auth-model-manager');
      input($('.auth-model-search input'),'Alpha');await settle();
      assert(all('.auth-model-row').length===1,'Search matches name');
      await click('Deselect results',table);
      assert(!$('.auth-model-choice input').checked,'Deselect filtered results');
      input($('.auth-model-search input'),'');await settle();
      assert(all('.auth-model-choice input:checked').length===2,'Other selections retained');
      await click('Select all',table);
      assert(all('.auth-model-choice input:checked').length===3,'Select all');
      input($('.auth-model-context input'),'256000');await settle();
      window.fixture.refreshFail=true;
      await click('Get new models',table);
      assert(table.querySelector('[role=alert]'),'Refresh failure surfaced');
      assert(all('.auth-model-row').length===3,'Refresh failure keeps list');
      assert($('.auth-model-context input').value==='256000','Refresh failure keeps context draft');
      window.fixture.refreshFail=false;
      await click('Get new models',table);
      const fetching=[...table.querySelectorAll('button')].find(b=>b.textContent==='Fetching…');
      assert(fetching?.disabled,'Fetching button is disabled');
      assert(all('.auth-model-row').length===3,'Fetching keeps list');
      fetching.click();await settle();
      assert(window.fixture.requests.filter(r=>r.url==='/api/models-config/auth-models'&&r.method==='POST').length===2,'Duplicate refresh prevented');
      window.fixture.finishRefresh();await settle();
      assert(all('.auth-model-row').length===4,'New model appears');
      assert(!all('.auth-model-choice input')[3].checked,'New model is not auto-selected');
      assert(all('.auth-model-choice input:checked').length===3,'Existing selections retained');
      assert($('.auth-model-context input').value==='256000','Refresh keeps context draft');
      assert(table.textContent.includes('Found 1 new models'),'New-model count feedback');
      const refreshRequest=window.fixture.requests.filter(r=>r.method==='POST').at(-1);
      assert(refreshRequest.body.providerId==='openai-codex','Only selected provider refreshed');
      all('.auth-model-choice input')[3].click();await settle();
      assert(all('.auth-model-choice input:checked').length===4,'New model can be selected before another refresh');
      await click('Get new models',table);
      window.fixture.finishRefresh();await settle();
      assert(table.textContent.includes('No new models found'),'Unchanged catalog feedback');
      assert(all('.auth-model-choice input:checked').length===4,'Selection draft survives another refresh');
      input($('.auth-model-context input'),'0');await settle();
      assert($('.auth-model-context input').getAttribute('aria-invalid')==='true','Context validation');
      assert($('.config-footer .config-button-primary').disabled,'Invalid draft blocks save');
      input($('.auth-model-context input'),'256000');await settle();
      window.fixture.saveFail=true;
      $('.config-footer .config-button-primary').click();await settle();
      assert($('.config-footer [role=alert]'),'Failure surfaced');
      assert($('.auth-model-context input').value==='256000','Failed save retains draft');
      window.fixture.saveFail=false;
      $('.config-footer .config-button-primary').click();await settle();
      const saved=window.fixture.requests.filter(r=>r.method==='PUT').at(-1);
      assert(saved.body.config.providers['openai-codex'].modelOverrides['alpha-model'].contextWindow===256000,'Context draft saved');
      assert(saved.body.config.desktopModelSelections['openai-codex'].includes('new-model'),'New model selection saved');
      await click('Reset',all('.auth-model-row')[0]);
      assert($('.auth-model-context input').value==='','Reset draft');
      await click('Disconnect');
      assert($('.models-connection-status').dataset.connected==='false','Disconnected status from refresh');
      assert(all('.config-sidebar-item').some(b=>b.textContent==='OpenAI Codex'),'Selected disconnected provider stays discoverable');
      await click('Login');
      assert(window.fixture.login.url==='/api/auth/login/openai-codex','Real OAuth route');
      window.fixture.login.emit({type:'device_code',userCode:'TEST-CODE',verificationUri:'https://fixture.invalid/auth'});await settle();
      assert(document.body.textContent.includes('TEST-CODE'),'Device flow rendered');
      assert(window.fixture.opened.length===1,'Verification page opening retained');
      window.fixture.loggedIn=true;window.fixture.login.emit({type:'success'});await settle();
      assert($('.models-connection-status').dataset.connected==='true','Success refreshes provider status');
      await click('custom',$('.config-sidebar'));
      assert($('.models-input[type=password]').value==='masked-fixture-secret','Custom secret is masked');
      assert(!document.body.textContent.includes('masked-fixture-secret'),'Secret not rendered as text');
      $('.models-provider-advanced summary').click();await settle();
      assert($('.models-provider-advanced').open,'Provider advanced editor retained');
      await click('Import models…');
      await wait(()=>$('.models-discovery-list'));
      $('.models-discovery-list input[type=checkbox]').click();await settle();
      const add=[...$('.models-discovery').querySelectorAll('button')].find(b=>/Add selected/.test(b.textContent));
      assert(add&&!add.disabled,'Discovery selection add enabled');add.click();await settle();
      assert(all('.config-sidebar-item').some(b=>b.textContent.includes('discovered-model')),'Discovered model added to draft');
      await click('custom-model',$('.config-sidebar'));
      const cache=()=>$('select[aria-label="Cache duration"]');
      const selectCache=async value=>{cache().value=value;cache().dispatchEvent(new Event('change',{bubbles:true}));await settle();};
      const saveCache=async()=>{await wait(()=>!$('.config-footer .config-button-primary').disabled);$('.config-footer .config-button-primary').click();await settle();};
      assert(cache()&&cache().value==='','Existing models follow application default');
      const selectApi=async value=>{const el=$('#model-advanced-settings select');el.value=value;el.dispatchEvent(new Event('change',{bubbles:true}));await settle();};
      $('.models-advanced-toggle').click();await settle();
      await selectApi('openai-completions');
      assert(!cache(),'Cache duration hidden for other APIs');
      await selectApi('');
      assert(cache(),'Cache duration follows provider API');
      $('.models-advanced-toggle').click();await settle();
      assert([...cache().options].map(o=>o.textContent).join('|')==='Use application default|5 minutes|1 hour','Cache duration choices');
      await selectCache('short');
      window.fixture.saveFail=true;
      await saveCache();
      assert($('.config-footer [role=alert]')&&cache().value==='short','Failed save retains cache draft');
      window.fixture.saveFail=false;
      await saveCache();
      assert(window.fixture.requests.filter(r=>r.method==='PUT').at(-1).body.config.providers.custom.models[0].desktopCacheRetention==='short','Five-minute cache saved per model');
      await selectCache('long');
      await saveCache();
      assert(window.fixture.requests.filter(r=>r.method==='PUT').at(-1).body.config.providers.custom.models[0].desktopCacheRetention==='long','One-hour cache saved per model');
      await selectCache('');
      await saveCache();
      assert(!Object.hasOwn(window.fixture.requests.filter(r=>r.method==='PUT').at(-1).body.config.providers.custom.models[0],'desktopCacheRetention'),'Default removes cache override');
      await selectCache('long');
      await click('Test');
      assert($('.config-detail-actions').textContent.includes('12ms'),'Mocked connection test feedback');
      await click('Fill model details');
      assert(all('input[type=number]').some(el=>el.value==='8192'),'Catalog fills empty model fields');
      await click('Undo');
      assert(!all('input[type=number]').some(el=>el.value==='8192'),'Catalog undo retained');
      const advanced=$('.models-advanced-toggle');advanced.click();await settle();
      assert($('#model-advanced-settings'),'Model advanced controls retained');
      assert($('.config-detail').scrollWidth<=$('.config-detail').clientWidth+1,'Detail does not overflow');
      $('.config-detail').scrollTop=10000;await settle();
      assert($('.config-footer').getBoundingClientRect().bottom<=innerHeight+1,'Footer visible outside scroller');
      await click('custom',$('.config-sidebar'));
      input($('input[placeholder="provider-name"]'),'openai-codex');await settle();
      await click('Rename');
      assert($('.config-footer [role=alert]').textContent.includes('Provider ID already exists'),'Duplicate ID reports an error');
      assert($('.models-provider-heading h2').textContent==='custom','Duplicate ID does not change selection');
      input($('input[placeholder="provider-name"]'),'哈尔');await settle();
      await click('Rename');
      assert($('.models-provider-heading h2').textContent==='哈尔','Rename uses exact provider ID in the editor');
      assert(all('.config-sidebar-item').some(b=>b.textContent==='哈尔'),'Rename updates navigation');
      await wait(()=>!$('.config-footer .config-button-primary').disabled);
      $('.config-footer .config-button-primary').click();await settle();
      const renamed=window.fixture.requests.filter(r=>r.method==='PUT').at(-1).body.config;
      assert(renamed.providers['哈尔']&&!renamed.providers.custom,'Saved provider key is exactly the entered ID');
      assert(renamed.providers['哈尔'].apiKey==='masked-fixture-secret','Rename preserves the credential');
      assert(!Object.keys(renamed.providers).some(id=>id.startsWith('desktop-custom-')),'No generated provider IDs');
      await click('custom-model',$('.config-sidebar'));
      await click('Test');
      const tested=window.fixture.requests.filter(r=>r.url==='/api/models-config/test').at(-1);
      assert(tested.body.providerName==='哈尔','Connection test uses exact provider ID after rename');
      await click('OpenAI Codex',$('.config-sidebar'));
      assert($('.config-detail').scrollTop===0,'Changing provider restores header to view');
      await click('Add provider');
      assert($('.models-picker[role=dialog]'),'Provider picker dialog');
      input($('.models-picker-search input'),'no-such-provider');await settle();
      assert(!$('.models-picker-card'),'Provider filtering');
      $('.models-picker').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await settle();
      assert(!$('.models-picker'),'Escape dismisses picker');
      await click('custom-model',$('.config-sidebar'));
      assert(cache().value==='long','Cache selection survives navigation and rename');
      $('.config-detail').scrollTop=0;await settle();
      window.fixture.layoutCheck=()=>{
        assert(document.documentElement.scrollWidth<=innerWidth+1,'Page overflow');
        assert($('.config-detail').scrollWidth<=$('.config-detail').clientWidth+1,'Narrow detail overflow');
        assert($('.config-footer').getBoundingClientRect().bottom<=innerHeight+1,'Narrow footer visible');
      };
      window.fixture.layoutCheck();
      return {requests:window.fixture.requests.length};
    };
    const runner=`const {app,BrowserWindow}=require('electron');const fs=require('node:fs/promises');app.setPath('userData',${JSON.stringify(join(dir,'user-data'))});app.setPath('sessionData',${JSON.stringify(join(dir,'session-data'))});app.disableHardwareAcceleration();app.whenReady().then(async()=>{const win=new BrowserWindow({width:1080,height:800,show:false,webPreferences:{contextIsolation:true}});await win.loadFile(${JSON.stringify(join(dir,'index.html'))});try{const result=await win.webContents.executeJavaScript('('+${JSON.stringify(checks.toString())}+')()');for(const width of [1080,680,420]){win.setSize(width,800);await new Promise(r=>setTimeout(r,200));await win.webContents.executeJavaScript(${JSON.stringify('window.fixture.layoutCheck();document.querySelector(\'select[aria-label="Cache duration"]\').scrollIntoView({block:"center"})')});await new Promise(r=>setTimeout(r,60));await fs.writeFile(${JSON.stringify(dir)}+'/models-'+width+'.png',(await win.webContents.capturePage()).toPNG());}await win.webContents.executeJavaScript("[...document.querySelectorAll('.config-sidebar-item')].find(b=>b.textContent==='OpenAI Codex').click()");for(const width of [1080,680,420]){win.setSize(width,800);await new Promise(r=>setTimeout(r,200));await win.webContents.executeJavaScript("document.querySelector('.auth-model-manager').scrollIntoView({block:'start'});if(document.querySelector('.config-detail').scrollWidth>document.querySelector('.config-detail').clientWidth+1)throw new Error('Model manager overflow')");await new Promise(r=>setTimeout(r,60));await fs.writeFile(${JSON.stringify(dir)}+'/auth-models-'+width+'.png',(await win.webContents.capturePage()).toPNG());}console.log('MODEL_UI_OK '+JSON.stringify(result));app.quit();}catch(error){console.error(error.stack);app.exit(1);}});`;
    await writeFile(join(dir,'runner.cjs'),runner);
    const require=createRequire(import.meta.url);
    const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
    const result=await new Promise((done,reject)=>{
      const child=spawn(require('electron'),[join(dir,'runner.cjs')],{env,windowsHide:true});let output='';
      child.stdout.on('data',data=>output+=data);child.stderr.on('data',data=>output+=data);child.on('error',reject);child.on('close',code=>done({code,output}));
    });
    assert.equal(result.code,0,result.output);
    assert.match(result.output,/MODEL_UI_OK/);
    console.log('Model settings screenshots: '+dir);
  } catch(error) {
    await rm(dir,{recursive:true,force:true});
    throw error;
  }
});
