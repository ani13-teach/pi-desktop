import { appendFileSync } from 'node:fs';
const ledger=process.env.PI_NATIVE_STREAM_DROP_LEDGER;
if(ledger){
 appendFileSync(ledger,JSON.stringify({type:'loaded'})+'\n');
 let subscriptions=0,dropped=false;
 const wrap=ResponseBase=>class extends ResponseBase{
  constructor(body,init){
   if(body instanceof ReadableStream&&new Headers(init?.headers).get('X-Accel-Buffering')==='no'){
    const ordinal=++subscriptions;
    appendFileSync(ledger,JSON.stringify({type:'subscribe',ordinal})+'\n');
    const reader=body.getReader();let ended=false;
    const decoder=new TextDecoder();
    body=new ReadableStream({
     async start(controller){
      try{
       while(!ended){
        const item=await reader.read();
        if(ended)return;
        if(item.done){ended=true;controller.close();return;}
        const text=decoder.decode(item.value,{stream:true});
        if(text.includes('"type":"native_context"')){const frame=JSON.parse(text.split("\n").find(line=>line.startsWith("data: ")).slice(6));appendFileSync(ledger,JSON.stringify({type:"native-context",ordinal,messages:frame.messages.map((message,index)=>({index,role:message.role,display:message.display,contentType:typeof message.content,blocks:Array.isArray(message.content)?message.content.map(block=>block.type):[]}))})+"\n");}
        controller.enqueue(item.value);
        if(!dropped&&text.includes('"type":"message_update"')){
         dropped=true;ended=true;appendFileSync(ledger,JSON.stringify({type:'drop',ordinal})+'\n');controller.close();await reader.cancel();return;
        }
       }
      }catch(error){if(!ended){ended=true;controller.error(error);}}
     },
     async cancel(){ended=true;await reader.cancel();},
    });
   }
   super(body,init);
  }
 };
 let responseType=wrap(globalThis.Response);
 Object.defineProperty(globalThis,'Response',{configurable:true,enumerable:true,get:()=>responseType,set:value=>{responseType=wrap(value);}});
}
