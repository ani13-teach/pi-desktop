#!/usr/bin/env node
/**
 * 源码备份：git bundle（全部 refs）+ git archive（HEAD 源码快照）。
 * 只存代码与历史，绝不打包 node_modules / release / dist / .artifacts —— 这些都能重建。
 *
 *   node scripts/backup-source.mjs --dry-run
 *   node scripts/backup-source.mjs --keep 5
 *   node scripts/backup-source.mjs --out D:\\backups
 *
 * 不执行 commit / push / tag，只写本地备份文件。
 */
import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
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
const keep = Math.max(1, Number(opt('--keep', '5')) || 5);
const outDir = resolve(repo, opt('--out', '../.source-backups'));

function git(args, opts = {}) {
  const r = spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8', ...opts });
  if (r.status !== 0 && !opts.allowFail) {
    throw new Error('git ' + args.join(' ') + ' failed: ' + (r.stderr || r.stdout || r.status));
  }
  return r;
}
function fmt(n) {
  if (n >= 1024 ** 3) return (n / 1024 ** 3).toFixed(2) + ' GB';
  if (n >= 1024 ** 2) return (n / 1024 ** 2).toFixed(1) + ' MB';
  if (n >= 1024) return (n / 1024).toFixed(0) + ' KB';
  return n + ' B';
}

const sha = git(['rev-parse', '--short=10', 'HEAD']).stdout.trim();
const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']).stdout.trim();
const pkg = JSON.parse(git(['show', 'HEAD:package.json']).stdout);
const dirty = git(['status', '--porcelain']).stdout.trim().split('\n').filter(Boolean);
const stamp = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);

const bundleName = 'pi-desktop-' + pkg.version + '-' + stamp + '-' + sha + '.bundle';
const zipName = 'pi-desktop-src-' + pkg.version + '-' + sha + '.zip';

console.log('[backup-source] repo      : ' + repo);
console.log('[backup-source] target    : ' + outDir);
console.log('[backup-source] HEAD      : ' + sha + ' (' + branch + ') v' + pkg.version);
console.log('[backup-source] dirty     : ' + (dirty.length ? dirty.length + ' path(s) NOT in the snapshot (uncommitted)' : 'clean'));
console.log('[backup-source] mode      : ' + (dryRun ? 'DRY RUN' : 'apply'));

if (dryRun) {
  console.log('\n  would write ' + join(outDir, bundleName) + '  (all refs, full history)');
  console.log('  would write ' + join(outDir, zipName) + '  (source tree at HEAD, no node_modules/release)');
  process.exit(0);
}

if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });

// 1) 全部历史与分支
const bundlePath = join(outDir, bundleName);
console.log('\n[1] git bundle --all');
git(['bundle', 'create', bundlePath, '--all']);
git(['bundle', 'verify', bundlePath]);
console.log('  ok ' + bundleName + '  ' + fmt(statSync(bundlePath).size));

// 2) 当前源码快照（git 只跟踪源码，天然不含 node_modules / release / dist）
const zipPath = join(outDir, zipName);
console.log('[2] git archive HEAD');
git(['archive', '--format=zip', '--prefix=pi-desktop/', '-o', zipPath, 'HEAD']);
console.log('  ok ' + zipName + '  ' + fmt(statSync(zipPath).size));

// 3) 元数据
const meta = {
  created_at: new Date().toISOString(),
  version: pkg.version,
  branch,
  head: sha,
  uncommitted_paths: dirty.length,
  bundle: bundleName,
  source_zip: zipName,
  note: 'git bundle carries every ref; the zip is a plain source snapshot. No node_modules/release/dist included. Nothing was committed or pushed.',
};
writeFileSync(join(outDir, 'latest.json'), JSON.stringify(meta, null, 2) + '\n', 'utf8');
console.log('[3] latest.json written');

// 4) 只保留最近 keep 份 bundle 与 zip
console.log('[4] prune (keep newest ' + keep + ' per kind)');
const names = readdirSync(outDir);
let prunedBytes = 0;
for (const kind of [/\.bundle$/i, /^pi-desktop-src-.*\.zip$/i]) {
  const files = names
    .filter((n) => kind.test(n))
    .map((n) => ({ n, t: statSync(join(outDir, n)).mtimeMs }))
    .sort((a, b) => b.t - a.t);
  for (const f of files.slice(keep)) {
    const size = statSync(join(outDir, f.n)).size;
    unlinkSync(join(outDir, f.n));
    prunedBytes += size;
    console.log('  removed ' + f.n + '  ' + fmt(size));
  }
}
if (!prunedBytes) console.log('  nothing to prune');

const totalFiles = readdirSync(outDir).filter((n) => /\.(bundle|zip)$/i.test(n));
let total = 0;
for (const n of totalFiles) total += statSync(join(outDir, n)).size;
console.log('\n[backup-source] done: ' + totalFiles.length + ' file(s), ' + fmt(total) + ' on disk');
if (dirty.length) {
  console.log('[backup-source] reminder: ' + dirty.length + ' uncommitted path(s); commit locally first if they must be preserved.');
}
