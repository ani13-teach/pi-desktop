import { appendFileSync } from 'node:fs';
const ledger=process.env.PI_NATIVE_PROMPT_UNKNOWN_LEDGER;
if(ledger){
 const wrap=Base=>class extends Base{
  constructor(body,init){
   if(typeof body==='string'){
    try{
     const value=JSON.parse(body);
     if(value?.data?.__nativePromptUnknown===true){
      appendFileSync(ledger,JSON.stringify({type:'accepted-response-unavailable'})+'\n');
      body=JSON.stringify({error:'Fixture response unavailable'});
      init={...init,status:503};
     }
    }catch(error){if(error?.code)throw error;}
   }
   super(body,init);
  }
 };
 let current=wrap(globalThis.Response);
 Object.defineProperty(globalThis,'Response',{configurable:true,enumerable:true,get:()=>current,set:Base=>{current=wrap(Base);}});
}
