import type {AssistantMessage,BashExecutionMessage,ToolCallContent,ToolResultMessage} from '../lib/types';
import {bashExecutionTools} from '../lib/bash-execution-display';
import {normalizeStreamingToolCalls,normalizeToolCalls} from '../lib/normalize';
import {getToolCallInputText,getToolPreview,getResultDiff,isSubagentToolDetails,getToolCallDuration} from '../lib/tool-call-display';
import {isEditToolName} from '../lib/tool-names';
import {parseUnifiedPatch} from '../lib/patch';
import {extractTurnWrittenFiles} from '../lib/turn-written-files';
import {getFileName} from '../lib/file-paths';
import {getFileIconName} from '../lib/file-icon-name';
function record(value:unknown):value is Record<string,unknown>{return !!value&&typeof value==='object'&&!Array.isArray(value);}
export function nativeToolUi(request:Record<string,unknown>){
  if(!Array.isArray(request.items))throw new TypeError('Tool items must be an array');
  const pairs=new Map<string,{block:ToolCallContent;result?:ToolResultMessage}>();
  const items=request.items.map(value=>{
    if(!record(value)||!Number.isSafeInteger(value.index)||Number(value.index)<0||!Number.isSafeInteger(value.blockIndex)||Number(value.blockIndex)<0)throw new TypeError('Invalid tool display item');
    const shellMessage=record(value.message)&&value.message.role==='bashExecution'?value.message:undefined;
    const shell=!!shellMessage;
    if(shellMessage&&(typeof shellMessage.command!=='string'||typeof shellMessage.output!=='string'||(shellMessage.exitCode!==undefined&&!Number.isFinite(shellMessage.exitCode))||(value.fullOutput!==undefined&&typeof value.fullOutput!=='string')))throw new TypeError('Invalid shell display item');
    const pair=shellMessage?bashExecutionTools(shellMessage as unknown as BashExecutionMessage,typeof value.fullOutput==='string'?value.fullOutput:undefined):undefined;
    const original=pair?.block??value.block;
    if(!record(original)||original.type!=='toolCall')throw new TypeError('Invalid tool display item');
    const message={role:'assistant',content:[original]} as unknown as AssistantMessage;
    const normalized=value.streaming===true?normalizeStreamingToolCalls(message):normalizeToolCalls(message);
    const block=(normalized as AssistantMessage).content[0] as ToolCallContent;
    if(!shell&&value.result!==undefined&&(!record(value.result)||!Array.isArray(value.result.content)))throw new TypeError('Invalid tool result');
    const result=shell?pair?.result:value.result as ToolResultMessage|undefined;
    if(!shell)pairs.set(`${value.index}:${value.blockIndex}`,{block,result});
    const expanded=value.expanded===true,isError=result?.isError??false;
    const diff=expanded&&result&&!isError?getResultDiff(result):null;
    const text=expanded&&result?result.content.filter(part=>part.type==='text').map(part=>part.text).join('\n'):undefined;
    const details=result?.details;
    return {index:value.index,blockIndex:value.blockIndex,id:block.toolCallId,name:block.toolName,preview:getToolPreview(block),streaming:block.rawInput!==undefined,isError,hasResult:!!result,showInput:block.rawInput!==undefined||!isEditToolName(block.toolName),duration:shell?undefined:getToolCallDuration(typeof value.timestamp==='number'?value.timestamp:undefined,result?.timestamp),...(isSubagentToolDetails(details)?{sessionId:details.sessionId}:{}),...(expanded?{input:getToolCallInputText(block),...(result?{text,isEmpty:text?.trim()===''||text?.trim()==='(no output)',images:result.content.filter(part=>part.type==='image')}:{}),...(diff?{diff:{text:diff.text,files:parseUnifiedPatch(diff.text)}}:{})}:{})};
  });
  if(request.writtenTurns===undefined)return {items};
  if(!Array.isArray(request.writtenTurns)||(request.cwd!==undefined&&typeof request.cwd!=='string'))throw new TypeError('Invalid written-file request');
  const written=request.writtenTurns.map(turn=>{
    if(!record(turn)||!Number.isSafeInteger(turn.index)||Number(turn.index)<0||!Array.isArray(turn.tools))throw new TypeError('Invalid written-file turn');
    const content:ToolCallContent[]=[],results=new Map<string,ToolResultMessage>();
    for(const ref of turn.tools){
      if(!record(ref)||!Number.isSafeInteger(ref.index)||!Number.isSafeInteger(ref.blockIndex)||Number(ref.index)<0||Number(ref.blockIndex)<0)throw new TypeError('Invalid written-file reference');
      const pair=pairs.get(`${ref.index}:${ref.blockIndex}`);if(!pair)continue;content.push(pair.block);if(pair.result)results.set(pair.block.toolCallId,pair.result);
    }
    return {index:turn.index,files:extractTurnWrittenFiles(content,results,request.cwd as string|undefined).map(file=>({...file,name:getFileName(file.filePath),icon:getFileIconName(getFileName(file.filePath))}))};
  });
  return {items,written};
}
