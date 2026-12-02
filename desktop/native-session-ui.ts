import {formatRelativeTime} from "../lib/i18n/format";
import {getLocalePlugin} from "../lib/i18n/registry";
import type {Locale} from "../lib/i18n/types";
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const clean=(v:string)=>new TextDecoder().decode(new TextEncoder().encode(v));
export function nativeSessionUi(params:Record<string,unknown>){
  const locale=params.locale;if(typeof locale!=="string"||!getLocalePlugin(locale)||!record(params.response)||!Array.isArray(params.response.results)||typeof params.response.truncated!=="boolean"||params.response.results.length>30)throw new Error("Invalid session search display");
  if(params.now!==undefined&&(typeof params.now!=="number"||!Number.isFinite(params.now)||Math.abs(params.now)>8640000000000000))throw new Error("Invalid session search clock");
  const now=params.now===undefined?new Date():new Date(params.now as number);
  return {truncated:params.response.truncated,results:params.response.results.map(row=>{
    if(!record(row)||!record(row.session)||typeof row.session.id!=="string"||typeof row.session.cwd!=="string"||typeof row.session.firstMessage!=="string"||typeof row.session.modified!=="string"||!Number.isFinite(Date.parse(row.session.modified))||(row.session.name!==undefined&&typeof row.session.name!=="string")||(row.entryId!==undefined&&typeof row.entryId!=="string")||!Number.isSafeInteger(row.blockIndex)||Number(row.blockIndex)<0||["before","match","after"].some(k=>typeof row[k]!=="string"))throw new Error("Invalid session search result");
    return {...row,title:clean(row.session.name||row.session.firstMessage).replace(/[ \t\n\r\f]+/g," ").replace(/^ | $/g,""),age:formatRelativeTime(row.session.modified,locale as Locale,now),before:clean(row.before as string),match:clean(row.match as string),after:clean(row.after as string)};
  })};
}
