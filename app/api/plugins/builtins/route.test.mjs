import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";
import { join } from "node:path";
const jiti = createJiti(import.meta.url, { alias: { "next/server": join(process.cwd(), "desktop/shims/next-server.ts") } });
const { GET, PUT } = await jiti.import("./route.ts");
test("retired builtin settings have no persistence or enable channel", async () => {
  for (const handler of [GET, PUT]) {
    const response = await handler();
    assert.equal(response.status, 410);
    const { error } = await response.json();
    assert.match(error, /\/api\/plugins(?:\s|$)/);
    assert.doesNotMatch(error, /\/plugins\/local/);
  }
});
