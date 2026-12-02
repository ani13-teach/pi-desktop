import {appendFileSync} from "node:fs";
const ledger=process.env.PI_NATIVE_TERMINAL_DROP_LEDGER;
if(ledger){
 let ordinal=0;appendFileSync(ledger,JSON.stringify({type:"loaded"})+"\n");
 const wrap=Base=>class extends Base{constructor(body,init){
  if(body instanceof ReadableStream&&new Headers(init?.headers).get("X-Accel-Buffering")==="no"){
   const index=++ordinal;appendFileSync(ledger,JSON.stringify({type:"subscribe",ordinal:index,drop:index<=5})+"\n");
   if(index<=5){const original=body;body=new ReadableStream({start(controller){controller.close();void original.cancel().catch(()=>{});}});}
  }super(body,init);
 }};
 const wrapRequest=Base=>class extends Base{constructor(input,init){super(input,init);const url=new URL(this.url);if(url.pathname.startsWith("/api/terminal"))appendFileSync(ledger,JSON.stringify({type:"request",method:this.method,path:url.pathname,after:url.searchParams.get("after")})+"\n");}};let request=wrapRequest(globalThis.Request);Object.defineProperty(globalThis,"Request",{configurable:true,enumerable:true,get:()=>request,set:value=>{request=wrapRequest(value);}});
 let response=wrap(globalThis.Response);Object.defineProperty(globalThis,"Response",{configurable:true,enumerable:true,get:()=>response,set:value=>{response=wrap(value);}});
}
