import fs from "node:fs/promises";
import { preserveExtensionConfig } from "../../shared/backup-extension-rules.ts";
import { installedExtensions, portableExtensionPlan, readExtensionJson } from "./extensions.ts";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { BackupManifest, Collection, OperationOptions, ResourceSnapshot } from "./types.ts";
import os from "node:os";
import { collectRestoreState, restoreStateDirectories, restoreStateFiles, restoreStatePreservedPaths, verifyRestoreState } from "./restore-state.ts";
import { captureUndo, materializeUndo } from "./undo-checkpoint.ts";
import { allowedRelative, buildRestorePlan, type InternalPlan } from "./restore-plan.ts";
import { validateManifest, writeArchive } from "./archive.ts";
import { timeBackupPhase } from "./timing.ts";
import { prepareSnapshot } from "./prepare-snapshot.ts";
import { ensurePrivateDirectory, executeRestore, type DeleteEntry, type UiParticipant } from "./transaction.ts";
import { checkParents, digest, fileState, protect, renameNoReplace, syncDirectory, within } from "./platform.ts";
import { automaticRoot, combineConfig, completeSnapshot, generatedSkillDataPath, IDENTITY_FILE, isMixedConfig, MANAGED_DIR, portableEnvironmentPath } from "./snapshot-rules.ts";
import { checkpointPath } from "./checkpoints.ts";
import { migrateStagedBackup } from "./sdk-migration.ts";

