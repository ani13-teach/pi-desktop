import { build } from "esbuild";
import { readFile, writeFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const result = await build({
  stdin: { contents: 'export {RUNTIME_SETTING_FIELDS as fields,DEFAULT_SUBAGENT_RUNTIME_SETTINGS as defaults} from "./lib/subagent-runtime-schema.ts";', resolveDir: root, loader: "ts" },
  bundle: true, write: false, platform: "node", format: "esm", logLevel: "silent",
});
const { fields, defaults } = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`);
const content = JSON.stringify({ fields, defaults }, null, 2) + "\n";
const target = resolve(root, "native/resources/agent-runtime.json");
if (process.argv.includes("--check")) {
  if (await readFile(target, "utf8") !== content) throw new Error("Native agent runtime schema differs from the original shared schema");
} else await writeFile(target, content, "utf8");
console.log(`Native agent runtime fields: ${fields.length}`);
