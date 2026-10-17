import fs from "node:fs/promises";
import path from "node:path";

export async function commandAvailable(command: unknown, cwd: string, staged = new Set<string>()): Promise<boolean> {
  if (typeof command !== "string" || !command) return false;
  const exists=async(file:string)=>{
    if(staged.has(path.resolve(file).toLowerCase()))return true;
    try{const s=await fs.stat(file);if(!s.isFile())return false;if(process.platform!=="win32")await fs.access(file,1);return true;}catch{return false;}
  };
  if(path.isAbsolute(command)||/[\\/]/.test(command))return exists(path.resolve(cwd,command));
  const directories=(process.env.PATH??"").split(path.delimiter).filter(Boolean);
  const suffixes=process.platform==="win32"?["",...(process.env.PATHEXT??".COM;.EXE;.BAT;.CMD").split(";")]:[""];
  for(const directory of directories)for(const suffix of suffixes)if(await exists(path.join(directory,command+suffix)))return true;
  return false;
}

export const configObject = (value: unknown): value is Record<string, any> => !!value && typeof value === "object" && !Array.isArray(value);
export function invalidMcpServer(value: unknown): boolean {
  if (!configObject(value)) return true;
  if (value.enabled === false) return false;
  return !(typeof value.command === "string" && value.command || typeof value.url === "string" && value.url) || value.args !== undefined && (!Array.isArray(value.args) || value.args.some((arg: unknown) => typeof arg !== "string")) || value.enabled !== undefined && typeof value.enabled !== "boolean";
}
export function invalidProvider(value: unknown): boolean {
  if (!configObject(value)) return true;
  if (value.models === undefined) return false;
  if (!Array.isArray(value.models)) return true;
  const ids = new Set<string>();
  for (const model of value.models) {
    if (!configObject(model) || typeof model.id !== "string" || !model.id || ids.has(model.id)) return true;
    ids.add(model.id);
  }
  return false;
}
