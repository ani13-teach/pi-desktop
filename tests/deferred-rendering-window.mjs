import assert from "node:assert/strict";
import { build } from "vite";
import { deferredModuleUrl } from "../scripts/deferred-module-url.mjs";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const temporary = await mkdtemp(join(tmpdir(), "pi-deferred-rendering-"));
const output = resolve(root, ".tmp-shot/deferred-rendering");
await mkdir(output, { recursive: true });
try {
  const fixture = `
      import React from 'react';
      import { createRoot } from 'react-dom/client';
      import { flushSync } from 'react-dom';
      import { I18nProvider } from './hooks/useI18n';
      import { CodeBlock } from './components/MermaidBlock';
      import { FileViewer } from './components/DeferredFileViewer';
      import { MarkdownBody } from './components/MarkdownBody';
      const root = createRoot(document.getElementById('root'));
      const code = Array.from({length:30}, (_,i) => 'const value' + i + ' = ' + i + ';').join('\\n');
      const render = child => flushSync(() => root.render(React.createElement(I18nProvider, null, child)));
      window.fixture = {
        code(streaming=false) { render(React.createElement('div', {className:'markdown-body'}, React.createElement(CodeBlock,{code,lang:'javascript',isStreaming:streaming}))); },
        file(path='a.js', scrollTop=0) { render(React.createElement(FileViewer,{key:path,filePath:path,initialState:{displayMode:'source',wrapLines:false,scrollTop,scrollLeft:0},watchEnabled:false})); },
        markdown() { render(React.createElement(MarkdownBody, null, '# 标题\\n\\n普通正文和 **加粗**。')); },
      };
      window.fetch = async url => {
        const target = new URL(url, location.href);
        const type = target.searchParams.get('type');
        const b = target.pathname.includes('b.js');
        return new Response(JSON.stringify(type === 'diff' ? {supported:false} : {
          content:Array.from({length:100},(_,i)=>(b?'let second':'const first') + i + ' = ' + i + ';').join('\\n'),language:'javascript',size:2000,nextOffset:2000,truncated:false
        }),{status:200,headers:{'content-type':'application/json'}});
      };
      fixture.markdown();
    `;
  await build({
    configFile: false, root, base: "./", logLevel: "error",
    plugins: [deferredModuleUrl(), {
      name: "deferred-rendering-fixture",
      resolveId(id) { if (id === "virtual:deferred-fixture") return "\0" + id; },
      load(id) { if (id === "\0virtual:deferred-fixture") return fixture.replaceAll("'./", "'@/"); },
    }],
    resolve: { alias: { "@": root } },
    define: { "process.env.NODE_ENV": '"production"' },
    esbuild: { jsx: "automatic" },
    build: { outDir: temporary, emptyOutDir: false, target: "chrome152",
      rolldownOptions: { input: "virtual:deferred-fixture", output: { entryFileNames: "fixture.js", chunkFileNames: "[name]-[hash].js" } },
    },
  });
  const styles = await readFile(join(root, 'app/globals.css'), 'utf8');
  const fixtureStyles = styles.replace(/^@import[^;]+;/gm, '').replace(/@theme\s*\{[^}]*\}/, '');
  await writeFile(join(temporary, 'index.html'), `<!doctype html><html><head><meta charset="UTF-8"><style>${fixtureStyles}:root{--font-mono:Consolas,monospace}body{width:auto;margin:24px;font:14px Arial,sans-serif;background:var(--bg);color:var(--text)}#root{height:600px}pre{font-family:var(--font-mono)}</style></head><body><div id="root"></div><script type="module" src="./fixture.js"></script></body></html>`);
  async function run(config) {
    const { app, BrowserWindow, protocol, clipboard } = require('electron');
    const { readFile, writeFile } = require('node:fs/promises');
    const { join, extname } = require('node:path');
    const assert = require('node:assert/strict');
    app.setPath('userData', join(config.temporary, 'userData'));
    protocol.registerSchemesAsPrivileged([{scheme:'pi-test',privileges:{standard:true,secure:true,supportFetchAPI:true}}]);
    const report = { checks: [], errors: [] };
    let releaseSyntax, syntaxBlocked = true, failSyntax = false, failViewer = false;
    const syntaxGate = new Promise(resolve => { releaseSyntax = resolve; });
    let requests = [], win;
    try {
      await app.whenReady();
      protocol.handle('pi-test', async request => {
        const path = new URL(request.url).pathname.slice(1);
        requests.push(path);
        if (path.startsWith('syntax-runtime')) {
          if (syntaxBlocked) await syntaxGate;
          if (failSyntax) return new Response('failed',{status:503});
        }
        if (path.startsWith('FileViewer') && failViewer) return new Response('failed',{status:503});
        const data = await readFile(join(config.temporary,path));
        return new Response(data,{headers:{'cache-control':'no-store','content-type':extname(path)==='.html'?'text/html; charset=utf-8':'text/javascript; charset=utf-8'}});
      });
      win = new BrowserWindow({width:1000,height:760,show:true,autoHideMenuBar:true,webPreferences:{contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false}});
      win.webContents.on('console-message', event => { if(event.level==='error') report.errors.push(event.message); });
      const evaluate = expression => win.webContents.executeJavaScript(expression,true);
      const wait = async expression => {
        for(let i=0;i<200;i++) { if(await evaluate(expression)) return; await new Promise(resolve=>setTimeout(resolve,20)); }
        throw Error('Timed out: '+expression);
      };
      const check = (name, actual, expected=true) => { assert.deepEqual(actual,expected,name);report.checks.push(name);console.log('PASS '+name); };
      const shot = async name => {
        await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
        await writeFile(join(config.output,name+'.png'),(await win.webContents.capturePage()).toPNG());
      };
      const open = async () => { requests=[]; await win.webContents.session.clearCache(); await win.loadURL('pi-test://app/index.html');await wait('Boolean(window.fixture)'); };
      await open();
      check('Markdown body appears without loading syntax or file viewer',await evaluate("document.body.innerText.includes('普通正文')") && !requests.some(p=>/^(syntax-runtime|FileViewer)/.test(p)));
      await evaluate('fixture.file("a.js",208)');
      await wait("Boolean(document.querySelector('.file-source-view.is-lightweight'))");
      check('File source remains readable while syntax is pending',await evaluate("document.querySelector('.file-source-view').innerText.includes('first0')"));
      check('Pending file syntax retains restored scroll',await evaluate('Math.abs(document.querySelector(".file-viewer-content").scrollTop-208)<1'));
      await evaluate('fixture.code(true)');
      check('Streaming code stays readable without importing syntax',await evaluate("document.body.innerText.includes('const value0')") && !await evaluate("Boolean(document.querySelector('.token'))"));
      await evaluate('fixture.code()');
      await wait("document.querySelectorAll('.react-syntax-highlighter-line-number').length === 30");
      const before = await evaluate("({height:document.querySelector('pre').getBoundingClientRect().height,text:document.querySelector('pre').innerText})");
      check('Pending highlighter retains code and line numbers',before.text.includes('const value29'));
      await shot('code-loading');
      await evaluate("document.querySelector('.markdown-code-action').click()");
      check('Copy works before syntax loads',(await clipboard.readText()).includes('const value29'));
      releaseSyntax(); syntaxBlocked=false;
      await wait("Boolean(document.querySelector('.token'))");
      const after = await evaluate("document.querySelector('pre').getBoundingClientRect().height");
      report.codeHeight = { before: before.height, after };
      await shot('code-ready');
      check('Highlighting preserves block height',Math.abs(before.height-after)<1);
      await evaluate('fixture.file("a.js",208)');
      await wait("Boolean(document.querySelector('.file-source-view .token'))");
      report.fileScroll = await evaluate('({top:document.querySelector(".file-viewer-content").scrollTop,height:document.querySelector(".file-viewer-content").clientHeight,total:document.querySelector(".file-viewer-content").scrollHeight})');
      await shot('file-ready');
      check('File viewer restores scroll position',Math.abs(report.fileScroll.top-208)<1);
      await evaluate('fixture.file("b.js")');
      await wait("document.querySelector('.file-source-view')?.innerText.includes('second0')");
      check('Switching files does not retain previous content',await evaluate("!document.querySelector('.file-source-view').innerText.includes('first0')"));
      await shot('file-ready');
      check('No renderer errors during successful loads',report.errors,[]);
      await open(); failSyntax=true;
      await evaluate('fixture.code()');
      await new Promise(resolve=>setTimeout(resolve,250));
      check('Failed syntax import preserves numbered code and copy',await evaluate("document.body.innerText.includes('const value29') && document.querySelectorAll('.react-syntax-highlighter-line-number').length===30 && Boolean(document.querySelector('.markdown-code-action'))"));
      await shot('code-failed');
      failSyntax=false;
      await open(); failViewer=true;
      await evaluate('fixture.file()');
      await wait("Boolean(document.querySelector('[role=alert]'))");
      check('Failed viewer import stays inside the file panel with retry',await evaluate("Boolean(document.querySelector('[role=alert] button'))"));
      await shot('file-failed');
      failViewer=false;
      await evaluate("document.querySelector('[role=alert] button').click()");
      await new Promise(resolve=>setTimeout(resolve,250));
      report.retryRecovered = await evaluate("Boolean(document.querySelector('.file-source-view'))");
      check('File viewer retry recovers after transient failure',report.retryRecovered);
      await wait("Boolean(document.querySelector('.file-source-view .token'))");
      await evaluate("localStorage.setItem('pi-theme','dark'); window.dispatchEvent(new Event('pi-backup-restored')); fixture.code()");
      await wait("document.documentElement.dataset.theme === 'dark'");
      await shot('code-dark');
      check('Dark theme remains readable after deferred load',await evaluate("getComputedStyle(document.querySelector('pre')).backgroundColor !== 'rgb(255, 255, 255)'"));
      win.setSize(540,760);
      await shot('code-narrow');
      check('Narrow layout keeps copy inside the code block',await evaluate("document.querySelector('.markdown-code-action').getBoundingClientRect().right <= innerWidth"));
      report.passed=true;
    } catch(error) { report.error=String(error.stack??error);console.error(report.error); }
    finally { await writeFile(join(config.output,'report.json'),JSON.stringify(report,null,2));app.exit(report.passed?0:1); }
  }
  await writeFile(join(temporary,'runner.cjs'),`(${run.toString()})(${JSON.stringify({temporary,output})});`);
  const require=createRequire(import.meta.url);
  const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
  const code=await new Promise((resolve,reject)=>{
    const child=spawn(require('electron'),[join(temporary,'runner.cjs')],{env,stdio:'inherit'});
    const timer=setTimeout(()=>{child.kill();reject(Error('Deferred rendering acceptance timed out'));},45000);
    child.once('error',error=>{clearTimeout(timer);reject(error);});
    child.once('exit',code=>{clearTimeout(timer);resolve(code);});
  });
  assert.equal(code,0,'Deferred rendering window acceptance');
} finally { await rm(temporary,{recursive:true,force:true}); }
