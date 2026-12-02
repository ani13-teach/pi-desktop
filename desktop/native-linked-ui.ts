import {linkedDirectory,linkedDirectoryState} from "../lib/linked-file-display";
import {getFileIconName} from "../lib/file-icon-name";
import {openLocalFile} from "./local-file-open";
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
export function nativeLinkedUi(input:unknown){
  if(!record(input)||typeof input.path!=="string"||!input.path||input.path.length>4096||typeof input.isDir!=="boolean")throw new Error("files.invalidMetadata");
  const directory=linkedDirectory(input.path,input.isDir);if(!directory)throw new Error("files.noParentDirectory");
  if(input.list===undefined)return {directory};
  if(!record(input.list)||(input.list.path!==undefined&&typeof input.list.path!=="string")||!Array.isArray(input.list.entries)||!input.list.entries.every(v=>record(v)&&typeof v.name==="string"&&typeof v.isDir==="boolean"))throw new Error("files.invalidMetadata");
  return {...linkedDirectoryState(input.path,input.isDir,input.list as {path?:string;entries:{name:string;isDir:boolean}[]}),entries:input.list.entries.map(entry=>({...entry,icon:entry.isDir?"_folder":getFileIconName(entry.name)}))};
}
export async function authorizeNativeLocalFile(options:unknown,request:Parameters<typeof openLocalFile>[1]["request"]){
  let target:{filePath:string;isDir:boolean}|undefined;
  await openLocalFile(options,{request,openPath:async filePath=>{target={filePath,isDir:true};return "";},showItemInFolder:filePath=>{target={filePath,isDir:false};}});
  if(!target)throw new Error("Local file authorization failed");return target;
}
