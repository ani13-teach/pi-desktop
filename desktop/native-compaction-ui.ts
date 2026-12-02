import {parseCompactionSummary} from '../lib/compaction-summary';
export function nativeCompactionUi(params:Record<string,unknown>){
 if(!Array.isArray(params.messages))throw new Error('Invalid compaction messages');
 return {messages:params.messages.map(item=>{if(!item||typeof item!=='object'||Array.isArray(item))throw new Error('Invalid compaction message');const value=item as Record<string,unknown>;if(!Number.isSafeInteger(value.index)||(value.index as number)<0||typeof value.summary!=='string')throw new Error('Invalid compaction message');return {index:value.index,...parseCompactionSummary(value.summary)};})};
}
