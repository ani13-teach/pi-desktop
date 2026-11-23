import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createJiti } from "jiti";
import { DefaultResourceLoader, SettingsManager } from "@earendil-works/pi-coding-agent";
import { desktopSkillInstallEnvironment, isDesktopResourcePath } from "./desktop-resource-paths.ts";
const { filteredSubagentLoaderOptions } = await createJiti(import.meta.url).import("./extension-loader-options.ts");

test("Desktop excludes legacy global skills and keeps independent copies when source disappears", async t => {
  const root = await mkdtemp(join(tmpdir(), "desktop-resource-isolation-"));
  const env = { ...process.env };
  t.after(async () => { for (const key of Object.keys(process.env)) if (!(key in env)) delete process.env[key]; Object.assign(process.env, env); await rm(root, { recursive: true, force: true }); });
  const home = join(root, "legacy"), profile = join(root, "desktop"), agentDir = join(profile, "agent"), cwd = join(root, "project");
  for (const dir of [agentDir, cwd]) await mkdir(dir, { recursive: true });
  async function skill(base, name) {
    const dir = join(base, ".agents", "skills", name);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "SKILL.md"), `---\nname: ${name}\ndescription: Isolation test\n---\nbody`);
  }
  await skill(home, "legacy-only"); await skill(profile, "desktop-copy");
  const manifestPath = join(root, "builtin-plugins.json");
  await writeFile(manifestPath, '{"schema":1,"plugins":[]}');
  process.env.HOME = home;
  process.env.PI_DESKTOP_DATA_ROOT = profile;
  assert.equal(isDesktopResourcePath(join(home, ".agents", "skills", "legacy-only", "SKILL.md")), false);
  const install = desktopSkillInstallEnvironment();
  assert.equal(install.HOME, profile);
  assert.equal(install.USERPROFILE, profile);
  assert.equal(process.env.HOME, home);
  const load = async () => {
    const settingsManager = SettingsManager.create(cwd, agentDir);
    const loader = new DefaultResourceLoader(await filteredSubagentLoaderOptions({ cwd, agentDir, settingsManager, noExtensions: true, noContextFiles: true, noThemes: true, noPromptTemplates: true }, settingsManager, { manifestPath }));
    await loader.reload();
    assert.deepEqual(loader.getSkills().skills.map(skill => skill.name), ["desktop-copy"]);
  };
  await load();
  await rm(home, { recursive: true });
  await load();
});
