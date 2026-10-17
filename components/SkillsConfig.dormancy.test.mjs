import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createJiti } from "jiti";

const source = await readFile(new URL("./SkillsConfig.tsx", import.meta.url), "utf8");
const jiti = createJiti(import.meta.url, {
  jsx: { runtime: "automatic" },
  tsconfigPaths: true,
});
const { orderSkillsByDormancy, filterSkills, groupSkillsBySource, SkillDetail, CatalogPath } = await jiti.import("./SkillsConfig.tsx");
const { I18nProvider } = jiti("@/hooks/useI18n");
const render = (element) => renderToStaticMarkup(createElement(I18nProvider, null, element));
const skill = (overrides = {}) => ({ name: "test-skill", description: "Only the actual description.", filePath: "C:/fixture/.pi/skills/test/SKILL.md", baseDir: "C:/fixture/.pi/skills/test", disableModelInvocation: false, sourceInfo: { source: "project", scope: "project" }, ...overrides });

test("lists active skills before dormant skills while preserving their order", () => {
  const skills = [
    { name: "dormant-a", disableModelInvocation: true },
    { name: "active-a", disableModelInvocation: false },
    { name: "dormant-b", disableModelInvocation: true },
    { name: "active-b", disableModelInvocation: false },
  ];

  assert.deepEqual(
    orderSkillsByDormancy(skills).map((skill) => skill.name),
    ["active-a", "active-b", "dormant-a", "dormant-b"],
  );
});

test("renders dormant skills directly without a collapsible section", () => {
  assert.doesNotMatch(source, /dormantGroupsOpen|i18n\.dormant/);
  assert.match(source, /orderSkillsByDormancy\(grpSkills\)\.map\(renderSkillRow\)/);
});

test("filters names, descriptions, package sources and paths without changing the original list", () => {
  const list = [skill(), skill({ name: "other", filePath: "/elsewhere/SKILL.md", description: "", install: { package: "owner/repository@other" } })];
  assert.strictEqual(filterSkills(list, "  "), list);
  assert.deepEqual(filterSkills(list, " ACTUAL "), [list[0]]);
  assert.deepEqual(filterSkills(list, "REPOSITORY"), [list[1]]);
  assert.deepEqual(filterSkills(list, "elsewhere"), [list[1]]);
  assert.deepEqual(filterSkills(list, "no-such-item"), []);
  assert.equal(list.length, 2);
});

test("groups by actual source and install scope rather than inferring from descriptions", () => {
  const local = skill();
  const managed = skill({ name: "managed", sourceInfo: { source: "package" }, install: { scope: "global", sourceType: "github", skillsShUrl: "https://skills.sh/owner/repo/name" } });
  const explicit = skill({ name: "explicit", sourceInfo: { source: "path" } });
  const groups = groupSkillsBySource([managed, explicit, local]);
  assert.deepEqual(groups.map(({ scope, source }) => ({ scope, source })), [
    { scope: "project", source: "" }, { scope: "global", source: "skills.sh" }, { scope: "path", source: "" },
  ]);
  assert.strictEqual(groups[0].skills[0], local);
  assert.strictEqual(groups[1].skills[0], managed);
});

test("skill detail renders the actual name, description, switch state and full copyable paths", () => {
  const props = { skill: skill(), cwd: "C:/fixture", onToggle() {}, toggling: false, checkingUpdate: false, updating: false, onCheckUpdate() {}, onUpdate() {} };
  const active = render(createElement(SkillDetail, props));
  assert.match(active, /test-skill/);
  assert.match(active, /Only the actual description\./);
  assert.match(active, /role="switch" aria-checked="true"/);
  assert.match(active, /title="C:\/fixture\/\.pi\/skills\/test\/SKILL\.md"/);
  assert.match(active, /\.\/\.pi\/skills\/test\/SKILL\.md/);
  assert.match(active, /aria-label="Copy"/);
  assert.doesNotMatch(active, /Save|Use cases|Examples/);
  const dormant = render(createElement(SkillDetail, { ...props, skill: skill({ disableModelInvocation: true }), toggling: true }));
  assert.match(dormant, /role="switch" aria-checked="false" aria-busy="true"/);
  assert.match(dormant, /Hidden from model, still manually invocable/);
  assert.match(dormant, /disabled=""/);
});

test("path formatting does not treat a shared directory prefix as project-relative", () => {
  const markup = render(createElement(SkillDetail, { skill: skill({ filePath: "C:/fixture-other/SKILL.md" }), cwd: "C:/fixture", onToggle() {}, toggling: false, checkingUpdate: false, updating: false, onCheckUpdate() {}, onUpdate() {} }));
  assert.match(markup, />C:\/fixture-other\/SKILL\.md<\/code>/);
  const path = render(createElement(CatalogPath, { path: "/complete/path", display: "~/path" }));
  assert.match(path, /title="\/complete\/path">~\/path/);
});
