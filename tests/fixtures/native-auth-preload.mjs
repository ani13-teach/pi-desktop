import { appendFileSync } from "node:fs";
const {ModelRuntime}=await import(process.env.PI_NATIVE_AUTH_FIXTURE_SDK);
const original=ModelRuntime.create;
function record(event){appendFileSync(process.env.PI_NATIVE_AUTH_FIXTURE_LEDGER,JSON.stringify(event)+"\n");}
function prompt(interaction,value){return Promise.race([interaction.prompt(value),new Promise((_,reject)=>{if(interaction.signal.aborted)reject(new Error("Login cancelled"));else interaction.signal.addEventListener("abort",()=>reject(new Error("Login cancelled")),{once:true});})]);}
ModelRuntime.create=async function(...args){
 const runtime=await original.apply(this,args);
 runtime.registerNativeProvider({id:"native-oauth-fixture",name:"Native OAuth fixture",getModels:()=>[],stream(){throw new Error("No model request is allowed");},streamSimple(){throw new Error("No model request is allowed");},auth:{oauth:{name:"Native OAuth fixture",async login(interaction){
   record({event:"started"});interaction.signal.addEventListener("abort",()=>record({event:"cancelled"}),{once:true});
   const mode=await prompt(interaction,{type:"select",message:"Choose local fixture flow",options:[{id:"complete",label:"Complete local login"},{id:"cancel",label:"Wait for cancellation"},{id:"error",label:"Return local error"}]});record({event:"mode",mode});
   if(mode==="error")throw new Error("Local fixture login rejected");
   const code=await prompt(interaction,{type:"text",message:"Enter local verification code",placeholder:"fixture-code"});record({event:"code",accepted:code==="fixture-code"});
   if(code!=="fixture-code")throw new Error("Invalid fixture code");
   interaction.notify({type:"progress",message:"Local verification complete"});
   return {type:"oauth",refresh:"dummy-fixture-refresh",access:"dummy-fixture-access",expires:Date.now()+86400000};
 },async refresh(value){return value;},async toAuth(value){return {apiKey:value.access};}}}});
 await runtime.refresh({allowNetwork:false});return runtime;
};