export type SnapshotRestoreOptions = OperationOptions & { agentDir: string; homeDir?: string; applicationDir?: string; resourceSnapshot?: ResourceSnapshot[]; mode: "full" | "merge"; checkpointPassword?: string; beforeCommit?: (checkpoint: {rollbackId: string}) => Promise<void>; expectedFingerprint?: string; ui?: UiParticipant; fault?: (phase: string) => void | Promise<void> };
async function stagedData(manifest: BackupManifest, stage: string, index: number, data: Buffer) {
  const file = path.join(stage, String(index));
  const h = await fs.open(file, "w", 0o600);
  try { await h.writeFile(data); await h.sync(); } finally { await h.close(); }
  manifest.entries[index].size = data.length; manifest.entries[index].sha256 = digest(data);
}
export async function persistIdentityCatalog(agentDir: string, collection: Collection) {
  const index = collection.entries.findIndex(e => e.relativePath === IDENTITY_FILE);
  if (index < 0) return;
  const entry = collection.entries[index], resource = collection.manifest.resources.find(r => r.id === entry.resourceId)!;
  const stage = path.join(agentDir, ".backup-restore-identity-" + randomUUID());
  await ensurePrivateDirectory(stage);
  try {
    await fs.writeFile(path.join(stage, "0"), entry.data!, {mode: 0o600});
    const manifest: BackupManifest = {...collection.manifest, formatVersion: 2, resources: [resource], entries: [collection.manifest.entries[index]], roots: collection.manifest.roots.filter(r => r.id === entry.rootId)};
    delete manifest.snapshot; delete manifest.uiState;
    await executeRestore({manifest, agentDir, stageDir: stage, decisions: [{resourceId: resource.id, conflict: "replace", activation: "enable"}], configurationConsent: true});
  } finally { await fs.rm(stage, {recursive: true, force: true}); }
}
export async function restoreSnapshot(o: SnapshotRestoreOptions, original: BackupManifest, stage: string) {
  if (!["full", "merge"].includes(o.mode)) throw new Error("Invalid restore mode");
  if (typeof o.checkpointPassword !== "string" || !o.checkpointPassword || o.checkpointPassword.length > 1024) throw new Error("An encrypted checkpoint password is required");
  if (o.mode === "full" && !completeSnapshot(original)) throw new Error("Complete v3 category proof is required for full restore; use merge for historical archives");
  if (!o.ui && original.uiState && Object.keys(original.uiState).length) throw new Error("Preference participant is required");
  const uiState = o.ui ? await o.ui.read() : {};
  const roots: Record<string, string> = Object.create(null);
  for (const root of original.roots) if (root.kind !== "ui") roots[root.id] = automaticRoot(root, o.agentDir, o.homeDir ?? os.homedir());
  if (o.expectedFingerprint) {
    const initial = await buildRestorePlan({...o, manifest: original, currentUiState: uiState, entriesOnly: true});
    if (initial.preview.fingerprint !== o.expectedFingerprint) throw new Error("Restore targets changed; inspect again");
  }
  original = await migrateStagedBackup(original, stage, o.signal);
  const installed = await installedExtensions(o.agentDir);
  const identity = await readExtensionJson(path.join(o.agentDir, IDENTITY_FILE));
  const protectedExtensions = [path.join(o.agentDir,"extensions"), path.join(o.agentDir,"npm"), path.join(o.agentDir,"git"), path.join(o.agentDir,MANAGED_DIR,"extensions"), ...installed.map(item=>item.path), ...(o.resourceSnapshot ?? []).filter(r=>r.kind==="extensions").map(r=>r.path), ...(Array.isArray(identity?.items) ? identity.items.filter(item=>item.kind==="extensions" && typeof item.path==="string" && within(o.agentDir,item.path)).map(item=>item.path) : [])];
  original = await portableExtensionPlan(original, stage, roots, installed);
  const current = await timeBackupPhase("restore.scan", () => collectRestoreState({...o, manifest: original, roots, uiState, indexOnly: true, protectedExtensions}));
  if (current.preview.blockers.length) throw new Error("Cannot safely checkpoint current state: " + current.preview.blockers.join("; "));
  const currentRoots = new Map(current.manifest.roots.map(r => [r.id, r]));
  const currentFiles = restoreStateFiles(current);
  const preserveExtensionSettings = installed.length > 0 || Boolean(await fs.lstat(path.join(o.agentDir,"extensions")).catch(()=>undefined));
  const {manifest, unavailable} = await timeBackupPhase("restore.prepare", () => prepareSnapshot({...o,preserveExtensionSettings}, original, stage, current, roots));
  if (!o.ui && !Object.keys(manifest.uiState ?? {}).length) delete manifest.uiState;
  validatePreparedSnapshot(manifest);
  const desired = new Set(manifest.entries.map(e => path.resolve(roots[e.rootId], e.relativePath).toLowerCase()));
  const deletions: DeleteEntry[] = [];
  const currentResources = new Map(current.manifest.resources.map(resource => [resource.id, resource]));
  let lastCheckReport = 0;
  const reportChecks = (checked: number, resource?: string) => {
    o.signal?.throwIfAborted();
    const now = Date.now();
    if (checked === 0 || checked === currentFiles.length || now - lastCheckReport >= 150) {
      lastCheckReport = now;
      o.progress?.({ operationId: o.operationId ?? "", phase: "plan", completed: checked, total: currentFiles.length, checked, ...(resource ? { resource } : {}) });
    }
    o.signal?.throwIfAborted();
  };
  reportChecks(0);
  for (const [checked, entry] of currentFiles.entries()) {
    reportChecks(checked, currentResources.get(entry.resourceId)?.label);
    if (entry.preserveOnly || protectedExtensions.some(base=>within(base,entry.source)) || original.snapshot?.categories.includes("memory") && (portableEnvironmentPath(entry.relativePath) || generatedSkillDataPath(entry.relativePath) || generatedSkillDataPath(entry.source))) continue;
    const localRoot = currentRoots.get(entry.rootId)!;
    const target = path.resolve(localRoot.originalPath, entry.relativePath);
    // Merge retires extras only inside a same-identity tool being replaced.
    if (o.mode !== "full" && !manifest.resources.some(r => r.stableId === current.manifest.resources.find(local => local.id === entry.resourceId)?.stableId && r.stableId && within(path.resolve(roots[r.rootId], r.relativePath), target))) continue;
    if (desired.has(target.toLowerCase())) continue;
    const owned = localRoot.kind === "agent" || localRoot.kind === "home" || within(path.join(o.agentDir, MANAGED_DIR), target);
    if (!owned) continue;
    const descriptor = manifest.roots.find(r => r.kind === localRoot.kind && ["agent", "home"].includes(r.kind)) ?? manifest.roots.find(r => r.kind === "agent");
    if (!descriptor) throw new Error("Deletion root is not covered by snapshot");
    const root = roots[descriptor.id], relativePath = path.relative(root, target).split(path.sep).join("/");
    if (isMixedConfig(relativePath) && ["settings", "models", "auth", "configuration"].includes(currentResources.get(entry.resourceId)!.kind)) {
      let local: unknown; try { local = JSON.parse(await fs.readFile(target, "utf8")); } catch { local = {}; }
      let preserved = combineConfig(local, {}, false) as Record<string, unknown>;
      if (path.basename(relativePath)==="settings.json" && local && typeof local==="object" && !Array.isArray(local)) preserved=preserveExtensionConfig(local as Record<string,unknown>,{},preserved);
      if (Object.keys(preserved).length) {
        const res = { ...current.manifest.resources.find(r => r.id === entry.resourceId)!, rootId: descriptor.id, relativePath };
        manifest.resources.push(res); const index = manifest.entries.length;
        const captured = current.manifest.entries.find(item => item.path === entry.path);
        if (!captured) throw new Error("Previous configuration state unavailable");
        manifest.entries.push({...captured, rootId: descriptor.id, relativePath, path: descriptor.id + "/" + relativePath});
        await stagedData(manifest, stage, index, Buffer.from(JSON.stringify(preserved))); continue;
      }
    }
    const state = await fileState(target, o.signal); if (!state) throw new Error("Deletion target changed during preflight");
    deletions.push({index: -1, target, root, rootId: descriptor.id, relativePath, state, parents: await checkParents(path.dirname(target), true)});
  }
  reportChecks(currentFiles.length);
  const preservedPaths = new Set(restoreStatePreservedPaths(current).map(directory => directory.toLowerCase()));
  const prune = new Map<string, {path: string; identity: {dev: number; ino: number}}>();
  for (const deletion of deletions) {
    const descriptor = manifest.roots.find(r => r.id === deletion.rootId)!;
    for (let directory = path.dirname(deletion.target); directory !== deletion.root && within(deletion.root, directory); directory = path.dirname(directory)) {
      if (!allowedRelative(descriptor, path.relative(deletion.root, directory).split(path.sep).join("/"))) break;
      if (preservedPaths.has(directory.toLowerCase())) continue;
      const s = await fs.lstat(directory); if (s.isSymbolicLink() || !s.isDirectory()) throw new Error("Unsafe directory cleanup");
      prune.set(directory, {path: directory, identity: {dev: s.dev, ino: s.ino}});
    }
  }
  const desiredDirectories = new Set<string>();
  for (const file of desired) for (let directory = path.dirname(file); directory !== path.dirname(directory); directory = path.dirname(directory)) desiredDirectories.add(directory);
  if (o.mode === "full") for (const directory of restoreStateDirectories(current)) {
    o.signal?.throwIfAborted();
    if (protectedExtensions.some(base=>within(base,directory.path)) || desiredDirectories.has(directory.path.toLowerCase()) || preservedPaths.has(directory.path.toLowerCase())) continue;
    const descriptor = manifest.roots.find(root => roots[root.id] && directory.path !== roots[root.id] && within(roots[root.id], directory.path) && allowedRelative(root, path.relative(roots[root.id], directory.path).split(path.sep).join("/")));
    if (descriptor) prune.set(directory.path, directory);
  }
  const pruneDirs = [...prune.values()].sort((a,b) => b.path.length - a.path.length);
  coverDeletions(manifest, roots, deletions, current);
  validatePreparedSnapshot(manifest);
  const plan = await buildRestorePlan({...o, manifest, currentUiState: uiState, entriesOnly: true});
  if (plan.preview.resources.some(r => r.blocked || !r.mapped)) throw new Error("Prepared snapshot failed preflight");
  const undoBytes = [...plan.entries, ...deletions].reduce((bytes, entry) => bytes + (entry.state?.size ?? 0), 0);
  for (const root of new Set([path.resolve(o.agentDir), ...Object.values(roots)])) {
    let existing = root; while (!(await fs.lstat(existing).catch(() => undefined))) existing = path.dirname(existing);
    const space = await fs.statfs(existing);
    const required = manifest.entries.reduce((n,e) => n + e.size, 0) + undoBytes * 2 + 1024 * 1024;
    if (Number(space.bavail) * Number(space.bsize) < required) throw new Error("Insufficient space for checkpoint and restore transaction");
  }
  const rollbackId = await saveUndo(o, manifest, plan, deletions, uiState, pruneDirs);
  if (o.ui && JSON.stringify(await o.ui.read()) !== JSON.stringify(uiState)) throw new Error("Preferences changed during checkpoint");
  await o.beforeCommit?.({rollbackId});
  await timeBackupPhase("restore.verify", () => verifyRestoreState(current, o.signal));
  const result = await timeBackupPhase("restore.transaction", () => executeRestore({...o, bindResourceIdentities: true, manifest, stageDir: stage, deletions, pruneDirs, preparedPlan: plan, expectedUiState: uiState, entriesOnly: true, replaceUi: o.mode === "full", expectedFingerprint: plan.preview.fingerprint, decisions: manifest.resources.map(r => ({resourceId: r.id, conflict: "replace" as const, activation: "enable" as const})).concat(manifest.uiState ? [{resourceId: "ui-preferences", conflict: "replace" as const, activation: "enable" as const}] : []), configurationConsent: true}));
  const preservedWarnings = current.preview.warnings.filter(warning => warning.startsWith("Preserved generated command output: "));
  return {...result, warnings: [...result.warnings, ...preservedWarnings], rollbackId, unavailable};
}

