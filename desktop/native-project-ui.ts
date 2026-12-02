import {getRecentProjects,getProjectActivity,otherWorkspaceActivityIndicator,sessionsForProject} from "../lib/project-groups";
import {filterOrdinarySessions,listSessionFamilies} from "../lib/session-family";
import {workspaceKeyOf} from "../lib/workspace-memory";
import {displaySidebarCwd,getSidebarSessionTitle} from "../lib/sidebar-display";
import {formatRelativeTime,interpolateMessage} from "../lib/i18n/format";
import {getLocalePlugin} from "../lib/i18n/registry";
import type {SessionInfo} from "../lib/types";
import type {Locale} from "../lib/i18n/types";
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const ids=(v:unknown):v is string[]=>Array.isArray(v)&&v.every(x=>typeof x==="string");
function session(v:unknown):v is SessionInfo {
  return record(v)&&["id","cwd","modified","firstMessage"].every(k=>typeof v[k]==="string")&&Number.isFinite(Date.parse(v.modified as string))&&typeof v.messageCount==="number"&&Number.isSafeInteger(v.messageCount)&&v.messageCount>=0&&["name","projectRoot","projectKey","branch"].every(k=>v[k]===undefined||v[k]===null||typeof v[k]==="string");
}
const text=(value:string)=>new TextDecoder().decode(new TextEncoder().encode(value));
export function nativeProjectUi(params:unknown){
  if(!record(params)||!Array.isArray(params.sessions)||!params.sessions.every(session)||typeof params.cwd!=="string"||typeof params.locale!=="string"||!getLocalePlugin(params.locale)||!ids(params.running)||!ids(params.unread)||(params.query!==undefined&&typeof params.query!=="string")||(params.homeDir!==undefined&&typeof params.homeDir!=="string")||(params.project!==undefined&&params.project!==null&&(!record(params.project)||typeof params.project.key!=="string"||typeof params.project.root!=="string"))||(params.now!==undefined&&(typeof params.now!=="number"||!Number.isFinite(params.now)||Math.abs(params.now)>8640000000000000)))throw new Error("Invalid project display");
  const sessions=filterOrdinarySessions(params.sessions),running=new Set(params.running),unread=new Set(params.unread),project=record(params.project)?params.project:null;
  const selectedKey=project?.key as string??workspaceKeyOf(sessions.find(s=>s.cwd===params.cwd)??{cwd:params.cwd});
  const projects=getRecentProjects(sessions),activity=getProjectActivity(sessions,running,unread),query=(params.query as string??"").trim().toLowerCase(),locale=params.locale as Locale,now=params.now===undefined?new Date():new Date(params.now as number);
  const rows=listSessionFamilies(sessionsForProject(sessions,selectedKey)).map(({root:s})=>({id:s.id,title:text(getSidebarSessionTitle(s)),age:formatRelativeTime(s.modified,locale,now),messages:interpolateMessage(getLocalePlugin(locale)!.messages["sidebar.messagesCount"],{count:s.messageCount}),branch:s.isWorktree?s.branch??null:null,transient:s.transient===true}));
  return {key:selectedKey,root:project?.root??projects.find(p=>p.key===selectedKey)?.root??params.cwd,showFilter:projects.length>8,otherActivity:otherWorkspaceActivityIndicator(activity,selectedKey),projects:projects.filter(p=>!query||p.root.toLowerCase().includes(query)).map(p=>({...p,label:displaySidebarCwd(p.root,params.homeDir as string|undefined),...activity.get(p.key)})),sessions:rows};
}
