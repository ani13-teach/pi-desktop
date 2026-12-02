import {appendFileSync} from "node:fs";
let upstream=globalThis.fetch;
let calls=0;
async function fixtureFetch(input,init){
 const url=typeof input==="string"?input:input instanceof URL?input.href:input.url;
 if(url!=="https://api.deepseek.com/user/balance")return upstream(input,init);
 calls++;const headers=new Headers(init?.headers);appendFileSync(process.env.PI_NATIVE_USAGE_FIXTURE_LEDGER,JSON.stringify({call:calls,authorized:headers.get("authorization")==="Bearer dummy-usage-not-a-real-key"})+"\n");
 if(calls>1)return new Response(JSON.stringify({error:"fixture rejected secret=dummy-private-error"}),{status:503,headers:{"content-type":"application/json"}});
 return new Response(JSON.stringify({is_available:true,balance_infos:[{currency:"CNY",total_balance:"23.45",granted_balance:"3.45",topped_up_balance:"20.00"}]}),{headers:{"content-type":"application/json"}});
}
Object.defineProperty(globalThis,"fetch",{configurable:true,enumerable:true,get:()=>fixtureFetch,set:value=>{upstream=value;}});
