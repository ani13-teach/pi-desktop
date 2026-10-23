import { buildLocalPlugin } from "./build-local-plugins.mjs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
await buildLocalPlugin(
  join(root, "local-plugins", "pi-shared-extensions"),
  resolve(process.argv[2] ?? join(root, "dist", "main", "local-plugins", "pi-shared-extensions")),
);
