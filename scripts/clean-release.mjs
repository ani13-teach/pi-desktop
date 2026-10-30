#!/usr/bin/env node
/**
 * 打包前清理 release：固定输出目录、删除历史快照目录、只保留最近 N 个安装包。
 *
 *   node scripts/clean-release.mjs --dry-run        # 只报告，不删除
 *   node scripts/clean-release.mjs                  # 保留最近 3 个安装包
 *   node scripts/clean-release.mjs --keep-installers 1
 *
 * 安全边界：只删除 release 容器目录内部的条目，绝不碰 win-unpacked、
 * latest.yml、builder-debug.yml 以及仓库其他位置。
 */
import { existsSync, readdirSync, statSync, rmSync, readFileSync } from 'node:fs';
import { join, resolve, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);

function opt(name, fallback) {
  const i = argv.indexOf(name);
  if (i === -1) return fallback;
  const v = argv[i + 1];
  return v === undefined || v.startsWith('--') ? fallback : v;
}
const dryRun = argv.includes('--dry-run');
const keepInstallers = Math.max(0, Number(opt('--keep-installers', '3')) || 0);

const pkg = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8'));
const outRel = opt('--output', pkg.build?.directories?.output ?? 'release');
const outDir = resolve(repo, outRel);
const container = resolve(outDir, '..');

if (!existsSync(outDir) && !existsSync(container)) {
  console.log('[clean-release] nothing to clean: ' + outRel + ' does not exist');
  process.exit(0);
}

const SNAPSHOT_LABEL = /^(latest|rollback|rebuild|repacked|hotfix|retry|try|fixed|new)[-_]|[-_](fix|test|snapshot|backup)$/i;
const KEEP_ALWAYS = new Set(['win-unpacked', 'latest.yml', 'builder-debug.yml']);
const SETUP_RE = /^Pi Desktop Setup (.+)\.exe$/i;

function dirSize(p) {
  let total = 0;
  let st;
  try { st = statSync(p); } catch { return 0; }
  if (st.isFile()) return st.size;
  const stack = [p];
  while (stack.length) {
    const cur = stack.pop();
    let entries;
    try { entries = readdirSync(cur, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const full = join(cur, e.name);
      if (e.isDirectory()) stack.push(full);
      else if (e.isFile()) { try { total += statSync(full).size; } catch {} }
    }
  }
  return total;
}

const removed = [];
function drop(p) {
  const size = dirSize(p);
  const rel = p.replace(repo + '\\', '');
  if (dryRun) {
    removed.push({ rel, size, kind: 'would-delete' });
    console.log('  would delete  ' + rel + '  (' + fmt(size) + ')');
    return size;
  }
  try {
    rmSync(p, { recursive: true, force: true });
    removed.push({ rel, size, kind: 'deleted' });
    console.log('  deleted       ' + rel + '  (' + fmt(size) + ')');
    return size;
  } catch (err) {
    removed.push({ rel, size: 0, kind: 'failed' });
    console.log('  FAILED        ' + rel + '  :: ' + err.message);
    return 0;
  }
}

function fmt(n) {
  if (n >= 1024 ** 3) return (n / 1024 ** 3).toFixed(2) + ' GB';
  if (n >= 1024 ** 2) return (n / 1024 ** 2).toFixed(1) + ' MB';
  if (n >= 1024) return (n / 1024).toFixed(0) + ' KB';
  return n + ' B';
}

function versionOf(name) {
  const m = name.match(SETUP_RE);
  if (!m) return null;
  const nums = m[1].split('.').map((s) => parseInt(s, 10));
  return nums.every((n) => Number.isFinite(n)) ? nums : null;
}
function cmpVersion(a, b) {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i += 1) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

let freed = 0;
console.log('[clean-release] output dir : ' + outRel);
console.log('[clean-release] container  : ' + container.replace(repo + '\\', ''));
console.log('[clean-release] mode       : ' + (dryRun ? 'DRY RUN' : 'apply') + ', keep installers: ' + keepInstallers);

// 1) release 容器里的历史快照目录（旧习惯：release/latest-0.2.x、release/quit-fix ...）
console.log('\n[1] legacy snapshot dirs next to the output dir');
let probed = 0;
if (existsSync(container)) {
  for (const e of readdirSync(container, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const full = join(container, e.name);
    if (resolve(full) === outDir) continue;
    if (KEEP_ALWAYS.has(e.name)) continue;
    const looksLikeSnapshot = existsSync(join(full, 'win-unpacked')) || SNAPSHOT_LABEL.test(e.name);
    if (!looksLikeSnapshot) continue;
    probed += 1;
    freed += drop(full);
  }
}
if (!probed) console.log('  none');

// 2) 输出目录内部除 win-unpacked 外的快照目录
console.log('\n[2] snapshot dirs inside the output dir');
probed = 0;
if (existsSync(outDir)) {
  for (const e of readdirSync(outDir, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    if (KEEP_ALWAYS.has(e.name)) continue;
    const full = join(outDir, e.name);
    if (!(existsSync(join(full, 'win-unpacked')) || SNAPSHOT_LABEL.test(e.name))) continue;
    probed += 1;
    freed += drop(full);
  }
}
if (!probed) console.log('  none');

// 3) 安装包：只留最近 N 个，连带清理 blockmap / sha256
console.log('\n[3] installers (keep newest ' + keepInstallers + ')');
const installers = [];
if (existsSync(outDir)) {
  for (const e of readdirSync(outDir, { withFileTypes: true })) {
    if (!e.isFile()) continue;
    const v = versionOf(e.name);
    if (!v) continue;
    const full = join(outDir, e.name);
    let mtime = 0;
    try { mtime = statSync(full).mtimeMs; } catch {}
    installers.push({ name: e.name, path: full, version: v, mtime });
  }
}
installers.sort((a, b) => cmpVersion(b.version, a.version) || b.mtime - a.mtime);
const keepNames = new Set(installers.slice(0, keepInstallers).map((i) => i.name));
for (const inst of installers) {
  if (keepNames.has(inst.name)) { console.log('  keep          ' + inst.name); continue; }
  freed += drop(inst.path);
  for (const sidecar of [inst.path + '.blockmap', inst.path + '.sha256']) {
    if (existsSync(sidecar)) freed += drop(sidecar);
  }
}

// 4) 孤儿 blockmap / sha256（对应 exe 已不存在）
console.log('\n[4] orphan blockmap / sha256');
probed = 0;
if (existsSync(outDir)) {
  for (const e of readdirSync(outDir, { withFileTypes: true })) {
    if (!e.isFile()) continue;
    const m = e.name.match(/^(.*\.exe)\.(blockmap|sha256)$/i);
    if (!m) continue;
    if (existsSync(join(outDir, m[1]))) continue;
    probed += 1;
    freed += drop(join(outDir, e.name));
  }
}
if (!probed) console.log('  none');

console.log('\n[clean-release] ' + (dryRun ? 'would free ' : 'freed ') + fmt(freed) + ' in ' + removed.length + ' item(s)');
if (removed.some((r) => r.kind === 'failed')) {
  console.error('[clean-release] some items could not be removed (file in use? see above)');
  process.exitCode = 1;
}