function validatePreparedSnapshot(manifest: BackupManifest) {
  try { validateManifest(manifest); } catch { throw new Error("PREPARED_SNAPSHOT_INVALID"); }
}

function coverDeletions(manifest: BackupManifest, roots: Record<string, string>, deletions: DeleteEntry[], current: Collection) {
  const bySource = new Map(restoreStateFiles(current).map(entry => [entry.source, entry]));
  const currentRoots = new Map(current.manifest.roots.map(root => [root.id, root]));
  for (const deletion of deletions) {
    let resource = manifest.resources.find(r => roots[r.rootId] && within(path.resolve(roots[r.rootId], r.relativePath), deletion.target));
    if (resource) {
      deletion.rootId = resource.rootId; deletion.root = roots[resource.rootId];
      deletion.relativePath = path.relative(deletion.root, deletion.target).split(path.sep).join("/");
      continue;
    }
    const entry = bySource.get(deletion.target);
    const prior = current.manifest.resources.find(r => r.id === entry?.resourceId);
    if (!prior) throw new Error("Deletion source descriptor missing");
    const boundary = path.resolve(currentRoots.get(prior.rootId)!.originalPath, prior.relativePath);
    const overlaps = manifest.resources.some(item => roots[item.rootId] && (within(boundary, path.resolve(roots[item.rootId], item.relativePath)) || within(path.resolve(roots[item.rootId], item.relativePath), boundary)));
    const grouped = boundary !== deletion.root && within(deletion.root, boundary) && !overlaps;
    const relativePath = grouped ? path.relative(deletion.root, boundary).split(path.sep).join("/") : deletion.relativePath;
    const configKind = /(?:^|\/)(?:auth|mcp-auth|provider-credentials|web-push)\.json$/.test(relativePath) ? "auth"
      : /(?:^|\/)models\.json$/.test(relativePath) ? "models"
      : /(?:^|\/)(?:settings|subagents|skills-lock|mcp|keybindings|automode(?:\.(?:local|settings))?)\.json$/.test(relativePath) ? "settings" : undefined;
    resource = {...prior, id: "delete-" + randomUUID(), rootId: deletion.rootId, relativePath, kind: configKind ?? prior.kind, availability: "offlineReady",
      ...(/(?:^|\/)(?:automode(?:\.(?:local|settings))?\.json|trust\.json)$/.test(relativePath) ? { securityPolicy: true } : {})};
    // Reuse the old resource boundary; only the explicit deletion list grants mutations.
    if (manifest.resources.some(r => r.stableId === resource!.stableId)) delete resource.stableId;
    if (manifest.formatVersion === 3 && !resource.stableId) resource.stableId = randomUUID();
    manifest.resources.push(resource);
  }
}

