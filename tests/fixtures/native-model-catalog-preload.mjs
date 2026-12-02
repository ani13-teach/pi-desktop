const base=process.env.PI_NATIVE_MODEL_CATALOG_FIXTURE;
if(base){
 let upstream=globalThis.fetch;
 async function fixtureFetch(input,init){
  const url=new URL(typeof input==='string'||input instanceof URL?String(input):input.url);
  if(url.href==='https://models.dev/api.json')return upstream(base+'/catalog',init);
  if(['127.0.0.1','localhost'].includes(url.hostname))return upstream(input,init);
  throw new Error('Unexpected model fixture request: '+url.hostname+url.pathname);
 }
 Object.defineProperty(globalThis,'fetch',{configurable:true,enumerable:true,get:()=>fixtureFetch,set:value=>{upstream=value;}});
}
