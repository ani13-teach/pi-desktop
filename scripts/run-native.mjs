import { spawn } from "node:child_process";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root=resolve(dirname(fileURLToPath(import.meta.url)),"..");
const child=spawn(resolve(root,"native/target/release/rust-pi.exe"),process.argv.slice(2),{
  env:{...process.env,PI_NATIVE_ROOT:root,PI_NATIVE_NODE:process.execPath},stdio:"inherit",
});
child.on("error",error=>{console.error(error.message);process.exitCode=1;});
child.on("exit",code=>{process.exitCode=code??1;});
