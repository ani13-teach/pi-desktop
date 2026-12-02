import {markdownUrlTransform} from "../lib/markdown";
import {resolveLocalFileHref} from "../lib/file-links";
import {encodeFilePathForApi} from "../lib/file-paths";
const LIMIT=10*1024*1024;
export async function nativeMarkdownImage(input:unknown,local:(url:string,signal:AbortSignal)=>Promise<Response>){
 if(!input||typeof input!=="object"||Array.isArray(input))throw new Error("Invalid image request");
 const {src,cwd}=input as{src:unknown;cwd?:unknown};
 if(typeof src!=="string"||!src.length||src.length>32768||(cwd!==undefined&&typeof cwd!=="string"))throw new Error("Invalid image source");
 const safe=markdownUrlTransform(src),path=resolveLocalFileHref(safe,cwd as string|undefined),signal=AbortSignal.timeout(15000);
 if(!path)throw new Error("Image source blocked by desktop policy");
 const response=await local(`/api/files/${encodeFilePathForApi(path)}?type=read`,signal);
 if(!response.ok)throw new Error(`Image HTTP ${response.status}`);
 if(Number(response.headers.get("content-length")??0)>LIMIT){await response.body?.cancel();throw new Error("Image exceeds 10 MiB");}
 const reader=response.body?.getReader();if(!reader)throw new Error("Empty image");const parts:Uint8Array[]=[];let size=0;
 try{for(;;){const{done,value}=await reader.read();if(done)break;if((size+=value.length)>LIMIT)throw new Error("Image exceeds 10 MiB");parts.push(value);}}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 if(!size)throw new Error("Empty image");return{bodyBase64:Buffer.concat(parts,size).toString("base64")};
}
