import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";

const root = fileURLToPath(new URL("..", import.meta.url));
const temporary = await mkdtemp(join(tmpdir(), "pi-brand-icons-"));
const svg = await readFile(join(root, "public/icons/pi-desktop.svg"), "utf8");
async function render(config) {
  const { app, BrowserWindow } = require("electron");
  const { writeFile } = require("node:fs/promises");
  const { join } = require("node:path");
  app.setPath("userData", join(config.temporary, "userData"));
  app.disableHardwareAcceleration();
  try {
    await app.whenReady();
    const window = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } });
    await window.loadURL("data:text/html,<html></html>");
    const sizes = [16, 24, 32, 48, 64, 128, 180, 192, 256, 512];
    const images = await window.webContents.executeJavaScript(`(async()=>{
      const image=new Image();image.src=${JSON.stringify("data:image/svg+xml;base64," + Buffer.from(config.svg).toString("base64"))};await image.decode();
      return ${JSON.stringify(sizes)}.map(size=>{const c=document.createElement('canvas');c.width=c.height=size;c.getContext('2d').drawImage(image,0,0,size,size);return {size,data:c.toDataURL('image/png').split(',')[1]}});
    })()`);
    const pngs = images.map(({ size, data }) => ({ size, data: Buffer.from(data, "base64") }));
    for (const [name, size] of [["apple-touch-icon.png", 180], ["icon-192.png", 192], ["icon-512.png", 512]]) {
      await writeFile(join(config.root, "public/icons", name), pngs.find(image => image.size === size).data);
    }
    const frames = pngs.filter(image => image.size <= 256 && image.size !== 180 && image.size !== 192);
    const header = Buffer.alloc(6 + 16 * frames.length);
    header.writeUInt16LE(1, 2); header.writeUInt16LE(frames.length, 4);
    let offset = header.length;
    for (const [index, frame] of frames.entries()) {
      const start = 6 + index * 16;
      header[start] = header[start + 1] = frame.size === 256 ? 0 : frame.size;
      header.writeUInt16LE(1, start + 4); header.writeUInt16LE(32, start + 6);
      header.writeUInt32LE(frame.data.length, start + 8); header.writeUInt32LE(offset, start + 12);
      offset += frame.data.length;
    }
    await writeFile(join(config.root, "build/icon.ico"), Buffer.concat([header, ...frames.map(frame => frame.data)]));
    console.log("Updated PNG icons: 180, 192, 512; ICO frames: " + frames.map(frame => frame.size).join(", "));
    app.exit(0);
  } catch (error) { console.error(error); app.exit(1); }
}
try {
  await writeFile(join(temporary, "render.cjs"), `(${render.toString()})(${JSON.stringify({ root, temporary, svg })});`);
  const require = createRequire(import.meta.url);
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  const code = await new Promise((resolve, reject) => {
    const child = spawn(require("electron"), [join(temporary, "render.cjs")], { env, stdio: "inherit" });
    const timer = setTimeout(() => { child.kill(); reject(Error("Icon rendering timed out")); }, 30000);
    child.on("error", reject); child.on("exit", code => { clearTimeout(timer); resolve(code); });
  });
  assert.equal(code, 0, "Icon rendering");
} finally { await rm(temporary, { recursive: true, force: true }); }
