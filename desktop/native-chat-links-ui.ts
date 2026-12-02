import {resolveLocalFileHref} from "../lib/file-links";
import {markdownUrlTransform} from "../lib/markdown";
export function nativeChatLinkUi(input:unknown){
  if(!input||typeof input!=="object"||Array.isArray(input))throw new Error("Invalid chat link request");
  const value=input as Record<string,unknown>;
  if(typeof value.href!=="string"||(value.cwd!==undefined&&typeof value.cwd!=="string"))throw new Error("Invalid chat link request");
  const href=markdownUrlTransform(value.href);if(!href)return {kind:"none"};
  const path=resolveLocalFileHref(href,value.cwd as string|undefined);if(path)return {kind:"local",path};
  if(/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(href)&&!/^file:/i.test(href))return {kind:"external",href};
  return {kind:"none"};
}
