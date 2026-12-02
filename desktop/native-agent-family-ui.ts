import {agentMatchesQuery,compareAgentSessions,formatAgentRelativeTime,sessionTitle} from "../lib/agent-session-display";
import {getSessionFamily} from "../lib/session-family";
import {getLocalePlugin} from "../lib/i18n/registry";
import type {SessionInfo} from "../lib/types";
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const clean=(v:string)=>new TextDecoder().decode(new TextEncoder().encode(v)).replace(/[ \t\n\r\f]+/g," ").replace(/^ | $/g,"");
export function nativeAgentFamilyUi(params:Record<string,unknown>){
 const locale=typeof params.locale==="string"?getLocalePlugin(params.locale):undefined;
 if(!locale||typeof params.selected!=="string"||typeof params.query!=="string"||!Array.isArray(params.running)||!params.running.every(x=>typeof x==="string")||!Array.isArray(params.sessions))throw new Error("Invalid agent family display");
 if(params.now!==undefined&&(typeof params.now!=="number"||!Number.isFinite(params.now)||Math.abs(params.now)>8640000000000000))throw new Error("Invalid agent family clock");
 for(const row of params.sessions){if(!record(row)||typeof row.id!=="string"||typeof row.cwd!=="string"||typeof row.modified!=="string"||typeof row.firstMessage!=="string"||(row.name!==undefined&&typeof row.name!=="string"))throw new Error("Invalid agent family session");if(row.relation!==undefined&&row.relation!==null){const r=row.relation;if(!record(r)||!["fork","subagent"].includes(String(r.kind))||(r.kind==="subagent"&&typeof r.parentSessionId!=="string")||["description","profile"].some(k=>r[k]!==undefined&&typeof r[k]!=="string")||(r.kind==="subagent"&&r.status!==undefined&&!["starting","queued","running","completed","failed","aborted","interrupted"].includes(String(r.status))))throw new Error("Invalid agent family relation");}}
 const family=getSessionFamily(params.sessions as SessionInfo[],params.selected);if(!family||family.subagents.length===0)return{count:0,runningCount:0,rows:[]};
 const running=new Set(params.running as string[]),query=params.query.trim().toLowerCase(),now=params.now===undefined?Date.now():params.now as number,t=(key:string)=>locale.messages[key]??key;
 const rows=[family.root,...family.subagents.slice().sort(compareAgentSessions(running)).filter(s=>!query||agentMatchesQuery(s,query))].map((session,i)=>{const main=i===0,r=session.relation?.kind==="subagent"?session.relation:null,isRunning=running.has(session.id),status=isRunning?"running":r?.status??"completed",selected=session.id===params.selected;return{id:session.id,cwd:session.cwd,main,selected,running:isRunning,status,primary:clean(main?t("agentSwitcher.main"):r?.description||sessionTitle(session)),secondary:clean(main?sessionTitle(session):`${r?.profile??t("agentSwitcher.subagent")} · ${formatAgentRelativeTime(session.modified,params.locale as string,now)}`),statusText:main&&!isRunning?(selected?t("agentSwitcher.current"):""):t(`agentSwitcher.status.${status}`)};});
 return{count:family.subagents.length,runningCount:family.subagents.filter(s=>running.has(s.id)).length,rows};
}
