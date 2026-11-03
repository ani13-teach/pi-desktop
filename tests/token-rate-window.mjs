import assert from "node:assert/strict";
import { build } from "esbuild";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const temporary = await mkdtemp(join(tmpdir(), "pi-token-rate-"));
const output = resolve(root, ".tmp-shot/token-rate");
await mkdir(output, { recursive: true });

try {
  await build({
    stdin: {
      resolveDir: root,
      contents: `
        import React from 'react';
        import { createRoot } from 'react-dom/client';
        import { flushSync } from 'react-dom';
        import { MessageView } from './components/MessageView';
        import { I18nProvider } from './hooks/useI18n';
        import { GenerationMetricsTracker } from './lib/generation-metrics';
        let now = 0, tokens = 2, streaming = true;
        let tracker = new GenerationMetricsTracker();
        tracker.observe({ type: 'thinking_delta', contentIndex: 0, delta: '测测' }, now);
        let metrics = tracker.snapshot(now), summary;
        const usage = { input: 11396, output: 51, cacheRead: 70784, cacheWrite: 0, cost: { total: 0.0565 } };
        const message = () => ({
          role: 'assistant', model: 'gpt-test', provider: 'test-channel',
          content: [{ type: 'thinking', thinking: '测'.repeat(tokens) }, { type: 'text', text: '生成速度测试' }],
          ...(streaming ? { generationMetrics: metrics } : { generationSummary: summary, usage })
        });
        const callbacks = new Map();
        let nextId = -1;
        const originalSetInterval = window.setInterval.bind(window);
        const originalClearInterval = window.clearInterval.bind(window);
        Object.defineProperty(performance, 'now', { value: () => now });
        window.setInterval = (fn, ms, ...args) => {
          if (ms !== 300) return originalSetInterval(fn, ms, ...args);
          const id = nextId--;
          callbacks.set(id, fn);
          return id;
        };
        window.clearInterval = id => {
          if (callbacks.has(id)) callbacks.delete(id);
          else originalClearInterval(id);
        };
        const root = createRoot(document.getElementById('root'));
        const render = () => flushSync(() => root.render(React.createElement(
          I18nProvider, null, React.createElement(MessageView, {
            message: message(), isStreaming: streaming
          })
        )));
        window.fixture = {
          get ready() { return callbacks.size === 1; },
          get text() { return document.getElementById('root').innerText; },
          get rate() { return document.querySelector('[data-token-rate]')?.textContent?.trim() ?? null; },
          get average() { return document.querySelector('[data-generation-average]')?.textContent?.trim() ?? null; },
          step(time, count = tokens) {
            now = time;
            if (count > tokens) {
              tracker.observe({ type: 'thinking_delta', contentIndex: 0, delta: '测'.repeat(count - tokens) }, time);
              metrics = tracker.snapshot(time);
            }
            tokens = count; render();
            flushSync(() => { for (const fn of callbacks.values()) fn(); });
          },
          end(estimated = false) {
            summary = tracker.finish({ ...message(), usage: estimated ? undefined : usage });
            streaming = false; render();
          },
          reconnect(time) { now = time; metrics = tracker.snapshot(time); render(); },
          reload() { render(); },
          restart(time, count) {
            now = time; tokens = count; streaming = true; summary = undefined;
            tracker = new GenerationMetricsTracker();
            tracker.observe({ type: 'thinking_delta', contentIndex: 0, delta: '测'.repeat(count) }, now);
            metrics = tracker.snapshot(now); render();
          },
          layoutCheck() {
            const root = document.getElementById('root');
            if (root.scrollWidth > root.clientWidth + 1) throw Error('Horizontal overflow');
            const average = document.querySelector('[data-generation-average]');
            if (average) {
              const box = average.getBoundingClientRect();
              if (box.right > innerWidth || box.left < 0) throw Error('Average is clipped');
              const footer = average.parentElement;
              if (footer.innerText.indexOf('$0.0565') > footer.innerText.indexOf('t/s')) throw Error('Average must follow price');
            }
          }
        };
        render();
      `,
    },
    outfile: join(temporary, "fixture.js"),
    bundle: true,
    platform: "browser",
    format: "iife",
    jsx: "automatic",
    alias: { "@": root },
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const styles = await readFile(join(root, "app/globals.css"), "utf8");
  const themeRules = styles.slice(styles.indexOf(":root,"), styles.indexOf('[data-theme="mist"]'));
  await writeFile(join(temporary, "index.html"), `<!doctype html><html><head><meta charset="UTF-8"><style>${themeRules}body{margin:24px;font:14px Arial,sans-serif;background:var(--bg);color:var(--text)}</style></head><body><div id="root"></div><script src="./fixture.js"></script></body></html>`);

  async function run(config) {
    const { app, BrowserWindow, session } = require("electron");
    const { writeFile } = require("node:fs/promises");
    const { join } = require("node:path");
    const assert = require("node:assert/strict");
    const report = { passed: false, checks: [], errors: [] };
    app.setPath("userData", join(config.temporary, "userData"));
    app.setPath("sessionData", join(config.temporary, "sessionData"));
    app.disableHardwareAcceleration();
    let win;
    try {
      await app.whenReady();
      const isolated = session.fromPartition("token-rate-fixture");
      isolated.webRequest.onBeforeRequest((details, done) => done({ cancel: !details.url.startsWith(config.prefix) }));
      win = new BrowserWindow({ width: 1000, height: 260, show: true, autoHideMenuBar: true, webPreferences: { session: isolated, contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false } });
      win.webContents.on("console-message", event => { if (event.level === "error") report.errors.push(event.message); });
      win.webContents.on("render-process-gone", (_event, details) => report.errors.push(JSON.stringify(details)));
      const evaluate = expression => win.webContents.executeJavaScript(expression, true);
      await win.loadFile(join(config.temporary, "index.html"));
      for (let i = 0; i < 100 && !await evaluate("window.fixture?.ready"); i++) await new Promise(resolve => setTimeout(resolve, 30));
      assert.equal(await evaluate("fixture.ready"), true);
      async function check(name, expression, expected) {
        const actual = await evaluate(expression);
        assert.equal(actual, expected, name);
        report.checks.push({ name, actual });
        console.log("PASS " + name);
      }
      async function step(time, tokens, expected) {
        await evaluate(`fixture.step(${time},${tokens})`);
        await check(`${time} ms: ${expected ?? "warming up"}`, "fixture.rate", expected);
      }
      async function shot(name) {
        await evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
        await writeFile(join(config.output, name + ".png"), (await win.webContents.capturePage()).toPNG());
      }
      await check("No speed during warmup", "fixture.rate", null);
      for (const [time, tokens, expected] of [[300,11,null],[600,20,null],[900,29,"≈30 t/s"],[1200,38,"≈30 t/s"]]) await step(time, tokens, expected);
      await check("No filled speed badge", "getComputedStyle(document.querySelector('[data-token-rate]')).backgroundColor", "rgba(0, 0, 0, 0)");
      await shot("generating");
      for (const [time, expected] of [[1500,"≈24 t/s"],[2400,"≈15 t/s"],[2700,"≈0 t/s"],[10000,"≈0 t/s"]]) await step(time, 38, expected);
      await shot("paused-zero");
      await evaluate("fixture.end()");
      await check("Stream end removes live speed", "fixture.rate", null);
      await check("Final average uses official output count", "fixture.average", "· 42.5 t/s");
      await check("Average is after the price", "fixture.text.indexOf('$0.0565') < fixture.text.indexOf('42.5 t/s')", true);
      await evaluate("fixture.reload();fixture.layoutCheck()");
      await check("Rerender keeps final average", "fixture.average", "· 42.5 t/s");
      await shot("completed");
      await evaluate("document.documentElement.classList.add('dark')");
      await shot("completed-dark");
      await evaluate("document.documentElement.classList.remove('dark')");
      win.setSize(390, 320);
      await evaluate("fixture.layoutCheck()");
      await shot("completed-narrow");
      win.setSize(1000, 260);
      await evaluate("fixture.restart(20000,700)");
      await step(21000, 730, "≈30 t/s");
      await evaluate("fixture.reconnect(24000)");
      await step(24000, 730, "≈0 t/s");
      for (const [time, tokens] of [[24300,739],[24600,748],[24900,757],[25200,766],[25500,775],[25800,784],[26100,793],[26400,802],[26700,811],[27000,820]]) await evaluate(`fixture.step(${time},${tokens})`);
      await check("New output recovers without lifetime dilution", "fixture.rate", "≈30 t/s");
      await shot("resumed");
      await evaluate("fixture.end(true)");
      await check("Fallback average is marked estimated", "fixture.average.includes('≈')", true);
      await evaluate("fixture.restart(40000,1);document.documentElement.classList.add('dark')");
      await step(41000, 10, "≈9.0 t/s");
      await check("Low speed is readable in dark mode", "getComputedStyle(document.querySelector('[data-token-rate]')).color", "rgb(250, 204, 21)");
      await shot("slow-dark");
      await step(42500, 10, "≈0 t/s");
      await check("Stalled speed is readable in dark mode", "getComputedStyle(document.querySelector('[data-token-rate]')).color", "rgb(248, 113, 113)");
      await shot("paused-dark");
      await check("No renderer errors", `${JSON.stringify(report.errors)}.length`, 0);
      report.passed = true;
    } catch (error) {
      report.error = String(error.stack ?? error);
      console.error(report.error);
    } finally {
      await writeFile(join(config.output, "report.json"), JSON.stringify(report, null, 2));
      app.exit(report.passed ? 0 : 1);
    }
  }
  const { pathToFileURL } = await import("node:url");
  await writeFile(join(temporary, "runner.cjs"), `(${run.toString()})(${JSON.stringify({ temporary, output, prefix: pathToFileURL(temporary + "/").href })});`);
  const require = createRequire(import.meta.url);
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const code = await new Promise((resolve, reject) => {
    const child = spawn(require("electron"), [join(temporary, "runner.cjs")], { env, stdio: "inherit" });
    const timer = setTimeout(() => { child.kill(); reject(new Error("Token speed acceptance timed out")); }, 60000);
    child.once("error", error => { clearTimeout(timer); reject(error); });
    child.once("exit", code => { clearTimeout(timer); resolve(code); });
  });
  assert.equal(code, 0, "Token speed window acceptance");
} finally {
  await rm(temporary, { recursive: true, force: true });
}
