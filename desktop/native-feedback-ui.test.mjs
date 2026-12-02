import assert from 'node:assert/strict';
import test from 'node:test';
import {createJiti} from 'jiti';
const jiti=createJiti(import.meta.url,{tsconfigPaths:true});
const {nativeComposerUi}=await jiti.import('./native-composer-ui.ts');
const {formatCompactResult}=await jiti.import('../lib/compaction-display.ts');
const {getLocalePlugin}=await jiti.import('../lib/i18n/registry.ts');
test('feedback uses original locale result and retry parameters without trimming source errors',()=>{for(const locale of ['en','zh-CN','zh-TW']){const plugin=getLocalePlugin(locale),t=(key,values)=>{let text=plugin.messages[key]??key;for(const [name,value] of Object.entries(values??{}))text=text.replaceAll(`{${name}}`,String(value));return text;};const result={tokensBefore:12345,estimatedTokensAfter:1234};const value=nativeComposerUi({operation:'run-feedback',locale,result,reason:'threshold',retry:{attempt:2,maxAttempts:3,errorMessage:'  HTTP 503 中文\nsecond  '}});assert.equal(value.compactResult,formatCompactResult({...result,reason:'threshold'},t));assert.equal(value.retry,t('chat.retrying',{attempt:2,max:3}));assert.equal(value.retryError,'  HTTP 503 中文\nsecond  ');}});
test('empty feedback stays absent and malformed retry or result fails',()=>{assert.deepEqual(nativeComposerUi({operation:'run-feedback',locale:'zh-CN'}),{compactResult:null,retry:null,retryError:null});for(const params of [{locale:'bad'},{locale:'en',result:{}},{locale:'en',retry:{attempt:'1',maxAttempts:3}},{locale:'en',retry:{attempt:1,maxAttempts:Infinity}},{locale:'en',retry:{attempt:1,maxAttempts:3,errorMessage:2}}])assert.throws(()=>nativeComposerUi({operation:'run-feedback',...params}));});
