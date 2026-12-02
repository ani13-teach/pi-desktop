import {buildActivePath,compressChain,getLabel,hasSessionBranches,isMessageEntry,selectTopLevelBranches} from "../lib/branch-display";
import type {SessionTreeNode} from "../lib/types";
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const text=(v:string)=>new TextDecoder().decode(new TextEncoder().encode(v)).replace(/[ \t\n\r\f]+/g," ").replace(/^ | $/g,"");
export function nativeBranchUi(params:Record<string,unknown>){
 if(!Array.isArray(params.tree)||(params.activeLeaf!==null&&typeof params.activeLeaf!=="string"))throw new Error("Invalid branch display");
 const queue:unknown[]=[...params.tree];let count=0;
 while(queue.length){const value=queue.pop();if(++count>50000||!record(value)||!record(value.entry)||typeof value.entry.id!=="string"||typeof value.entry.type!=="string"||!Array.isArray(value.children)||(value.compressedEntryIds!==undefined&&(!Array.isArray(value.compressedEntryIds)||!value.compressedEntryIds.every(x=>typeof x==="string")))||(value.branchPreview!==undefined&&(!record(value.branchPreview)||typeof value.branchPreview.text!=="string"||(value.branchPreview.role!==undefined&&typeof value.branchPreview.role!=="string"))))throw new Error("Invalid branch node");if(value.entry.type==="message"&&(!record(value.entry.message)||typeof value.entry.message.role!=="string"||(typeof value.entry.message.content!=="string"&&!Array.isArray(value.entry.message.content))))throw new Error("Invalid branch message");queue.push(...value.children);}
 const tree=params.tree as SessionTreeNode[],active=buildActivePath(tree,params.activeLeaf as string|null),top=selectTopLevelBranches(tree),rows=[];
 const stack=top.map((node,i)=>({node,last:i===top.length-1,lines:[] as boolean[]})).reverse();
 while(stack.length){const {node,last,lines}=stack.pop()!;const {node:rep,skipped,branchPreview,labelEntry}=compressChain(node);const role=branchPreview?branchPreview.role??null:isMessageEntry(labelEntry)?(labelEntry as {message:{role:string}}).message.role:null;rows.push({id:rep.entry.id,label:text(branchPreview?.text??getLabel(labelEntry)),role,skipped,active:active.has(rep.entry.id),onPath:active.has(node.entry.id)||active.has(rep.entry.id),last,lines});for(let i=rep.children.length-1;i>=0;i--)stack.push({node:rep.children[i],last:i===rep.children.length-1,lines:[...lines,!last]});}
 const compact=(node:SessionTreeNode)=>({...node,entry:{id:node.entry.id,type:node.entry.type,...(isMessageEntry(node.entry)?{message:{role:(node.entry as {message:{role:string}}).message.role,content:getLabel(node.entry)}}:{})},children:[]} as unknown as SessionTreeNode);
 const compactTree=tree.map(compact),pending=tree.map((source,i)=>({source,target:compactTree[i]}));while(pending.length){const {source,target}=pending.pop()!;for(const child of source.children){const next=compact(child);target.children.push(next);pending.push({source:child,target:next});}}
 return {hasBranches:hasSessionBranches(tree),rows,tree:compactTree};
}
