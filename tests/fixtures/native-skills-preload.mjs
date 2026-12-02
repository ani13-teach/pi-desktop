const base=process.env.PI_NATIVE_SKILLS_FIXTURE_URL;
if(base){
 if(process.env.PI_NATIVE_CWD)process.chdir(process.env.PI_NATIVE_CWD);
 let upstream=globalThis.fetch;
 async function fixtureFetch(input,init){
  const url=new URL(typeof input==='string'||input instanceof URL?String(input):input.url);
  if(url.hostname==='api.github.com'&&url.pathname.startsWith('/repos/pi-native-fixture/skills'))return upstream(base+'/github'+url.pathname+url.search,init);
  if(['127.0.0.1','localhost'].includes(url.hostname))return upstream(input,init);
  throw new Error('Unexpected skills fixture request: '+url.hostname+url.pathname);
 }
 Object.defineProperty(globalThis,'fetch',{configurable:true,enumerable:true,get:()=>fixtureFetch,set:value=>{upstream=value;}});
}
