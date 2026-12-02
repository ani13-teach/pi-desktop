import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const root = new URL("../", import.meta.url);
const component = readFileSync(new URL("components/ProviderIcon.tsx", root), "utf8");
const sprite = readFileSync(new URL("public/provider-icons.svg", root), "utf8");
const symbols = new Map([...sprite.matchAll(/<symbol\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/symbol>/g)].map(match => [match[1], match[2]]));
const entries = [...component.slice(0, component.indexOf("export function")).matchAll(/(?:"([^"]+)"|([\w-]+)):\s*\{\s*symbol:\s*"([^"]+)",\s*color:\s*(true|false)\s*\}/g)].map(match => ({ id: match[1] ?? match[2], symbol: match[3], color: match[4] === "true" }));
if (!entries.length) throw new Error("Provider icon registry was not found");
const icons = [...new Set(entries.map(entry => entry.symbol))];
let output = "";
for (const [index, symbol] of icons.entries()) {
  const content = symbols.get(symbol);
  if (!content) throw new Error(`Missing provider icon: ${symbol}`);
  const color = entries.find(entry => entry.symbol === symbol).color;
  const body = color ? content : `<g fill="currentColor">${content}</g>`;
  let hashes = "#";
  while (body.includes(`\"${hashes}`)) hashes += "#";
  output += `static PROVIDER_${index}:rune::Icon=rune::Icon{name:${JSON.stringify(symbol)},view:24.0,body:r${hashes}"${body}"${hashes}};\n`;
}
output += "pub fn get(id:&str)->Option<&'static rune::Icon>{match id{\n";
for (const entry of entries) output += `${JSON.stringify(entry.id)}=>Some(&PROVIDER_${icons.indexOf(entry.symbol)}),\n`;
output += "_=>None}}\n";
const target = new URL("native/resources/provider-icons.rs", root);
if (process.argv.includes("--check")) {
  if (readFileSync(target, "utf8") !== output) throw new Error(`Provider icons are out of date: ${fileURLToPath(target)}`);
} else writeFileSync(target, output);
