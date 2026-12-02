import {buildEntriesFromFiles,buildAtInsertText,extractAtQuery,filterFileEntries,type FileIndexEntry} from "../lib/file-fuzzy";
import {buildSlashCommandLayout,filterSlashCommands,getSlashDescription} from "../components/slash-command-palette";
import {getLocalePlugin} from "../lib/i18n/registry";
import {buildSessionInfoDisplay,SESSION_COPY_LABEL_KEYS} from "../lib/session-info-display";
import {getToolParameterFields} from "../lib/tool-definition-display";
import {buildAnsiDisplay,formatExtensionStatusLine} from "../lib/extension-status-display";
import {GRILL_TASK_STATUS_KEY,parseGrillTaskStatus} from "../lib/grill-ui";
import {nativeGrillUi} from "./native-grill-ui";
import {nativeCustomUi} from "./native-custom-ui";
import {nativeMessageUi} from "./native-message-ui";
import {nativeToolUi} from "./native-tool-ui";
import {nativeProjectUi} from "./native-project-ui";
import {nativeSessionUi} from "./native-session-ui";
import {nativeBranchUi} from "./native-branch-ui";
import {nativeAgentFamilyUi} from "./native-agent-family-ui";
import {formatCompactResult,readCompactResult} from "../lib/compaction-display";
import {formatExtensionWidgetContent,getDefaultExpandedWidgetKey,getUpdatedExtensionWidgetKeys,snapshotExtensionWidgetContents} from "../lib/extension-widget-display";
import type {ExtensionWidgetItem} from "../lib/types";
import type {ContextUsage,SessionStatsInfo} from "../lib/pi-types";
import type {Locale} from "../lib/i18n/types";
import {localizeUserMessage} from "../lib/i18n/user-message";
import type {SlashCommandInfo} from "../hooks/useAgentSession";
function record(value:unknown):value is Record<string,unknown>{return !!value&&typeof value==="object"&&!Array.isArray(value);}
function entry(value:unknown):value is FileIndexEntry{return record(value)&&typeof value.path==="string"&&typeof value.isDir==="boolean";}
function query(prefix:string){const result=extractAtQuery(prefix);return result?{...result,startByte:Buffer.byteLength(prefix.slice(0,result.start),"utf8")}:null;}
export function nativeComposerUi(params:unknown){
 if(!record(params))throw new Error("Invalid composer operation");
 switch(params.operation){
 case "message-metadata":return nativeMessageUi(params);
 case "tool-display":return nativeToolUi(params);
 case "projects":return nativeProjectUi(params);
 case "session-search":return nativeSessionUi(params);
 case "branches":return nativeBranchUi(params);
 case "agent-family":return nativeAgentFamilyUi(params);
 case "run-feedback":{const locale=typeof params.locale==="string"?getLocalePlugin(params.locale):undefined;if(!locale)throw new Error("Invalid feedback locale");const t=(key:string,values?:Record<string,string|number>)=>{let text=locale.messages[key]??key;for(const [key,value] of Object.entries(values??{}))text=text.replaceAll(`{${key}}`,String(value));return text;};const result=params.result==null?null:readCompactResult(params.result,typeof params.reason==="string"?params.reason:"auto");if(params.result!=null&&!result)throw new Error("Invalid compaction result");const retry=params.retry;if(retry!=null&&(!record(retry)||typeof retry.attempt!=="number"||!Number.isFinite(retry.attempt)||typeof retry.maxAttempts!=="number"||!Number.isFinite(retry.maxAttempts)||(retry.errorMessage!==undefined&&typeof retry.errorMessage!=="string")))throw new Error("Invalid retry info");return {compactResult:formatCompactResult(result,t),retry:record(retry)?t("chat.retrying",{attempt:retry.attempt as number,max:retry.maxAttempts as number}):null,retryError:record(retry)&&typeof retry.errorMessage==="string"?retry.errorMessage:null};}
 case "grill-display":case "grill-response":case "grill-task":return nativeGrillUi(params);
 case "custom-display":case "custom-key":case "custom-paste":case "extension-editor-insert":return nativeCustomUi(params);
 case "extension-widgets":{
  const valid=(items:unknown):items is ExtensionWidgetItem[]=>Array.isArray(items)&&items.every(item=>record(item)&&typeof item.key==="string"&&Array.isArray(item.lines)&&item.lines.every(line=>typeof line==="string")&&(item.placement==="aboveEditor"||item.placement==="belowEditor"));
  if(!valid(params.widgets)||(params.previous!=null&&!valid(params.previous)))throw new Error("Invalid extension widgets");
  const widgets=params.widgets.filter(item=>item.key!=="fleet"),previous=params.previous==null?null:snapshotExtensionWidgetContents(params.previous as ExtensionWidgetItem[]);
  return {widgets:widgets.map(item=>({...item,display:buildAnsiDisplay(formatExtensionWidgetContent(item.lines))})),defaultKey:getDefaultExpandedWidgetKey(widgets),todoDefaultKey:getDefaultExpandedWidgetKey(widgets,true),updated:getUpdatedExtensionWidgetKeys(previous,snapshotExtensionWidgetContents(widgets))};
 }
 case "extension-status":{if(!Array.isArray(params.statuses)||!params.statuses.every(item=>record(item)&&typeof item.key==="string"&&typeof item.text==="string"))throw new Error("Invalid extension statuses");const statuses=params.statuses.filter(item=>item.key!==GRILL_TASK_STATUS_KEY) as {key:string;text:string}[];return {present:statuses.length>0,...buildAnsiDisplay(formatExtensionStatusLine(statuses)),grillTask:parseGrillTaskStatus(params.statuses.find(item=>item.key===GRILL_TASK_STATUS_KEY)?.text)??null};}
 case "tool-definitions":{if(!Array.isArray(params.tools)||!params.tools.every(tool=>record(tool)&&typeof tool.name==="string"&&typeof tool.active==="boolean"&&(tool.description===undefined||typeof tool.description==="string")))throw new Error("Invalid tool definitions");return {tools:params.tools.map(tool=>({...tool,fields:getToolParameterFields(record(tool.parameters)?tool.parameters:undefined)}))};}

 case "message":{if(typeof params.locale!=="string"||!getLocalePlugin(params.locale)||typeof params.message!=="string")throw new Error("Invalid composer message");return {text:localizeUserMessage(params.message,params.locale as Locale,typeof params.fallback==="string"?params.fallback:undefined)};}
 case "session-info":{
  const locale=typeof params.locale==="string"?getLocalePlugin(params.locale):undefined,stats=params.stats,workspace=params.workspace??null,context=params.context??(record(stats)?stats.contextUsage:undefined);
  if(!locale||!record(stats)||typeof stats.sessionId!=="string"||["userMessages","assistantMessages","toolCalls","toolResults","totalMessages","cost"].some(key=>typeof stats[key]!=="number"||!Number.isFinite(stats[key]))||!record(stats.tokens)||["input","output","cacheRead","cacheWrite","total"].some(key=>!record(stats.tokens)||typeof stats.tokens[key]!=="number"||!Number.isFinite(stats.tokens[key])))throw new Error("Invalid session statistics");
  if(workspace!==null&&(!record(workspace)||typeof workspace.cwd!=="string"))throw new Error("Invalid session workspace");
  if(context!==undefined&&context!==null&&(!record(context)||typeof context.contextWindow!=="number"||!Number.isFinite(context.contextWindow)||(context.percent!==null&&(typeof context.percent!=="number"||!Number.isFinite(context.percent)))))throw new Error("Invalid session context");
  const t=(key:string)=>locale.messages[key]??key;return {...buildSessionInfoDisplay(stats as unknown as SessionStatsInfo,workspace as {cwd:string}|null,context as ContextUsage|undefined,params.locale as string,t),copyTitles:Object.fromEntries(Object.entries(SESSION_COPY_LABEL_KEYS).map(([field,key])=>[field,t(key)]))};
 }
 case "files":{
  if(typeof params.prefix!=="string")throw new Error("Invalid composer prefix");
  const current=query(params.prefix);if(!current)return {query:null,matches:[]};
  if(params.matches!==undefined){if(!Array.isArray(params.matches)||!params.matches.every(entry))throw new Error("Invalid file matches");return {query:current,matches:params.matches};}
  if(!Array.isArray(params.files)||!params.files.every(value=>typeof value==="string"))throw new Error("Invalid file index");
  return {query:current,matches:filterFileEntries(buildEntriesFromFiles(params.files),current.query)};
 }
 case "insert-file":{
  if(typeof params.text!=="string"||typeof params.prefix!=="string"||!params.text.startsWith(params.prefix)||!entry(params.entry))throw new Error("Invalid file completion");
  const current=extractAtQuery(params.prefix);if(!current)return {text:params.text,cursorByte:Buffer.byteLength(params.prefix,"utf8"),query:null};
  let after=params.text.slice(params.prefix.length);if(current.quoted&&after.startsWith('"'))after=after.slice(1);
  const before=params.text.slice(0,current.start),insert=buildAtInsertText(params.entry.path,params.entry.isDir,current.quoted),text=before+insert.text+after,cursor=before.length+insert.cursorOffset;
  return {text,cursorByte:Buffer.byteLength(text.slice(0,cursor),"utf8"),query:query(text.slice(0,cursor))};
 }
 case "slash":{
  const locale=typeof params.locale==="string"?getLocalePlugin(params.locale):undefined;if(!locale||typeof params.text!=="string"||!Array.isArray(params.commands)||!params.commands.every(item=>record(item)&&typeof item.name==="string"&&["extension","prompt","skill"].includes(String(item.source))&&(item.description===undefined||typeof item.description==="string")))throw new Error("Invalid slash commands");
  if(!record(params.dormancy)||Object.values(params.dormancy).some(value=>typeof value!=="boolean"))throw new Error("Invalid skill dormancy");
  const query=params.text.startsWith("/")&&!/\s/.test(params.text.slice(1))?params.text.slice(1).toLowerCase():null;const t=(key:string)=>locale.messages[key]??key;
  const commands=filterSlashCommands(query,params.commands as SlashCommandInfo[],params.streaming===true,t).map(command=>({...command,displayDescription:getSlashDescription(command,t)}));
  return {query,...buildSlashCommandLayout(commands,params.dormancy as Record<string,boolean>)};
 }
 case "history":{
  if(!Array.isArray(params.messages))throw new Error("Invalid input history");
  const seen=new Set<string>(),history:string[]=[];
  for(let index=params.messages.length-1;index>=0;index--){const message=params.messages[index];if(!record(message)||message.role!=="user")continue;const content=message.content;const text=(typeof content==="string"?content:Array.isArray(content)?content.filter(item=>record(item)&&item.type==="text"&&typeof item.text==="string").map(item=>item.text).join("\n"):"").trim();if(!text||seen.has(text))continue;seen.add(text);history.push(text);if(history.length>=50)break;}
  return {history:history.reverse()};
 }
 default:throw new Error("Unknown composer operation");
 }
}
