import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createJiti } from "jiti";
import { DefaultResourceLoader, SettingsManager } from "@earendil-works/pi-coding-agent";
import { desktopResourceHome, desktopSkillInstallEnvironment } from "./desktop-resource-paths.ts";
const { filteredSubagentLoaderOptions } = await createJiti(import.meta.url).import("./extension-loader-options.ts");

test("Desktop reads shared global skills and installs into the real home", async t => {
  const root = await mkdtemp(join(tmpdir(), "desktop-shared-resources-"));
  const env = { ...process.env };
  t.after(async () => { for (const key of Object.keys(process.env)) if (!(key in env)) delete process.env[key]; Object.assign(process.env, env); await rm(root, { recursive: true, force: true }); });
  const home = join(root, "home"), profile = join(root, "obsolete-desktop"), agentDir = join(home, ".pi", "agent"), cwd = join(root, "project");
  for (const dir of [agentDir, cwd]) await mkdir(dir, { recursive: true });
  async function skill(base, name) {
    const dir = join(base, ".agents", "skills", name);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "SKILL.md"), `---\nname: ${name}\ndescription: Shared skill test\n---\nbody`);
  }
  await skill(home, "shared-skill"); await skill(profile, "obsolete-copy");
  const manifestPath = join(root, "builtin-plugins.json");
  await writeFile(manifestPath, '{"schema":1,"plugins":[]}');
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  process.env.PI_DESKTOP_DATA_ROOT = profile;
  assert.equal(desktopResourceHome(), homedir());
  assert.equal(desktopResourceHome(), home);
  const install = desktopSkillInstallEnvironment();
  assert.equal(install.HOME, home);
  assert.equal(install.USERPROFILE, home);
  assert.equal(install.XDG_STATE_HOME, process.env.XDG_STATE_HOME);
  assert.equal(install.FORCE_COLOR, "0");
  const settingsManager = SettingsManager.create(cwd, agentDir);
  const loader = new DefaultResourceLoader(await filteredSubagentLoaderOptions({ cwd, agentDir, settingsManager, noExtensions: true, noContextFiles: true, noThemes: true, noPromptTemplates: true }, settingsManager, { manifestPath }));
  await loader.reload();
  assert.deepEqual(loader.getSkills().skills.map(skill => skill.name), ["shared-skill"]);
});
