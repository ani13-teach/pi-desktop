import {buildMessageMetadata} from '../lib/message-metadata-display';
import {nativeCompactionUi} from './native-compaction-ui';
import type {AssistantMessage} from '../lib/types';
function record(value:unknown):value is Record<string,unknown>{return !!value&&typeof value==='object'&&!Array.isArray(value);}
function finite(value:unknown){return typeof value==='number'&&Number.isFinite(value);}
function names(value:unknown):value is Record<string,string>{return record(value)&&Object.values(value).every(item=>typeof item==='string');}
export function nativeMessageUi(params:Record<string,unknown>){
 if(!Array.isArray(params.messages)||!names(params.modelNames)||!names(params.providerNames))throw new Error('Invalid message metadata');
 const compactions=nativeCompactionUi({messages:params.compactions??[]}).messages;
 return {messages:[...params.messages.map(item=>{
  if(!record(item)||!Number.isInteger(item.index)||(item.index as number)<0||typeof item.streaming!=='boolean'||!record(item.message))throw new Error('Invalid message metadata');
  const message=item.message;
  if(message.role!=='assistant'||typeof message.model!=='string'||typeof message.provider!=='string'||(message.errorMessage!==undefined&&typeof message.errorMessage!=='string')||(message.stopReason!==undefined&&typeof message.stopReason!=='string'))throw new Error('Invalid assistant metadata');
  if(message.usage!==undefined&&(!record(message.usage)||!['input','output','cacheRead','cacheWrite'].every(key=>finite((message.usage as Record<string,unknown>)[key]))||(message.usage.cost!==undefined&&(!record(message.usage.cost)||!finite(message.usage.cost.total)))))throw new Error('Invalid assistant usage');
  if(message.generationMetrics!==undefined&&(!record(message.generationMetrics)||!finite(message.generationMetrics.estimatedTokens)))throw new Error('Invalid generation progress');
  if(message.generationSummary!==undefined&&(!record(message.generationSummary)||!finite(message.generationSummary.durationMs)||!finite(message.generationSummary.outputTokens)||typeof message.generationSummary.estimated!=='boolean'))throw new Error('Invalid generation summary');
  return {index:item.index,...buildMessageMetadata(message as unknown as AssistantMessage,item.streaming as boolean,params.modelNames as Record<string,string>,params.providerNames as Record<string,string>)};
 }),...compactions]};
}
