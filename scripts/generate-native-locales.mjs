import { build } from "esbuild";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const result = await build({
  stdin: { contents: 'import { getSupportedLocales, getLocalePlugin } from "./lib/i18n/registry.ts"; export default getSupportedLocales().map(id => getLocalePlugin(id));', resolveDir: root, loader: "ts" },
  bundle: true, write: false, platform: "node", format: "esm", logLevel: "silent",
});
const { default: locales } = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`);
const content = JSON.stringify(Object.fromEntries(locales.map(locale => [locale.id, {
  label: locale.label,
  messages: Object.fromEntries(Object.entries(locale.messages).sort(([a], [b]) => a.localeCompare(b, "en"))),
}])), null, 2) + "\n";
const target = resolve(root, "native/resources/locales.json");
if (process.argv.includes("--check")) {
  if (await readFile(target, "utf8") !== content) throw new Error("Native locale resource differs from the registered locale messages");
} else {
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, content, "utf8");
}
console.log(`Native locales: ${locales.map(locale => locale.id).join(", ")}`);
