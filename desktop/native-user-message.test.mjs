import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";
const jiti=createJiti(import.meta.url);
const {nativeUserMessage,nativeModelTestSummary,nativeModelCatalogSummary}=await jiti.import('./native-user-message.ts');
const {formatModelTestSummary}=await jiti.import('../lib/model-diagnostic-display.ts');
const {getLocalePlugin}=await jiti.import('../lib/i18n/registry.ts');
const {localizeUserMessage}=await jiti.import('../lib/i18n/user-message.ts');
for(const locale of ['en','zh-CN','zh-TW'])test(`native user messages follow original ${locale}`,()=>{
 for(const message of ['fixture-discovery-503','fixture-connection-503','HTTP 503','HTTP 401','Connection lost','ETIMEDOUT','Invalid settings response','Error invoking remote method \'test\': Error: HTTP 403'])assert.equal(nativeUserMessage({locale,message}),localizeUserMessage(message,locale));
 assert.ok(!nativeUserMessage({locale,message:'secret=never-show-private-payload'}).includes('never-show-private-payload'));
});
test('model connection summary preserves original status, response and error details',()=>{for(const locale of ['en','zh-CN','zh-TW'])for(const state of [{phase:'idle'},{phase:'testing'},{phase:'success',latencyMs:125,status:200,responseText:'OK 中文'},{phase:'error',latencyMs:327,status:503,message:'503: fixture-connection-503'}]){const plugin=getLocalePlugin(locale);assert.equal(nativeModelTestSummary({locale,state}),formatModelTestSummary(state,key=>plugin.messages[key]??key));}assert.ok(nativeModelTestSummary({locale:'en',state:{phase:'error',status:503,message:'fixture detail'}}).includes('fixture detail'));});
test('catalog summary preserves original price provenance and empty-field result',()=>{for(const locale of ['en','zh-CN','zh-TW']){for(const price of [{status:'reliable',method:'provider',providerName:'Fixture',support:1,total:1},{status:'reliable',method:'base-url',providerId:'fixture',support:1,total:1},{status:'reliable',method:'consensus',support:7,total:10},{status:'unreliable',reason:'no-exact-match',support:0,total:0},{status:'unreliable',reason:'conflict',support:2,total:8}]){const recommendation={price};const text=nativeModelCatalogSummary({locale,recommendation,appliedCount:3,providerName:'fallback'});assert.ok(text.includes(' · '));assert.ok(nativeModelCatalogSummary({locale,recommendation,appliedCount:1,providerName:'fallback',countTemplate:true}).includes('{count}'));assert.ok(!nativeModelCatalogSummary({locale,recommendation,appliedCount:0,providerName:'fallback'}).includes('{count}'));}}});
test('model connection summary rejects invalid state and non-finite values',()=>{for(const state of [{phase:'unknown'},{phase:'success',latencyMs:Infinity},{phase:'error',message:2}])assert.throws(()=>nativeModelTestSummary({locale:'en',state}));});
test('native message input is bounded and locale-checked',()=>{for(const input of [null,[],{locale:'bad',message:'test'},{locale:'en',message:42},{locale:'en',message:'x'.repeat(65537)}])assert.throws(()=>nativeUserMessage(input));});
