import { readFile } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";
const [file, expected] = process.argv.slice(2);
const deadline = Date.now() + 12_000;
let lastError;
while (Date.now() < deadline) {
  try {
    const value = JSON.parse(await readFile(file, "utf8"));
    if (!value || (expected && !JSON.stringify(value).includes(expected))) throw new Error(`Expected ${expected}: ${JSON.stringify(value)}`);
    console.log(JSON.stringify(value));
    process.exit(0);
  } catch (error) { lastError = error; await wait(100); }
}
throw lastError;
