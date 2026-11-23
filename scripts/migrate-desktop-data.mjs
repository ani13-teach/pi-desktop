import { configureDesktopDataEnvironment, defaultDesktopDataRoot, migrateLegacyDesktopData } from "../lib/desktop-data-paths.ts";

const source = process.argv[2] ?? `${process.env.USERPROFILE}/.pi/agent`;
const root = defaultDesktopDataRoot();
configureDesktopDataEnvironment(root);
console.log(`source=${source}`);
console.log(`target=${root}`);
const result = await migrateLegacyDesktopData(source, { snapshot: true });
console.log(JSON.stringify(result));
