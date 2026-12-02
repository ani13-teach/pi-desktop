import {normalizeGrillUi,encodeGrillResponse,parseGrillTaskStatus} from "../lib/grill-ui";

const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==="object"&&!Array.isArray(value);
export function nativeGrillUi(params:Record<string,unknown>){
 if(params.operation==="grill-task")return {task:parseGrillTaskStatus(params.status)??null};
 const request=params.request;
 if(!record(request)||request.method!=="select"||!Array.isArray(request.options)||!request.options.every(option=>typeof option==="string"))throw new Error("Invalid Grill request");
 const grill=normalizeGrillUi(request.grill,request.options);
 if(params.operation==="grill-display")return {grill:grill??null};
 if(params.operation!=="grill-response"||!grill)throw new Error("Invalid Grill metadata");
 const draft=params.draft;if(!record(draft)||typeof draft.text!=="string"||(draft.option!==undefined&&typeof draft.option!=="string"))throw new Error("Invalid Grill draft");
 const text=draft.text,hasText=!!text.trim(),inline=grill.interaction==="inline-v1",question=grill.screen==="question";
 const selected=grill.actions.find(action=>action.kind==="answer"&&action.option===draft.option);
 const length=text.length+(question?(selected?.option.length??0):0);
 let response:{value:string}|{cancelled:true};let preserveDraft=false;
 switch(params.action){
  case "answer":
   if(!question||(!selected&&!(inline&&hasText))||(inline&&length>4000))throw new Error("Invalid Grill answer");
   response={value:inline&&hasText?encodeGrillResponse(grill,{intent:"answer",...(selected?{option:selected.option}:{}),text}):selected!.option};break;
  case "feedback":
   if(!inline||question||!hasText||length>4000)throw new Error("Invalid Grill feedback");
   response={value:encodeGrillResponse(grill,{intent:"feedback",text})};break;
  case "pause":{
   const action=grill.actions.find(action=>action.kind==="pause"&&(params.option==null||action.option===params.option));if(!action)throw new Error("Invalid Grill pause");
   response={value:inline?encodeGrillResponse(grill,{intent:"pause"}):action.option};preserveDraft=true;break;
  }
  case "cancel":response=inline?{value:encodeGrillResponse(grill,{intent:"cancel"})}:{cancelled:true};break;
  case "option":{
   const action=grill.actions.find(action=>action.option===params.option);
   if(!action||action.kind==="answer"||action.kind==="pause"||(inline&&(hasText||action.kind==="custom")))throw new Error("Invalid Grill action");
   response={value:action.option};break;
  }
  default:throw new Error("Unknown Grill action");
 }
 return {response,preserveDraft};
}
