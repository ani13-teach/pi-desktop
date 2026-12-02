import {readFile,writeFile} from "node:fs/promises";
import {join} from "node:path";
export async function patchNativeRune(root){
  const path=join(root,"crates/rune/src/runtime/selection/toolbar.rs");const source=await readFile(path,"utf8");
  const before="            _ if clicks == 1 && on_link => {",after="            _ if on_link && !self.edit.selectable.shift => {";
  if(source.includes(after))return;
  if(source.split(before).length!==2)throw new Error("Rune link selection patch source mismatch");
  await writeFile(path,source.replace(before,after));
}
