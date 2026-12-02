import assert from 'node:assert/strict';
import test from 'node:test';
import {createJiti} from 'jiti';
const jiti=createJiti(import.meta.url,{tsconfigPaths:true});
const {nativeComposerUi}=await jiti.import('./native-composer-ui.ts');
const {EXPORT_PREVIEW_CSP,isExportPreviewRequestAllowed}=await jiti.import('./navigation.ts');
test('native export operation is removed while original read-only export policy remains',()=>{for(const sessionId of ['fixture-1','a.b_c','01234567-89ab-cdef']){assert.throws(()=>nativeComposerUi({operation:'session-export',sessionId}));assert.ok(isExportPreviewRequestAllowed('GET',`/api/sessions/${sessionId}/export?inline=1`));}assert.ok(EXPORT_PREVIEW_CSP.includes("connect-src 'none'"));assert.ok(EXPORT_PREVIEW_CSP.includes("frame-src 'none'"));assert.ok(EXPORT_PREVIEW_CSP.includes("form-action 'none'"));});
test('export rejects traversal separators unicode query and absent ids',()=>{for(const sessionId of ['', '..','a..b','a/b','../other','中文','a?inline=1','a#test','a%2Ftest',null,4])assert.throws(()=>nativeComposerUi({operation:'session-export',sessionId}));});
