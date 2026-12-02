export interface CompactResultInfo{reason:'manual'|'threshold'|'overflow'|'auto'|string;tokensBefore:number;estimatedTokensAfter:number;}
export function readCompactResult(result:unknown,reason:string):CompactResultInfo|null{
 if(!result||typeof result!=='object')return null;
 const value=result as {tokensBefore?:unknown;estimatedTokensAfter?:unknown};
 if(typeof value.tokensBefore!=='number'||typeof value.estimatedTokensAfter!=='number')return null;
 return {reason,tokensBefore:value.tokensBefore,estimatedTokensAfter:value.estimatedTokensAfter};
}
export function formatTokenCount(tokens:number):string{
 if(tokens>=1_000_000)return `${(tokens/1_000_000).toFixed(1)}M`;
 if(tokens>=1_000)return `${Math.round(tokens/1_000)}k`;
 return tokens.toLocaleString();
}
export function formatCompactResult(result:CompactResultInfo|null|undefined,t:(key:string,params?:Record<string,string|number>)=>string):string|null{
 if(!result)return null;
 const saved=Math.max(0,result.tokensBefore-result.estimatedTokensAfter);
 return `${result.reason&&result.reason!=='manual'?`${result.reason[0].toUpperCase()}${result.reason.slice(1)} `:t('chat.compacted')} ${formatTokenCount(result.tokensBefore)} -> ${formatTokenCount(result.estimatedTokensAfter)} tokens (${t('chat.tokensSaved',{saved:formatTokenCount(saved)})})`;
}
