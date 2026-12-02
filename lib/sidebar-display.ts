import type {SessionInfo} from "./types";
import {skillExpansionToCommand} from "./slash-display";

export function displaySidebarCwd(cwd:string,homeDir?:string):string {
  return homeDir && cwd.startsWith(homeDir) ? "~"+cwd.slice(homeDir.length) : cwd;
}

export function getSidebarSessionTitle(session:Pick<SessionInfo,"id"|"name"|"firstMessage">):string {
  const first=skillExpansionToCommand(session.firstMessage)??session.firstMessage;
  return session.name||first.slice(0,50)||session.id.slice(0,12);
}
