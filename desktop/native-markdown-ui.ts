import {unified} from "unified";
import remarkParse from "remark-parse";
import type {Root, RootContent} from "mdast";
import type {PluggableList} from "unified";
import {markdownRemarkPlugins, normalizeDisplayMath, markdownUrlTransform} from "../lib/markdown";
import {resolveLocalFileHref} from "../lib/file-links";

const parser=unified().use(remarkParse).use(markdownRemarkPlugins as PluggableList);
export function prepareNativeMarkdown(text:string,cwd?:string){
  const source=normalizeDisplayMath(text);
  const tree=parser.parse(source) as Root;
  const removed=tree.children.filter(node=>node.type==="yaml").map(node=>[node.position?.start.offset,node.position?.end.offset] as const).filter((range):range is readonly[number,number]=>range[0]!==undefined&&range[1]!==undefined);
  const edits:Array<[number,number,string]>=removed.map(([start,end])=>[start,end,""]);
  const definitions=new Map<string,string>();
  const scan=(node:Root|RootContent)=>{if(node.type==="definition")definitions.set(node.identifier.toUpperCase(),node.url);if(node.type==="code"&&/^(math|latex)$/i.test(node.lang??"")&&node.position?.start.offset!==undefined){const start=node.position.start.offset;const line=source.slice(start).split(/\r?\n/,1)[0];const match=line.match(/(`{3,}|~{3,})([ \t]*)(math|latex)(?=\s|$)/i);if(match?.index!==undefined){const at=start+match.index+match[1].length+match[2].length;edits.push([at,at+match[3].length,`pi-literal-${match[3].toLowerCase()}`]);}}if("children"in node)for(const child of node.children)scan(child as RootContent);};scan(tree);
  let markdown=source;
  for(const[start,end,replacement]of edits.sort((a,b)=>b[0]-a[0]))markdown=markdown.slice(0,start)+replacement+markdown.slice(end);
  const images:Array<{src:string;path?:string;url?:string;alt:string}>=[];
  const visit=(node:Root|RootContent)=>{
    if(node.type==="image"||node.type==="imageReference"){const src=node.type==="image"?node.url:definitions.get(node.identifier.toUpperCase());if(src){const url=markdownUrlTransform(src);const path=resolveLocalFileHref(url,cwd);if(path)images.push({src,path,alt:node.alt??""});else if(/^https?:\/\//i.test(url))images.push({src,url,alt:node.alt??""});}}
    if("children"in node)for(const child of node.children)visit(child as RootContent);
  };visit(tree);
  return {markdown,images,length:text.length,oversized:text.length>100000};
}
export function nativeMarkdownUi(input:unknown){
  if(!input||typeof input!=="object"||Array.isArray(input))throw new Error("Invalid markdown request");
  const{items,cwd}=input as {items:unknown;cwd?:unknown};
  if(!Array.isArray(items)||items.length>128||(cwd!==undefined&&typeof cwd!=="string"))throw new Error("Invalid markdown items");
  let size=0;
  return {items:items.map(item=>{if(typeof item!=="string"||(size+=item.length)>1048576)throw new Error("Invalid markdown source");return {source:item,...prepareNativeMarkdown(item,cwd as string|undefined)};})};
}
