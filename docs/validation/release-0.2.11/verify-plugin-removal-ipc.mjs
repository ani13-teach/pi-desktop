/**
 * Packaged 0.2.11 plugin-removal IPC acceptance. No source/dependency/config edits.
 * Run with system Node: node docs/validation/release-0.2.11/verify-plugin-removal-ipc.mjs
 * Only the copied package's Electron Node runs the backend and its dependencies.
 */
import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stageApp } from '../../../scripts/stage-app.mjs';

const outputDir = dirname(fileURLToPath(import.meta.url));
const repo = resolve(outputDir, '../../..');
const inputBinary = join(repo, 'release/latest-0.2.11-plugin-removal/win-unpacked/Pi Desktop.exe');
const resultPath = join(outputDir, 'plugin-ipc-results.json');
const stdoutPath = join(outputDir, 'plugin-ipc-stdout.log');
const stderrPath = join(outputDir, 'plugin-ipc-stderr.log');
mkdirSync(outputDir, { recursive: true });
writeFileSync(stdoutPath, '');
writeFileSync(stderrPath, '');
const originalLog = console.log.bind(console);
const originalError = console.error.bind(console);
console.log = (...args) => { appendFileSync(stdoutPath, args.map(String).join(' ') + '\n'); originalLog(...args); };
console.error = (...args) => { appendFileSync(stderrPath, args.map(String).join(' ') + '\n'); originalError(...args); };

const report = {
  startedAt: new Date().toISOString(), inputBinary, runtime: null,
  safety: { environmentPolicy: 'Minimal Windows allowlist; all inherited PI/provider/key/token/secret, proxy, NODE_PATH and NODE_OPTIONS variables omitted',
    offline: true, syntheticPluginName: 'deleted-plugin', realModelRequests: 0,
    npmOrGitSources: 0, automodeRequests: 0, projectTrustTargets: [], proxyQueries: [] },
  seed: null, checks: [], scenarios: [], requests: [], shutdown: {}, cleanup: {},
  limitations: [
    'Only packaged backend IPC is tested; no renderer/window smoke, installer/version/hash verification or CodeMode checks (parent agent owns those).',
    'No real npm/git uninstall, model/provider request, or user configuration was exercised; all plugin declarations are synthetic local paths.',
    'Malformed-settings and persistence-error paths are not injected in this acceptance script; no source-level test result is claimed here.',
  ],
};
let sandbox;
let staged;
let child;
let exited;
let exit;
let closed;
let isClosed = false;
let closePromise;
let exitPromise;
const pending = new Map();
const savedTemp = { TEMP: process.env.TEMP, TMP: process.env.TMP };
const requestTimeoutMs = 20_000;
function check(name, ok, detail = null) {
  report.checks.push({ index: report.checks.length + 1, name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${report.checks.length}: ${name}${detail === null ? '' : ' — ' + JSON.stringify(detail)}`);
  return Boolean(ok);
}
function requireCheck(name, ok, detail) {
  if (!check(name, ok, detail)) throw new Error(name);
}
function inside(path, root) {
  const rel = relative(resolve(root), resolve(path));
  return rel !== '' && rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel);
}
function rejectPending(error) {
  for (const item of pending.values()) { clearTimeout(item.timer); item.reject(error); }
  pending.clear();
}
function call(method, params = {}, timeoutMs = requestTimeoutMs) {
  return new Promise((resolveCall, rejectCall) => {
    if (!child?.connected || exit) return rejectCall(new Error(`Backend unavailable for ${method}`));
    const id = randomUUID();
    const timer = setTimeout(() => {
      pending.delete(id);
      rejectCall(new Error(`${method} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    pending.set(id, { resolve: resolveCall, reject: rejectCall, timer });
    child.send({ kind: 'request', envelope: { id, method, params } }, error => {
      if (!error || !pending.has(id)) return;
      clearTimeout(timer); pending.delete(id); rejectCall(error);
    });
  });
}
async function request(url, body, method = body === undefined ? 'GET' : 'POST') {
  const started = Date.now();
  const item = { index: report.requests.length + 1, url, method, body };
  report.requests.push(item);
  try {
    const response = await call('http.request', {
      url, method, headers: body === undefined ? {} : { 'content-type': 'application/json' },
      bodyBase64: body === undefined ? undefined : Buffer.from(JSON.stringify(body)).toString('base64'),
    });
    const text = Buffer.from(response.bodyBase64 ?? '', 'base64').toString('utf8');
    let json;
    try { json = JSON.parse(text); } catch { /* A non-JSON response fails its checks. */ }
    Object.assign(item, { elapsedMs: Date.now() - started, status: response.status, response: json ?? text });
    return { status: response.status, json, text };
  } catch (error) {
    Object.assign(item, { elapsedMs: Date.now() - started, error: String(error) });
    throw error;
  }
}
async function bounded(promise, ms, label) {
  let timer;
  try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms); })]); }
  finally { clearTimeout(timer); }
}

