import {normalizeCustomPanelLines} from "../lib/ansi";
import {buildAnsiDisplay} from "../lib/extension-status-display";
import {asBracketedPaste,toTerminalKeyData,type TerminalKeyEventLike} from "../lib/terminal-input";
export function nativeCustomUi(params:Record<string,unknown>){
 switch(params.operation){
  case "custom-display":{
   if(!Array.isArray(params.lines)||!params.lines.every(line=>typeof line==="string"))throw new Error("Invalid custom panel lines");
   const lines=normalizeCustomPanelLines(params.lines as string[]);return {display:buildAnsiDisplay(lines.join("\n")),summary:lines.find(line=>line.trim())?.trim()??""};
  }
  case "custom-key":{
   const event=params.event;if(!event||typeof event!=="object"||Array.isArray(event)||typeof (event as TerminalKeyEventLike).key!=="string"||["altKey","ctrlKey","metaKey","shiftKey"].some(key=>typeof (event as Record<string,unknown>)[key]!=="boolean"))throw new Error("Invalid custom key");
   return {data:toTerminalKeyData(event as TerminalKeyEventLike)};
  }
  case "custom-paste":if(typeof params.text!=="string")throw new Error("Invalid custom paste");return {data:asBracketedPaste(params.text)};
  case "extension-editor-insert":{
   if(typeof params.text!=="string"||typeof params.insert!=="string"||!Number.isSafeInteger(params.start)||!Number.isSafeInteger(params.end))throw new Error("Invalid extension editor insertion");
   const start=params.start as number,end=params.end as number;if(start<0||end<start||end>params.text.length)throw new Error("Invalid extension editor range");
   if(start>0&&/[\uD800-\uDBFF]/.test(params.text[start-1])&&/[\uDC00-\uDFFF]/.test(params.text[start])||end>0&&/[\uD800-\uDBFF]/.test(params.text[end-1])&&/[\uDC00-\uDFFF]/.test(params.text[end]))throw new Error("Invalid extension editor Unicode range");
   const before=params.text.slice(0,start),after=params.text.slice(end),separator=before.length>0&&!before.endsWith(" ")?" ":"",prefix=before+separator+params.insert;
   return {text:prefix+after,cursorByte:Buffer.byteLength(prefix,"utf8")};
  }
  default:throw new Error("Unknown custom panel operation");
 }
}
