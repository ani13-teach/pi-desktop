import {averageTokenRate} from './generation-metrics';
import {formatModelLabel,getModelName} from './model-label';
import {getAssistantErrorMessage} from './message-display';
import type {AssistantMessage} from './types';
export function formatUsage(usage: {input:number;output:number;cacheRead:number;cacheWrite:number;cost?:{total:number}}):string{
  const parts=[];
  if(usage.input)parts.push(`${usage.input.toLocaleString()} in`);
  if(usage.output)parts.push(`${usage.output.toLocaleString()} out`);
  if(usage.cacheRead)parts.push(`${usage.cacheRead.toLocaleString()} cache R`);
  if(usage.cacheWrite)parts.push(`${usage.cacheWrite.toLocaleString()} cache W`);
  if(usage.cost?.total)parts.push(`$${usage.cost.total.toFixed(4)}`);
  return parts.join(' · ');
}
export function buildMessageMetadata(message:AssistantMessage,isStreaming:boolean,modelNames?:Record<string,string>,providerNames?:Record<string,string>){
  const average=isStreaming?null:averageTokenRate(message.generationSummary);
  const estimate=message.generationMetrics?.estimatedTokens;
  return {modelLabel:message.model?formatModelLabel(getModelName(message.provider,message.model,modelNames),message.provider?(providerNames?.[message.provider]??message.provider):undefined):'',usage:!isStreaming&&message.usage?formatUsage(message.usage):'',average:average===null?null:`${message.generationSummary?.estimated?'≈':''}${average.toFixed(1)} t/s`,averageEstimated:message.generationSummary?.estimated===true,estimatedTokens:isStreaming&&typeof estimate==='number'&&Number.isFinite(estimate)?Math.round(estimate):0,error:getAssistantErrorMessage(message,{isStreaming})};
}