try {
  requireCheck('The supplied packaged executable exists', existsSync(inputBinary), inputBinary);
  const publicDocuments = 'C:/Users/Public/Documents';
  requireCheck('Public Documents exists (never fall back to real user home)', existsSync(publicDocuments), publicDocuments);
  sandbox = mkdtempSync(join(publicDocuments, 'pi-plugin-ipc-0.2.11-'));
  requireCheck('Temporary environment is outside repository', !inside(sandbox, repo), sandbox);
  const home = join(sandbox, 'home');
  const agentDir = join(home, '.pi', 'agent');
  const workspace = join(sandbox, 'workspace');
  const projectDir = join(workspace, '.pi');
  const temp = join(sandbox, 'temp');
  const roaming = join(home, 'AppData', 'Roaming');
  const local = join(home, 'AppData', 'Local');
  for (const dir of [agentDir, projectDir, temp, roaming, local]) mkdirSync(dir, { recursive: true });
  // stageApp uses os.tmpdir(), which reads TEMP/TMP: stage under this new environment.
  process.env.TEMP = temp;
  process.env.TMP = temp;
  staged = stageApp(inputBinary, { isolate: true });
  const backendPath = join(dirname(staged.binary), 'resources/app.asar.unpacked/dist/main/backend.mjs');
  requireCheck('Staged executable and backend are outside repository and inside sandbox',
    inside(staged.binary, sandbox) && inside(backendPath, sandbox) && !inside(backendPath, repo) && existsSync(backendPath), { binary: staged.binary, backendPath });
  report.safety.paths = { sandbox, home, agentDir, workspace, temp, roaming, local, stagedBinary: staged.binary, backendPath };

  const disabled = source => ({ source, extensions: [], skills: [], prompts: [], themes: [] });
  const sources = {
    globalString: './deleted-plugin/global-missing', globalObject: './deleted-plugin/global-disabled',
    projectString: './deleted-plugin/project-missing', projectObject: './deleted-plugin/project-disabled',
    shared: './deleted-plugin/shared-missing', globalExisting: './deleted-plugin/global-existing',
    projectExisting: './deleted-plugin/project-existing',
  };
  const seed = {
    global: { theme: 'dark', packages: [sources.globalString, disabled(sources.globalObject), sources.shared,
      sources.globalExisting, './deleted-plugin/keep-global', disabled('./deleted-plugin/keep-global-disabled')] },
    project: { theme: 'light', packages: [sources.projectString, disabled(sources.projectObject), sources.shared,
      sources.projectExisting, './deleted-plugin/keep-project', disabled('./deleted-plugin/keep-project-disabled')] },
  };
  const settingsPaths = { global: join(agentDir, 'settings.json'), project: join(projectDir, 'settings.json') };
  const expected = structuredClone(seed);
  const readSettings = scope => JSON.parse(readFileSync(settingsPaths[scope], 'utf8'));
  const packageSource = entry => typeof entry === 'string' ? entry : entry.source;
  const expectedPairs = () => ['global', 'project'].flatMap(scope => expected[scope].packages.map(entry => `${scope}\0${packageSource(entry)}`)).sort();
  const listPairs = json => json?.packages?.map(entry => `${entry.scope}\0${entry.source}`).sort();
  const hasRecord = (json, scope, source) => json?.packages?.some(entry => entry.scope === scope && entry.source === source);
  const fixtures = [
    { scope: 'global', source: sources.globalExisting, path: resolve(agentDir, sources.globalExisting) },
    { scope: 'project', source: sources.projectExisting, path: resolve(projectDir, sources.projectExisting) },
  ];
  for (const fixture of fixtures) {
    mkdirSync(fixture.path, { recursive: true });
    fixture.files = {
      'package.json': JSON.stringify({ name: 'deleted-plugin', version: '0.0.0', private: true, pi: { extensions: [], skills: [], prompts: [], themes: [] } }),
      'DO-NOT-DELETE.txt': `Synthetic deleted-plugin local data (${fixture.scope})\n`,
    };
    for (const [file, content] of Object.entries(fixture.files)) writeFileSync(join(fixture.path, file), content);
  }
  for (const scope of ['global', 'project']) writeFileSync(settingsPaths[scope], JSON.stringify(seed[scope], null, 2) + '\n');
  report.seed = { settingsPaths, settings: seed, localFixtures: fixtures };
  console.log('SEED: only newly created synthetic deleted-plugin settings and local fixtures');
  requireCheck('Both settings files equal the explicit clean seed', ['global', 'project'].every(scope => isDeepStrictEqual(readSettings(scope), seed[scope])), seed);
  requireCheck('Missing relative plugin paths are genuinely absent in their own scope',
    [sources.globalString, sources.globalObject, sources.shared].every(source => !existsSync(resolve(agentDir, source))) &&
    [sources.projectString, sources.projectObject, sources.shared].every(source => !existsSync(resolve(projectDir, source))));

  // Do not inherit credentials, real home paths, provider settings, executable hooks or dev resolution paths.
  const env = {};
  const allowed = /^(SystemRoot|WINDIR|SYSTEMDRIVE|COMSPEC|OS|PROCESSOR_ARCHITECTURE|PROCESSOR_IDENTIFIER|NUMBER_OF_PROCESSORS)$/i;
  for (const [key, value] of Object.entries(process.env)) if (allowed.test(key)) env[key] = value;
  Object.assign(env, {
    HOME: home, USERPROFILE: home, APPDATA: roaming, LOCALAPPDATA: local, TEMP: temp, TMP: temp,
    HOMEDRIVE: resolve(home).slice(0, 2), HOMEPATH: resolve(home).slice(2),
    PI_CODING_AGENT_DIR: agentDir, PI_OFFLINE: '1', PI_TELEMETRY: '0', ELECTRON_RUN_AS_NODE: '1',
    PATH: join(process.env.SystemRoot ?? process.env.SYSTEMROOT ?? 'C:/Windows', 'System32'),
  });
  report.safety.environmentVariableNames = Object.keys(env).sort();
  requireCheck('Child environment has no inherited credentials, proxy or dev-module overrides',
    Object.keys(env).every(key => !/(key|token|secret|password|credential|provider|proxy|NODE_PATH|NODE_OPTIONS)/i.test(key)) && env.PI_OFFLINE === '1' && env.ELECTRON_RUN_AS_NODE === '1');
  child = fork(backendPath, [], { execPath: staged.binary, execArgv: [], cwd: workspace, env, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  report.safety.childPid = child.pid;
  child.stdout.on('data', data => { appendFileSync(stdoutPath, data); process.stdout.write(data); });
  child.stderr.on('data', data => { appendFileSync(stderrPath, data); process.stderr.write(data); });
  exitPromise = new Promise(resolveExit => child.once('exit', (code, signal) => {
    exit = { code, signal }; rejectPending(new Error(`Backend exited: ${JSON.stringify(exit)}`)); resolveExit(exit);
  }));
  closePromise = new Promise(resolveClose => child.once('close', (code, signal) => { isClosed = true; closed = { code, signal }; resolveClose(closed); }));
  child.on('error', error => { console.error(`Backend child error: ${error}`); rejectPending(error); });
  child.on('message', message => {
    if (message?.kind === 'proxy.query') {
      report.safety.proxyQueries.push({ id: message.id, url: message.url });
      // No request in this suite should need outbound networking; do not grant it.
      child.send({ kind: 'proxy.result', id: message.id, ok: false, error: 'Offline acceptance test forbids outbound networking' }, () => {});
      return;
    }
    if (message?.kind !== 'response' || !message.envelope) return;
    const envelope = message.envelope;
    const item = pending.get(envelope.id);
    if (!item) return;
    clearTimeout(item.timer); pending.delete(envelope.id);
    if (envelope.ok) item.resolve(envelope.result); else item.reject(new Error(String(envelope.error)));
  });
  const info = await call('app.info');
  report.runtime = info;
  requireCheck('app.info confirms isolated agentDir, workspace, Electron Node and child PID',
    typeof info.agentDir === 'string' && resolve(info.agentDir) === resolve(agentDir) &&
    resolve(info.cwd) === resolve(workspace) && Boolean(info.electron) && info.pid === child.pid, info);
  const granted = await request('/api/cwd/validate', { cwd: workspace });
  requireCheck('Only temporary workspace is granted file access', granted.status === 200 && resolve(granted.json?.cwd ?? '') === resolve(workspace), granted.json);
  const trust = await request('/api/project-trust', { cwd: workspace });
  report.safety.projectTrustTargets.push(workspace);
  requireCheck('Only seeded temporary project is trusted', trust.status === 200 && trust.json?.trusted === true && trust.json?.requiresTrust === true, trust.json);
  const listUrl = `/api/plugins?cwd=${encodeURIComponent(workspace)}`;
  const initial = await request(listUrl);
  requireCheck('Initial GET lists all 12 seeded records in their own scopes', initial.status === 200 && isDeepStrictEqual(listPairs(initial.json), expectedPairs()), initial.json);
  check('Global/project disabled objects are recognized as disabled', ['global', 'project'].every(scope => initial.json.packages.some(entry => entry.scope === scope && entry.source === sources[scope + 'Object'] && entry.disabled === true)));
  check('Existing local declarations resolve to the seeded on-disk directories', fixtures.every(fixture => initial.json.packages.some(entry => entry.scope === fixture.scope && entry.source === fixture.source && typeof entry.installedPath === 'string' && resolve(entry.installedPath) === resolve(fixture.path))), fixtures.map(({ scope, path }) => ({ scope, path })));

  function diskCheck(name) {
    return check(name, ['global', 'project'].every(scope => isDeepStrictEqual(readSettings(scope), expected[scope])), { global: readSettings('global'), project: readSettings('project') });
  }
  async function removeScenario(name, scope, source) {
    const started = report.checks.length;
    const response = await request('/api/plugins', { action: 'remove', cwd: workspace, source, scope });
    check(`${name}: remove returns 200`, response.status === 200, { status: response.status, error: response.json?.error });
    // Only update the expectation on success: a failure must not cascade into fictitious passes.
    if (response.status === 200) expected[scope].packages = expected[scope].packages.filter(entry => packageSource(entry) !== source);
    check(`${name}: response omits target scope record`, response.status === 200 && Array.isArray(response.json?.packages) && !hasRecord(response.json, scope, source));
    check(`${name}: response preserves every other scope/source record`, response.status === 200 && isDeepStrictEqual(listPairs(response.json), expectedPairs()));
    const reread = await request(listUrl);
    check(`${name}: fresh GET omits target and preserves all other records`, reread.status === 200 && Array.isArray(reread.json?.packages) && !hasRecord(reread.json, scope, source) && isDeepStrictEqual(listPairs(reread.json), expectedPairs()));
    diskCheck(`${name}: disk persists deletion and retains other packages/disabled filters/themes in both scopes`);
    const snapshot = ['global', 'project'].map(which => readFileSync(settingsPaths[which], 'utf8'));
    const repeated = await request('/api/plugins', { action: 'remove', cwd: workspace, source, scope });
    check(`${name}: repeated removal returns 404 without changing disk`, repeated.status === 404 && ['global', 'project'].every((which, i) => readFileSync(settingsPaths[which], 'utf8') === snapshot[i]), { status: repeated.status, response: repeated.json });
    const fixture = fixtures.find(entry => entry.source === source && entry.scope === scope);
    if (fixture) check(`${name}: existing directory and file contents are untouched`, existsSync(fixture.path) && Object.entries(fixture.files).every(([file, content]) => existsSync(join(fixture.path, file)) && readFileSync(join(fixture.path, file), 'utf8') === content), fixture.path);
    const checks = report.checks.slice(started);
    report.scenarios.push({ name, scope, source, checks: checks.length, passed: checks.filter(entry => entry.ok).length, failed: checks.filter(entry => !entry.ok).length });
  }
  // Sequential by design: the shared-source scenarios verify non-target scope preservation.
  await removeScenario('Global missing relative string', 'global', sources.globalString);
  await removeScenario('Global missing disabled object', 'global', sources.globalObject);
  await removeScenario('Project missing relative string', 'project', sources.projectString);
  await removeScenario('Project missing disabled object', 'project', sources.projectObject);
  await removeScenario('Shared source: global only', 'global', sources.shared);
  await removeScenario('Shared source: project only', 'project', sources.shared);
  await removeScenario('Existing global local directory', 'global', sources.globalExisting);
  await removeScenario('Existing project local directory', 'project', sources.projectExisting);
  for (const scope of ['global', 'project']) {
    const source = './deleted-plugin/unknown';
    const before = ['global', 'project'].map(which => readFileSync(settingsPaths[which], 'utf8'));
    const unknown = await request('/api/plugins', { action: 'remove', cwd: workspace, source, scope });
    check(`Unknown ${scope} removal returns 404 without changing either settings file`, unknown.status === 404 && ['global', 'project'].every((which, i) => readFileSync(settingsPaths[which], 'utf8') === before[i]), { status: unknown.status, response: unknown.json });
  }
  const finalList = await request(listUrl);
  check('Final GET contains only both scopes\' original keepers', finalList.status === 200 && isDeepStrictEqual(listPairs(finalList.json), expectedPairs()) && finalList.json.packages.length === 4, finalList.json);
  diskCheck('Final disk settings preserve both themes and all four keeper declarations');
  report.finalSettings = { global: readSettings('global'), project: readSettings('project') };
  check('No backend proxy query was observed', report.safety.proxyQueries.length === 0, report.safety.proxyQueries);
} catch (error) {
  report.error = error instanceof Error ? error.stack : String(error);
  console.error(report.error);
  check('Acceptance run completed without an exception', false, String(error));
} finally {
  // Always ask the exact child we created to shut down, then confirm process and pipes are closed.
  if (child) {
    if (!exit) {
      try {
        const response = await call('backend.shutdown', {}, 10_000);
        report.shutdown.response = response;
        check('backend.shutdown acknowledges closed resources', response.closed === true, response);
      } catch (error) {
        report.shutdown.error = String(error);
        check('backend.shutdown acknowledges closed resources', false, String(error));
      }
    } else {
      check('Backend survived until orderly shutdown', false, exit);
    }
    try { exited = await bounded(exitPromise, 10_000, 'Backend exit'); }
    catch (error) {
      report.shutdown.exitWaitError = String(error);
      check('Backend exits after graceful shutdown', false, String(error));
      // Strictly target our own fork, never enumerate/kill user processes or a process tree.
      report.shutdown.ownChildTerminationFallback = true;
      child.kill('SIGTERM');
      try { exited = await bounded(exitPromise, 5_000, 'Own child termination'); }
      catch (terminationError) { report.shutdown.terminationError = String(terminationError); }
    }
    if (exited) {
      report.shutdown.exit = exited;
      check('Backend exits with code 0 and no signal', exited.code === 0 && exited.signal === null, exited);
      try { await bounded(closePromise, 5_000, 'Backend stdio close'); }
      catch (error) { check('Backend stdio closes before cleanup', false, String(error)); }
      check('Backend child and captured pipes are closed before deleting fixtures', isClosed, closed);
    }
  }
  const cleanupSafe = !child || (Boolean(exited) && isClosed);
  if (cleanupSafe) {
    try {
      staged?.cleanup();
      if (sandbox) rmSync(sandbox, { recursive: true, force: true });
      report.cleanup = { attempted: true, sandboxRemoved: !sandbox || !existsSync(sandbox), stagedRemoved: !staged || !existsSync(staged.binary) };
      check('Staged package and isolated environment are cleaned after child exit', report.cleanup.sandboxRemoved && report.cleanup.stagedRemoved, report.cleanup);
    } catch (error) { report.cleanup.error = String(error); check('Temporary environment cleanup succeeds', false, String(error)); }
  } else {
    report.cleanup = { attempted: false, retainedSandbox: sandbox, reason: 'Child exit/stdio close could not be confirmed; do not remove a live backend environment' };
    check('Child exit confirmed before cleanup', false, report.cleanup);
  }
  for (const name of ['TEMP', 'TMP']) {
    if (savedTemp[name] === undefined) delete process.env[name]; else process.env[name] = savedTemp[name];
  }
  rejectPending(new Error('Acceptance script finished'));
  report.finishedAt = new Date().toISOString();
  report.summary = {
    total: report.checks.length, passed: report.checks.filter(entry => entry.ok).length,
    failed: report.checks.filter(entry => !entry.ok).length,
    scenarios: report.scenarios.length, httpRequests: report.requests.length,
  };
  report.exitCode = report.summary.failed > 0 ? 1 : 0;
  report.conclusion = report.exitCode === 0 ? 'PASS' : 'FAIL';
  report.evidenceFiles = { script: fileURLToPath(import.meta.url), result: resultPath, stdout: stdoutPath, stderr: stderrPath };
  writeFileSync(resultPath, JSON.stringify(report, null, 2) + '\n');
  console.log(`RESULT: ${report.conclusion}; ${report.summary.passed}/${report.summary.total} checks; ${report.summary.scenarios} removal scenarios; ${report.summary.httpRequests} HTTP-shaped IPC requests; script exit code ${report.exitCode}`);
  console.log(`Evidence: ${resultPath}; ${stdoutPath}; ${stderrPath}`);
  console.log(`Limitations: ${report.limitations.join(' ')}`);
  process.exitCode = report.exitCode;
  // Only needed after a failed child termination, to guarantee this harness cannot hang.
  if (child && !isClosed) { child.disconnect?.(); child.unref(); child.stdout?.destroy(); child.stderr?.destroy(); }
}
