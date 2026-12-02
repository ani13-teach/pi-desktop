import assert from 'node:assert/strict';
import test from 'node:test';
import {createJiti} from 'jiti';
const {readCompactResult,formatTokenCount,formatCompactResult}=await createJiti(import.meta.url).import('./compaction-display.ts');
const t=(key,params)=>key==='chat.compacted'?'已压缩':`节省 ${params.saved}`;
test('shared compact result keeps original numbers reason and absent handling',()=>{assert.deepEqual(readCompactResult({tokensBefore:12000,estimatedTokensAfter:1000,other:1},'manual'),{reason:'manual',tokensBefore:12000,estimatedTokensAfter:1000});for(const value of [null,undefined,{},1,{tokensBefore:'1',estimatedTokensAfter:2}])assert.equal(readCompactResult(value,'auto'),null);});
test('token formatting preserves exact original k and M boundaries',()=>{for(const [value,expected] of [[0,'0'],[999,'999'],[1000,'1k'],[1500,'2k'],[999999,'1000k'],[1000000,'1.0M'],[1234567,'1.2M']])assert.equal(formatTokenCount(value),expected);});
test('manual and automatic summaries preserve wording reason and nonnegative savings',()=>{assert.equal(formatCompactResult(null,t),null);assert.equal(formatCompactResult({reason:'manual',tokensBefore:12000,estimatedTokensAfter:1000},t),'已压缩 12k -> 1k tokens (节省 11k)');assert.equal(formatCompactResult({reason:'threshold',tokensBefore:900,estimatedTokensAfter:1000},t),'Threshold  900 -> 1k tokens (节省 0)');});
