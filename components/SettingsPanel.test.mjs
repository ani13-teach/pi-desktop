import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = path => readFile(new URL(path, import.meta.url), "utf8");
const [panel, general, css, desktopCss, shell, themes, messages] = await Promise.all([
  read("./SettingsPanel.tsx"), read("./GeneralSettings.tsx"),
  read("../renderer/settings-refresh.css"), read("../renderer/desktop.css"),
  read("./AppShell.tsx"), read("../lib/theme.ts"), read("../lib/i18n/messages/settings-refresh.ts"),
]);

test("uses one settings dialog with all eight configuration sections", () => {
  assert.match(shell, /<SettingsPanel/);
  assert.match(shell, /initialSection=\{settingsSection\}/);
  assert.doesNotMatch(shell, /setModelsConfigOpen|setSkillsConfigOpen|setAgentsConfigOpen|setPluginsConfigOpen/);
  for (const id of ["general", "models", "skills", "agents", "plugins", "mcp", "automode", "backup"]) {
    assert.match(panel, new RegExp(`id: "${id}"`));
    assert.match(panel, new RegExp(`sectionHost\\("${id}"`));
  }
});

test("keeps visited drafts mounted while hidden panels take no layout space", () => {
  assert.match(panel, /sectionHost\("backup", <BackupSettings \/>\)/);
  assert.match(panel, /mountedSections\.has\(id\)/);
  assert.match(panel, /hidden=\{section !== id\}/);
  assert.match(css, /\.settings-section-host\[hidden\][^}]*display: none !important/);
  assert.match(css, /\.settings-section-host:not\(\[hidden\]\)[^}]*overflow: hidden/);
  assert.match(panel, /setLastSettingsSection\(nextSection\)/);
});

test("preserves project requirements and remembered list selection", async () => {
  for (const id of ["skills", "agents", "plugins"]) {
    assert.match(panel, new RegExp(`id: "${id}"[^\\n]*requiresProject: true`));
  }
  for (const component of ["ModelsConfig", "SkillsConfig", "AgentsConfig", "PluginsConfig"]) {
    assert.match(await read(`./${component}.tsx`), /getLastSettingsSelection/);
  }
});

test("provides linked tabs, arrow navigation, and a narrow-window picker", () => {
  assert.match(panel, /role="tablist"/);
  assert.match(panel, /role="tab"/);
  assert.match(panel, /aria-selected=\{selected\}/);
  assert.match(panel, /role="tabpanel"/);
  assert.match(panel, /aria-controls=/);
  assert.match(panel, /aria-labelledby=/);
  assert.match(panel, /\["ArrowLeft", "ArrowRight", "Home", "End"\]/);
  assert.match(css, /@media \(max-width: 640px\)[\s\S]*?\.settings-section-tabs[^}]*display: none/);
  assert.match(css, /@media \(max-width: 640px\)[\s\S]*?\.settings-mobile-section-picker[^}]*display: block/);
});

test("contains keyboard focus, restores the opener, and respects child Escape handlers", () => {
  assert.match(panel, /event\.defaultPrevented/);
  assert.match(panel, /event\.key !== "Tab"/);
  assert.match(panel, /element\.getClientRects\(\)\.length/);
  assert.match(panel, /previousFocus\.isConnected\) previousFocus\.focus\(\)/);
  assert.match(panel, /document\.body\.style\.overflow = "hidden"/);
});

test("protects unsaved General edits and prevents closing during a save", () => {
  assert.match(panel, /if \(generalSaving \|\| automodeSaving\) return/);
  assert.match(panel, /\(generalDirty \|\| automodeDirty\) && !window\.confirm/);
  assert.match(panel, /onDirtyChange=\{setGeneralDirty\}/);
  assert.match(panel, /onSavingChange=\{setGeneralSaving\}/);
  assert.match(panel, /disabled=\{generalSaving \|\| automodeSaving\}/);
});

test("shows every supported palette without silently dropping existing themes", () => {
  for (const id of ["light", "dark", "mist", "rose", "pine", "auto"]) assert.match(themes, new RegExp(`id: "${id}"`));
  assert.match(general, /\[\.\.\.THEME_OPTIONS\]/);
  assert.match(general, /themeOptions\.map/);
  assert.match(general, /type="radio"/);
  assert.match(general, /checked=\{draft\.theme === option\.id\}/);
  assert.match(general, /update\("theme", option\.id\)/);
});

test("groups appearance, conversation, quick actions, tools, and language into cards", () => {
  for (const icon of ["appearance", "chat", "quick", "code", "shell", "push", "language"]) assert.match(general, new RegExp(`<Section icon="${icon}"`));
  assert.match(general, /className="settings-language-options"/);
  assert.match(general, /aria-checked=\{draft\.locale === plugin\.id\}/);
  for (const label of ["thinkingExpandedDefault", "chatContentWidth", "chatContentFontSize", "quoteSelection"]) assert.match(general, new RegExp(`t\\("settings\\.${label}"\\)`));
  assert.match(css, /\.general-setting-row[^}]*grid-template-columns/);
  assert.match(css, /\.general-range-row[^}]*grid-template-columns: minmax\(0, 1fr\)/);
});

test("General edits are drafts and persistence happens through a real save action", () => {
  assert.match(general, /const dirty = JSON\.stringify\(draft\) !== JSON\.stringify\(baseline\)/);
  assert.match(general, /if \(savingRef\.current \|\| !dirty\) return/);
  assert.match(general, /draft\[key\] === baselineRef\.current\[key\]/);
  assert.match(general, /method: "PUT"[\s\S]*body: JSON\.stringify\(\{ enabled: draft\[key\] \}\)/);
  assert.match(general, /setThemePreference\(draft\.theme\)/);
  assert.match(general, /setThinkingExpandedByDefault\(draft\.thinking\)/);
  assert.match(general, /disabled=\{saving \|\| !dirty\}/);
  assert.match(general, /baselineRef\.current = next/);
  assert.match(general, /setReloadNeeded\(true\)/);
});

test("keeps General content scrolling separately from its fixed action footer", () => {
  assert.match(general, /className="general-settings-scroll"/);
  assert.match(general, /<ConfigFooter status=/);
  assert.match(css, /\.general-settings-scroll[^}]*overflow-y: auto/);
  assert.match(css, /\.settings-general\.general-settings-page[^}]*overflow: hidden/s);
  assert.match(css, /\.settings-dialog-surface \.config-footer[^}]*background: var\(--bg\)/);
  assert.match(css, /max-height: calc\(100dvh - 48px\)/);
});

test("loads every redesigned page stylesheet after the shared settings foundation", () => {
  for (const name of ["settings-refresh", "automode-settings", "models-settings", "catalog-settings", "agents-settings", "backup-settings"]) {
    assert.match(desktopCss, new RegExp(`@import "\\./${name}\\.css"`));
  }
  assert.match(desktopCss, /@import "\.\.\/app\/settings\.css"/);
});

test("ships new General interface labels in three locales", () => {
  for (const key of ["save", "reset", "unsaved", "saved", "discardConfirm", "reloadFailed"]) {
    assert.equal((messages.match(new RegExp(`"settingsUi\\.${key}":`, "g")) ?? []).length, 3);
  }
});