async function saveUndo(o: SnapshotRestoreOptions, manifest: BackupManifest, plan: InternalPlan, deletions: DeleteEntry[], uiState: Record<string, string>, pruneDirs: {path: string; identity: {dev: number; ino: number}}[] = [], restoreDirectories: NonNullable<BackupManifest["checkpoint"]>["removedDirectories"] = []) {
  const collection = await timeBackupPhase("checkpoint.capture", () => captureUndo({...o, manifest, roots: plan.roots, plan, deletions, pruneDirs, restoreDirectories, uiState: o.ui ? uiState : undefined}));
  const rollbackId = randomUUID(), outputPath = checkpointPath(o.agentDir, rollbackId);
  await ensurePrivateDirectory(path.dirname(outputPath));
  const pendingPath = path.join(path.dirname(outputPath), ".pending-" + rollbackId + ".pibak");
  try {
    // writeArchive authenticates its temporary output before atomic publication.
    await timeBackupPhase("checkpoint.archive", () => writeArchive({...o, outputPath: pendingPath, password: o.checkpointPassword!, collection}));
    await protect(pendingPath);
    await renameNoReplace(pendingPath, outputPath); await syncDirectory(path.dirname(outputPath));
  } finally { await fs.rm(pendingPath, {force: true}); }
  return rollbackId;
}

