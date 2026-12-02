import {buildPatch,draftFrom,numberErrors,type Draft,type EffectiveValues} from "../components/automode-draft";
import {collectModelOptions} from "../components/automode-model-options";
import {automodePluginStatus,type AutomodePlugin,type AutomodeRuntime} from "../components/automode-plugin-status";
import {getLocalePlugin,getSupportedLocales} from "../lib/i18n/registry";
import {localizeUserMessage} from "../lib/i18n/user-message";
import {interpolateMessage} from "../lib/i18n/format";
import type {Locale} from "../lib/i18n/types";
const STRING_FIELDS=["classifierModel","classifierReasoningLevel","classifierTimeoutMs","fastClassifierMaxTokens","maxUserTranscriptTokens","maxToolTranscriptTokens","deniedPaths"] as const;
const BOOL_FIELDS=["enabled","classifyReadOnlyTools","allowInsideWorkingDirectory","logEnabled","logClassifierIo"] as const;
function record(value:unknown):value is Record<string,unknown>{return !!value&&typeof value==="object"&&!Array.isArray(value);}
function draft(value:unknown):Draft{
 if(!record(value)||STRING_FIELDS.some(key=>typeof value[key]!=="string")||BOOL_FIELDS.some(key=>typeof value[key]!=="boolean")||!Array.isArray(value.classifierFallbackModels)||!value.classifierFallbackModels.every(item=>typeof item==="string"))throw new Error("Invalid auto-mode draft");
 return Object.fromEntries([...STRING_FIELDS,...BOOL_FIELDS,"classifierFallbackModels"].map(key=>[key,value[key]])) as unknown as Draft;
}
export function nativeAutomodeUi(params:unknown){
 if(!record(params))throw new Error("Invalid auto-mode operation");
 switch(params.operation){
 case "message":{const locale=getSupportedLocales().find(value=>value===params.locale);if(!locale||typeof params.message!=="string")throw new Error("Invalid auto-mode message");return {text:localizeUserMessage(params.message,locale as Locale,typeof params.fallback==="string"?params.fallback:undefined)};}
 case "draft":{
  const state=params.state;if(!record(state)||!record(state.effective))throw new Error("Invalid auto-mode state");
  const scope=params.scope==="project"?"project":"global";const values=state[scope];if(!record(values)||!record(values.values))throw new Error("Invalid auto-mode scope");
  const effective=scope==="global"&&record(state.globalEffective)?state.globalEffective:state.effective;
  if(!record(effective.log))throw new Error("Invalid auto-mode effective values");
  return {draft:draftFrom(values.values,effective as unknown as EffectiveValues)};
 }
 case "patch":{
  const current=draft(params.draft),baseline=draft(params.baseline);const locale=typeof params.locale==="string"?getLocalePlugin(params.locale):undefined;if(!locale)throw new Error("Invalid auto-mode locale");
  const errors=numberErrors(current,(key,values)=>interpolateMessage(locale.messages[key]??key,values));
  return {errors,patch:errors.length?null:buildPatch(current,baseline)};
 }
 case "models":{const collator=new Intl.Collator(typeof params.locale==="string"?params.locale:undefined,{numeric:true,sensitivity:"base"});return {options:collectModelOptions(params.config,params.models).sort((a,b)=>collator.compare(a.name||a.modelId,b.name||b.modelId)||collator.compare(a.provider,b.provider)||collator.compare(a.modelId,b.modelId))};}
 case "status":{
  const plugin=params.plugin;if(plugin!==null&&(!record(plugin)||!Array.isArray(plugin.paths)||!plugin.paths.every(item=>typeof item==="string")))throw new Error("Invalid auto-mode plugin");
  const runtime=params.runtime;if(runtime!==null&&!record(runtime))throw new Error("Invalid auto-mode runtime");
  if(record(runtime)&&runtime.extensionRuntime!==undefined){const extensions=runtime.extensionRuntime;if(!record(extensions)||!Array.isArray(extensions.loaded)||!Array.isArray(extensions.errors)||![...extensions.loaded,...extensions.errors].every(entry=>record(entry)&&typeof entry.path==="string"))throw new Error("Invalid auto-mode runtime");}
  if(params.sessionId!==null&&typeof params.sessionId!=="string")throw new Error("Invalid auto-mode session");
  const status=automodePluginStatus(plugin as AutomodePlugin|null,runtime as AutomodeRuntime|null,typeof params.error==="string"?params.error:null,params.sessionId as string|null);const locale=getSupportedLocales().find(value=>value===params.locale);return status.kind==="error"&&locale?{...status,displayError:localizeUserMessage(status.error,locale as Locale)}:status;
 }
 default:throw new Error("Unknown auto-mode operation");
 }
}
