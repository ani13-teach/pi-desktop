import type {ContextUsage,SessionStatsInfo} from "./pi-types";
export type SessionCopyField="file"|"id"|"projectDir"|"gitBranch"|"gitWorktree";
export interface SessionInfoWorkspace {cwd:string;projectRoot?:string|null;branch?:string|null;isWorktree?:boolean}
export interface SessionInfoRow {label:string;value:string;copyField:SessionCopyField|null}
export const SESSION_COPY_LABEL_KEYS:Record<SessionCopyField,string>={file:"session.copyFile",id:"session.copyId",projectDir:"session.copyProjectDir",gitBranch:"session.copyGitBranch",gitWorktree:"session.copyGitWorktree"};
export function buildSessionInfoDisplay(stats:SessionStatsInfo,workspace:SessionInfoWorkspace|null,context:ContextUsage|null|undefined,locale:string,t:(key:string)=>string){
 const formatDuration=(ms:number)=>{if(ms<=0)return "0s";const totalSec=Math.floor(ms/1000),h=Math.floor(totalSec/3600),m=Math.floor(totalSec%3600/60),s=totalSec%60;return h>0?`${h}h ${m}m`:m>0?`${m}m ${s}s`:`${s}s`;};
 const totalActiveMs=stats.totalActiveMs??0;
 const sessionRows:SessionInfoRow[]=[...(stats.sessionName?[{label:t("session.name"),value:stats.sessionName,copyField:null}]:[]),{label:t("session.file"),value:stats.sessionFile??t("session.inMemory"),copyField:"file"},{label:t("session.id"),value:stats.sessionId,copyField:"id"},...(totalActiveMs>0?[{label:t("session.totalActive"),value:formatDuration(totalActiveMs),copyField:null}]:[])];
 const projectRows:SessionInfoRow[]=[...(workspace?[{label:t("session.projectDir"),value:workspace.projectRoot??workspace.cwd,copyField:"projectDir" as const}]:[]),...(workspace?.branch?[{label:t("session.gitBranch"),value:workspace.branch,copyField:"gitBranch" as const}]:[]),...(workspace?.isWorktree?[{label:t("session.gitWorktree"),value:workspace.cwd,copyField:"gitWorktree" as const}]:[])];
 const messageRows=[[t("session.user"),stats.userMessages.toLocaleString(locale)],[t("session.assistant"),stats.assistantMessages.toLocaleString(locale)],[t("session.toolCalls"),stats.toolCalls.toLocaleString(locale)],[t("session.toolResults"),stats.toolResults.toLocaleString(locale)],[t("session.total"),stats.totalMessages.toLocaleString(locale)]];
 const tokenRows=[[t("session.input"),stats.tokens.input.toLocaleString(locale)],[t("session.output"),stats.tokens.output.toLocaleString(locale)],...(stats.tokens.cacheRead>0?[[t("session.cacheRead"),stats.tokens.cacheRead.toLocaleString(locale)]]:[]),...(stats.tokens.cacheWrite>0?[[t("session.cacheWrite"),stats.tokens.cacheWrite.toLocaleString(locale)]]:[]),[t("session.total"),stats.tokens.total.toLocaleString(locale)]];
 const ctx=context??stats.contextUsage;
 const formatCompact=(n:number)=>n>=1_000_000?`${(n/1_000_000).toFixed(1)}M`:n>=1000?`${(n/1000).toFixed(0)}k`:String(n);
 const extraTokenRows=[...(stats.cost>0?[[t("session.cost"),`$${stats.cost.toFixed(4)}`]]:[]),...(ctx?.contextWindow?[[t("session.context"),`${ctx.percent!==null?`${ctx.percent.toFixed(1)}%`:"?"} / ${formatCompact(ctx.contextWindow)}`]]:[]),...(stats.tokens.cacheRead+stats.tokens.cacheWrite>0&&stats.tokens.cacheRead+stats.tokens.cacheWrite+stats.tokens.input>0?[[t("session.cacheHitRate"),`${(stats.tokens.cacheRead/(stats.tokens.cacheRead+stats.tokens.cacheWrite+stats.tokens.input)*100).toFixed(1)}%`]]:[])];
 return {sessionRows,projectRows,messageRows,tokenRows,extraTokenRows};
}
