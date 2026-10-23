import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { createJiti } from "jiti";
import { DefaultResourceLoader, ProjectTrustStore, SettingsManager } from "@earendil-works/pi-coding-agent";
const jiti = createJiti(import.meta.url);
const { filteredSubagentLoaderOptions: filter } = await jiti.import("./extension-loader-options.ts");
const { FilteredResourceLoader } = await jiti.import("./filtered-resource-loader.ts");
const { ensureLocalPluginInstallation, removeInstalledLocalPlugin } = await jiti.import("./local-plugin-installation.ts");
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "pi-filtered-extensions-"));
  const cwd = join(root, "project"), agentDir = join(root, "agent"), programRoot = join(root, "program");
  for (const path of [cwd, agentDir, programRoot]) await mkdir(path);
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const installation = { agentDir, programRoot: resolve("dist/main") };
  await ensureLocalPluginInstallation(installation);
  for (const name of ["pi-shared-extensions", "pi-subagents"]) await removeInstalledLocalPlugin(installation, join(agentDir, "local-plugins", name));
  await rm(join(agentDir, "settings.json"), { force: true });
  const options = { cwd, agentDir, settingsManager: SettingsManager.create(cwd, agentDir),
    noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true };
  const file = async path => { await mkdir(join(path, ".."), { recursive: true }); await writeFile(path, 'export default function(pi) { pi.registerCommand("fixture-command", { handler: async()=>{} }); }'); return path; };
  return { root, cwd, agentDir, programRoot, options, file };
}
async function resources(root, name) {
  const paths = { skills: join(root, "skills", name, "SKILL.md"), prompts: join(root, "prompts", `${name}.md`), themes: join(root, "themes", `${name}.json`) };
  for (const path of Object.values(paths)) await mkdir(join(path, ".."), { recursive: true });
  await writeFile(paths.skills, `---\nname: ${name}\ndescription: Resource regression fixture\n---\nSkill body`);
  await writeFile(paths.prompts, `Prompt ${name}`);
  const theme = JSON.parse(await readFile(new URL("./modes/interactive/theme/dark.json", import.meta.resolve("@earendil-works/pi-coding-agent")), "utf8"));
  await writeFile(paths.themes, JSON.stringify({ ...theme, name }));
  return paths;
}
async function resourcePackage(root, name) {
  await mkdir(root, { recursive: true });
  await writeFile(join(root, "package.json"), JSON.stringify({ name, version: "1.0.0", pi: { extensions: [], skills: ["./skills"], prompts: ["./prompts"], themes: ["./themes"] } }));
  return resources(root, name);
}
function assertResources(loader, names, root) {
  assert.deepEqual(loader.getPrompts().prompts.filter(p => p.filePath.startsWith(root)).map(p => p.name).sort(), [...names].sort());
  assert.deepEqual(loader.getSkills().skills.filter(s => s.filePath.startsWith(root)).map(s => s.name).sort(), [...names].sort());
  assert.deepEqual(loader.getThemes().themes.filter(t => t.sourcePath?.startsWith(root)).map(t => t.name).sort(), [...names].sort());
  assert.deepEqual(loader.getPrompts().diagnostics, []);
  assert.deepEqual(loader.getSkills().diagnostics, []);
  assert.deepEqual(loader.getThemes().diagnostics, []);
}
test("ordinary configured files load and explicit negatives suppress imports", async t => {
  const s = await fixture(t), path = await s.file(join(s.agentDir, "extra.ts"));
  await writeFile(join(s.agentDir, "settings.json"), JSON.stringify({ extensions: [path] }));
  let filtered = await filter(s.options, s.options.settingsManager, { programRoot: s.programRoot });
  assert.deepEqual(filtered.additionalExtensionPaths, [path]);
  await writeFile(join(s.agentDir, "settings.json"), JSON.stringify({ extensions: [path, "-" + path] }));
  filtered = await filter(s.options, s.options.settingsManager, { programRoot: s.programRoot });
  assert.deepEqual(filtered.additionalExtensionPaths, []);
});
test("noExtensions disables automatic discovery but explicit file paths retain SDK semantics", async t => {
  const s = await fixture(t), path = await s.file(join(s.agentDir, "extensions", "ordinary.ts"));
  s.options.noExtensions = true;
  assert.deepEqual((await filter(s.options, s.options.settingsManager, { programRoot: s.programRoot })).additionalExtensionPaths, []);
  const explicit = [path, path]; s.options.additionalExtensionPaths = explicit;
  const filtered = await filter(s.options, s.options.settingsManager, { programRoot: s.programRoot });
  assert.deepEqual(filtered.additionalExtensionPaths, [path]); assert.deepEqual(explicit, [path, path]);
});
test("obsolete builtin selectors never become executable disk paths", async t => {
  const s = await fixture(t);
  s.options.additionalExtensionPaths = ["builtin:responses-instructions", "builtin:pi-subagents"];
  assert.deepEqual((await filter(s.options, s.options.settingsManager, { programRoot: s.programRoot })).additionalExtensionPaths, []);
});
test("file package names receive no host-owned suppression", async t => {
  const s = await fixture(t), path = await s.file(join(s.agentDir, "extensions", "pi-subagents", "index.ts"));
  const filtered = await filter(s.options, s.options.settingsManager, { programRoot: s.programRoot });
  assert.deepEqual(filtered.additionalExtensionPaths, [path]);
  const loader = new DefaultResourceLoader(filtered); await loader.reload();
  assert.deepEqual(loader.getExtensions().errors, []);
});
test("dynamic reload grants and revokes project trust before import while retaining one SDK loader", async t => {
  const s = await fixture(t), path = await s.file(join(s.cwd, ".pi", "extensions", "project.ts"));
  s.options.extensionFactories = [{ name: "security-bridge", factory(pi) { pi.on("tool_call", () => undefined); } }];
  const loader = new FilteredResourceLoader(s.options);
  const hasProject = () => loader.getExtensions().extensions.some(e => e.path === path);
  await loader.reload(); assert.equal(hasProject(), false);
  const trust = new ProjectTrustStore(s.agentDir); trust.set(s.cwd, true);
  await loader.reload(); assert.equal(hasProject(), true);
  trust.set(s.cwd, false);
  await writeFile(path, 'throw new Error("REVOKED_PROJECT_FACTORY_EXECUTED")');
  await loader.reload(); assert.equal(hasProject(), false);
  assert.deepEqual(loader.getExtensions().errors, []);
  assert.ok(loader.getExtensions().extensions.some(e => e.path === "<inline:security-bridge>"));
});