export async function restoreCheckpoint(o: SnapshotRestoreOptions, original: BackupManifest, stage: string) {
  if (!o.checkpointPassword) throw new Error("An encrypted checkpoint password is required");
  if (original.uiState && !o.ui) throw new Error("Preference participant is required");
  const uiState = o.ui ? await o.ui.read() : {};
  const {manifest, deletions, pruneDirs, restoreDirectories} = await materializeUndo({...o, manifest: original});
  const plan = await buildRestorePlan({...o, manifest, entriesOnly: true, currentUiState: uiState});
  if (plan.preview.resources.some(r => r.blocked || !r.mapped)) throw new Error("Checkpoint target preflight failed");
  const directoryWitnesses = new Map<string, {dev: number; ino: number} | null>();
  for (const item of restoreDirectories) {
    const target = path.resolve(plan.roots[item.rootId], item.relativePath), parents = await checkParents(target, true);
    for (const parent of parents) directoryWitnesses.set(parent.path, parent.identity);
    for (let current = target; !directoryWitnesses.has(current); current = path.dirname(current)) {
      directoryWitnesses.set(current, null);
      if (path.dirname(current) === current) throw new Error("Restore directory root unavailable");
    }
  }
  const rollbackId = await saveUndo(o, manifest, plan, deletions, uiState, pruneDirs, restoreDirectories);
  if (o.ui && JSON.stringify(await o.ui.read()) !== JSON.stringify(uiState)) throw new Error("Preferences changed during checkpoint");
  await o.beforeCommit?.({rollbackId});
  const result = await executeRestore({...o, manifest, stageDir: stage, entriesOnly: true, preparedPlan: plan, preparedDirectories: [...directoryWitnesses].map(([path, identity]) => ({path, identity})), expectedUiState: uiState, deletions, pruneDirs, restoreDirectories,
    restorePermissions: manifest.checkpoint!.permissions, replaceUi: true, configurationConsent: true,
    expectedFingerprint: plan.preview.fingerprint,
    decisions: plan.preview.resources.map(r => ({resourceId: r.id, conflict: "replace", activation: "enable"}))});
  return {...result, rollbackId};
}