test("approved lists retain default, top-level configured and installed npm resources across reload", async t => {
  const s = await fixture(t);
  const defaults = await resources(s.agentDir, "default-resource");
  const top = await resources(join(s.agentDir, "configured"), "configured-resource");
  const npm = await resourcePackage(join(s.agentDir, "npm", "node_modules", "npm-resource"), "npm-resource");
  await writeFile(join(s.agentDir, "settings.json"), JSON.stringify({ packages: ["npm:npm-resource@1.0.0"], skills: [top.skills], prompts: [top.prompts], themes: [top.themes] }));
  const options = { ...s.options, noExtensions: true, noSkills: false, noPromptTemplates: false, noThemes: false };
  const filtered = await filter(options, options.settingsManager, { programRoot: s.programRoot });
  for (const [kind, key] of [["skills", "additionalSkillPaths"], ["prompts", "additionalPromptTemplatePaths"], ["themes", "additionalThemePaths"]]) {
    assert.deepEqual(filtered[key].filter(path => path.startsWith(s.root)).sort(), [defaults[kind], top[kind], npm[kind]].sort(), kind);
  }
  assert.equal(filtered.noSkills, true);
  assert.equal(filtered.noPromptTemplates, true);
  assert.equal(filtered.noThemes, true);
  const sdk = new DefaultResourceLoader(filtered);
  await sdk.reload();
  const names = ["default-resource", "configured-resource", "npm-resource"];
  assertResources(sdk, names, s.root);
  const inherited = new FilteredResourceLoader(options, { loader: sdk, extensionPaths: filtered.additionalExtensionPaths });
  const fresh = new FilteredResourceLoader(options);
  for (const loader of [inherited, fresh]) {
    await loader.reload();
    assertResources(loader, names, s.root);
    await writeFile(top.prompts, "Updated prompt body");
    await loader.reload();
    assertResources(loader, names, s.root);
    assert.equal(loader.getPrompts().prompts.find(p => p.name === "configured-resource").content, "Updated prompt body");
  }
  assert.strictEqual(inherited.getPrompts().prompts, sdk.getPrompts().prompts);
});

test("controlled directory escapes and program installation resources cannot re-enter SDK discovery", async t => {
  const s = await fixture(t);
  const outsideRoot = join(s.root, "outside-package");
  const escaped = await resourcePackage(outsideRoot, "escaped-resource");
  const programRoot = join(s.programRoot, "local-plugins", "program-package");
  const program = await resourcePackage(programRoot, "program-resource");
  const link = join(s.agentDir, "local-plugins", "escaped-package");
  await symlink(outsideRoot, link, process.platform === "win32" ? "junction" : "dir");
  const linked = Object.fromEntries(Object.entries(escaped).map(([kind, path]) => [kind, join(link, path.slice(outsideRoot.length + 1))]));
  const configured = Object.fromEntries(["skills", "prompts", "themes"].map(kind => [kind, [linked[kind], program[kind]]]));
  await writeFile(join(s.agentDir, "settings.json"), JSON.stringify({ packages: [link, programRoot], ...configured }));
  const options = { ...s.options, noExtensions: true, noSkills: false, noPromptTemplates: false, noThemes: false,
    additionalSkillPaths: configured.skills, additionalPromptTemplatePaths: configured.prompts, additionalThemePaths: configured.themes };
  const filtered = await filter(options, options.settingsManager, { programRoot: s.programRoot });
  for (const key of ["additionalSkillPaths", "additionalPromptTemplatePaths", "additionalThemePaths"]) {
    assert.deepEqual(filtered[key].filter(path => path.startsWith(s.root)), [], key);
  }
  const sdk = new DefaultResourceLoader(filtered);
  await sdk.reload();
  assertResources(sdk, [], s.root);
});
