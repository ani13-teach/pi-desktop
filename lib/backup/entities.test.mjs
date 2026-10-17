import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {Socket} from "node:net";
import {createBackup, restoreBackup} from "./index.ts";
import {planEntityMerge, rewriteEntityConfig} from "./entities.ts";
import {IDENTITY_FILE} from "./snapshot-rules.ts";

const ids = {
  incoming: "11111111-1111-4111-8111-111111111111",
  named: "22222222-2222-4222-8222-222222222222",
  local: "33333333-3333-4333-8333-333333333333",
  model: "44444444-4444-4444-8444-444444444444",
  namedModel: "55555555-5555-4555-8555-555555555555",
  localModel: "66666666-6666-4666-8666-666666666666",
  branch: "77777777-7777-4777-8777-777777777777",
};
const identity = (type, id, key, extra = {}) => ({type, id, key, scope: "agent", ...extra});
const catalog = entities => ({version: 1, items: [], entities});
const ordered = (values, reverse) => reverse ? [...values].reverse() : values;
async function put(root, name, value) {
  const file = path.join(root, name);
  await fs.mkdir(path.dirname(file), {recursive: true});
  await fs.writeFile(file, typeof value === "string" ? value : JSON.stringify(value));
}
const read = async (root, name) => JSON.parse(await fs.readFile(path.join(root, name), "utf8"));
async function fixture(t) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "backup-entity-collision-"));
  t.after(() => fs.rm(base, {recursive: true, force: true}));
  const source = path.join(base, "source"), target = path.join(base, "target"), homeDir = path.join(base, "home");
  await Promise.all([source, target, homeDir].map(dir => fs.mkdir(dir)));
  const archivePath = path.join(base, "entities.pibak");
  return {source, target,
    create: () => createBackup({agentDir: source, homeDir, outputPath: archivePath, password: "test-password"}),
    restore: (extra = {}) => restoreBackup({agentDir: target, homeDir, archivePath, password: "test-password", checkpointPassword: "test-checkpoint", mode: "merge", ...extra}),
  };
}

function blockNetwork(t) {
  let attempts = 0;
  const blocked = () => { attempts++; throw new Error("Unexpected network activation during backup restore"); };
  t.mock.method(globalThis, "fetch", blocked);
  t.mock.method(Socket.prototype, "connect", blocked);
  return () => assert.equal(attempts, 0);
}
function oauth(label, command = false) {
  return {
    type: "oauth", token: label + "-TOKEN",
    access_token: label + "-ACCESS", refresh_token: label + "-REFRESH", token_type: "Bearer",
    expires_at: 1893456000, expires_in: 3600, scope: "tools:read offline_access",
    clientId: label + "-CLIENT", clientSecret: label + "-SECRET",
    tokens: {accessToken: label + "-NESTED-ACCESS", refreshToken: label + "-NESTED-REFRESH", expiresAt: 1893456000000},
    oauth: {issuer: "https://oauth.invalid/" + label, scopes: ["tools:read", "offline_access"], client: {id: label + "-CLIENT", secret: label + "-SECRET"}},
    ...(command ? {command: "pi-backup-credential-metadata-not-a-server-command"} : {}),
  };
}

for (const wrapper of ["mcpServers", "credentials"]) for (const mode of ["full", "merge"]) for (const reverse of [false, true]) {
  test(`real ${mode} preserves complete OAuth credentials in ${wrapper} (${reverse ? "reversed" : "forward"})`, async t => {
    const noNetwork = blockNetwork(t), f = await fixture(t);
    const originalAlias = "account-backup-11111111", localOnly = "local-only";
    const sourcePairs = ordered([["account", "SOURCE"], [originalAlias, "NAMED"]], reverse);
    const server = label => ({url: "https://mcp.invalid/" + label});
    const sourceCredentials = Object.fromEntries(sourcePairs.map(([name, label]) => [name, oauth(label, label === "NAMED")]));
    const localCredentials = {account: oauth("LOCAL"), [localOnly]: oauth("LOCAL-ONLY", true)};
    await put(f.source, "mcp.json", {mcpServers: Object.fromEntries(sourcePairs.map(([name, label]) => [name, server(label)]))});
    await put(f.source, "mcp-auth.json", {[wrapper]: sourceCredentials});
    await put(f.source, "settings.json", {mcpServer: "account", agents: [{serverName: originalAlias}]});
    await put(f.source, IDENTITY_FILE, catalog(ordered([identity("mcp", ids.incoming, "account"), identity("mcp", ids.named, originalAlias)], reverse)));
    await put(f.target, "mcp.json", {mcpServers: {account: server("LOCAL"), [localOnly]: server("LOCAL-ONLY")}});
    await put(f.target, "mcp-auth.json", {[wrapper]: localCredentials});
    await put(f.target, IDENTITY_FILE, catalog([identity("mcp", ids.local, "account"), identity("mcp", ids.branch, localOnly)]));
    await f.create();
    const incomingName = mode === "merge" ? originalAlias + "-2" : "account";
    const expectedCredentials = {[incomingName]: oauth("SOURCE"), [originalAlias]: oauth("NAMED", true), ...(mode === "merge" ? localCredentials : {})};
    const expectedServers = {[incomingName]: server("SOURCE"), [originalAlias]: server("NAMED"), ...(mode === "merge" ? {account: server("LOCAL"), [localOnly]: server("LOCAL-ONLY")} : {})};
    let previous;
    for (let round = 0; round < (mode === "merge" ? 3 : 1); round++) {
      const result = await f.restore({mode});
      assert.equal(result.committed, true);
      assert.equal(result.unavailable, 0);
      assert.deepEqual(await read(f.target, "mcp-auth.json"), {[wrapper]: expectedCredentials});
      assert.deepEqual(await read(f.target, "mcp.json"), {mcpServers: expectedServers});
      assert.deepEqual(await read(f.target, "settings.json"), {mcpServer: incomingName, agents: [{serverName: originalAlias}]});
      const entities = (await read(f.target, IDENTITY_FILE)).entities.filter(e => e.type === "mcp");
      assert.equal(entities.length, mode === "merge" ? 4 : 2);
      assert.equal(new Set(entities.map(e => e.key)).size, entities.length);
      assert.equal(new Set(entities.map(e => e.id)).size, entities.length);
      assert.equal(entities.find(e => e.id === ids.incoming).key, incomingName);
      assert.equal(entities.find(e => e.id === ids.named).key, originalAlias);
      if (mode === "merge") {
        assert.equal(entities.find(e => e.id === ids.local).key, "account");
        assert.equal(entities.find(e => e.id === ids.branch).key, localOnly);
      }
      assert.ok(entities.every(e => !e.unavailable));
      const current = entities.map(({id, key, sourceId, branch}) => ({id, key, sourceId, branch})).sort((a, b) => a.id.localeCompare(b.id));
      if (previous) assert.deepEqual(current, previous);
      previous = current;
      noNetwork();
    }
  });
}

for (const mode of ["full", "merge"]) test(`real ${mode} still validates MCP definitions in mcp.json and settings.json without activating servers`, async t => {
  const noNetwork = blockNetwork(t), f = await fixture(t);
  const servers = prefix => ({
    [prefix + "Malformed"]: {url: 17},
    [prefix + "Missing"]: {command: "pi-backup-nonexistent-server-validation-command"},
    [prefix + "Http"]: {url: "https://mcp.invalid/" + prefix},
  });
  for (const filename of ["mcp.json", "settings.json"]) {
    await put(f.source, filename, {mcpServers: servers("incoming")});
    await put(f.target, filename, {mcpServers: servers("local")});
  }
  await f.create();
  const result = await f.restore({mode});
  assert.equal(result.committed, true);
  assert.ok(result.unavailable > 0);
  for (const filename of ["mcp.json", "settings.json"]) {
    const restored = (await read(f.target, filename)).mcpServers;
    for (const prefix of mode === "merge" ? ["incoming", "local"] : ["incoming"]) {
      assert.deepEqual(restored[prefix + "Malformed"], {enabled: false});
      assert.deepEqual(restored[prefix + "Missing"], {command: "pi-backup-nonexistent-server-validation-command", enabled: false});
      assert.deepEqual(restored[prefix + "Http"], {url: "https://mcp.invalid/" + prefix});
    }
    if (mode === "full") assert.ok(Object.keys(restored).every(key => key.startsWith("incoming")));
  }
  noNetwork();
});

for (const reverse of [false, true]) {
  for (const type of ["provider", "mcp"]) {
    for (const branch of type === "provider" ? [false, true] : [false]) {
      test(`real merge preserves ${type} aliases and incoming original names (${reverse ? "reversed" : "forward"}, ${branch ? "shared ID model branch" : "independent IDs"})`, async t => {
        const f = await fixture(t);
        const suffix = branch ? ids.model.slice(0, 8) : ids.incoming.slice(0, 8);
        const originalAlias = "account-backup-" + suffix;
        const pairs = ordered([["account", "SOURCE"], [originalAlias, "NAMED"]], reverse);
        const sourceEntities = ordered([
          identity(type, ids.incoming, "account"),
          identity(type, ids.named, originalAlias),
        ], reverse);
        const localId = branch ? ids.incoming : ids.local;
        const localEntities = [identity(type, localId, "account")];
        if (type === "provider") {
          sourceEntities.push(identity("model", ids.model, "model", {parentId: ids.incoming}), identity("model", ids.namedModel, "model", {parentId: ids.named}));
          localEntities.push(identity("model", ids.localModel, "model", {parentId: localId}));
          const provider = label => ({baseUrl: "https://" + label.toLowerCase() + ".invalid", models: [{id: "model", name: label}]});
          await put(f.source, "models.json", {providers: Object.fromEntries(pairs.map(([name, label]) => [name, provider(label)]))});
          await put(f.source, "auth.json", Object.fromEntries(pairs.map(([name, label]) => [name, {type: "api_key", key: label}])));
          await put(f.source, "provider-credentials.json", {providers: Object.fromEntries(pairs.map(([name, label]) => [name, {token: label}]))});
          await put(f.source, "settings.json", {
            defaultProvider: "account", defaultModel: "account/model",
            scopedModels: ["account/model", originalAlias + "/model"],
            allowedModels: ["account/model", originalAlias + "/model"],
            modelFavorites: ["account/model", originalAlias + "/model"],
            agents: [{providerId: originalAlias, modelId: originalAlias + "/model"}],
          });
          await put(f.source, "agents/collision.md", "---\nprovider: account\nmodel: account/model\n---\nBody\n");
          await put(f.target, "models.json", {providers: {account: provider("LOCAL")}});
          await put(f.target, "auth.json", {account: {type: "api_key", key: "LOCAL"}});
          await put(f.target, "provider-credentials.json", {providers: {account: {token: "LOCAL"}}});
        } else {
          await put(f.source, "mcp.json", {mcpServers: Object.fromEntries(pairs.map(([name, label]) => [name, {command: "node", args: [label]}]))});
          const credentials = Object.fromEntries(pairs.map(([name, label]) => [name, {token: label}]));
          await put(f.source, "mcp-auth.json", reverse ? {servers: credentials} : credentials);
          await put(f.source, "settings.json", {mcpServer: "account", agents: [{serverName: originalAlias}]});
          await put(f.target, "mcp.json", {mcpServers: {account: {command: "node", args: ["LOCAL"]}}});
          await put(f.target, "mcp-auth.json", reverse ? {servers: {account: {token: "LOCAL"}}} : {account: {token: "LOCAL"}});
        }
        await put(f.source, IDENTITY_FILE, catalog(sourceEntities));
        await put(f.target, IDENTITY_FILE, catalog(localEntities));
        await f.create();
        let previous;
        for (let round = 0; round < 3; round++) {
          assert.equal((await f.restore()).committed, true);
          const restoredCatalog = await read(f.target, IDENTITY_FILE);
          const entities = restoredCatalog.entities.filter(e => e.type === type);
          assert.equal(entities.length, 3);
          assert.equal(new Set(entities.map(e => e.key)).size, 3);
          assert.equal(new Set(entities.map(e => e.id)).size, 3);
          const named = entities.find(e => e.id === ids.named);
          const incoming = branch ? entities.find(e => e.sourceId === ids.incoming && e.branch === ids.model) : entities.find(e => e.id === ids.incoming);
          assert.ok(incoming);
          assert.equal(named.key, originalAlias);
          assert.equal(incoming.key, originalAlias + "-2");
          assert.equal(entities.find(e => e.id === localId).key, "account");
          const current = entities.map(({id, key, sourceId, branch}) => ({id, key, sourceId, branch})).sort((a, b) => a.id.localeCompare(b.id));
          if (previous) assert.deepEqual(current, previous);
          previous = current;
          const settings = await read(f.target, "settings.json");
          if (type === "provider") {
            const models = (await read(f.target, "models.json")).providers;
            const auth = await read(f.target, "auth.json");
            const credentials = (await read(f.target, "provider-credentials.json")).providers;
            assert.equal(Object.keys(models).length, 3);
            assert.equal(Object.keys(auth).length, 3);
            assert.equal(Object.keys(credentials).length, 3);
            for (const [name, label] of [["account", "LOCAL"], [incoming.key, "SOURCE"], [named.key, "NAMED"]]) {
              assert.equal(models[name].baseUrl, "https://" + label.toLowerCase() + ".invalid");
              assert.equal(models[name].models[0].name, label);
              assert.equal(auth[name].key, label);
              assert.equal(credentials[name].token, label);
            }
            assert.equal(settings.defaultProvider, incoming.key);
            assert.equal(settings.defaultModel, incoming.key + "/model");
            for (const key of ["scopedModels", "allowedModels", "modelFavorites"]) assert.deepEqual(settings[key], [incoming.key + "/model", named.key + "/model"]);
            assert.deepEqual(settings.agents, [{providerId: named.key, modelId: named.key + "/model"}]);
            const markdown = await fs.readFile(path.join(f.target, "agents/collision.md"), "utf8");
            assert.equal(markdown, `---\nprovider: ${incoming.key}\nmodel: ${incoming.key}/model\n---\nBody\n`);
            for (const [id, parentId] of [[ids.model, incoming.id], [ids.namedModel, named.id], [ids.localModel, localId]]) assert.equal(restoredCatalog.entities.find(e => e.id === id).parentId, parentId);
          } else {
            const servers = (await read(f.target, "mcp.json")).mcpServers;
            const document = await read(f.target, "mcp-auth.json"), auth = reverse ? document.servers : document;
            assert.equal(Object.keys(servers).length, 3);
            assert.equal(Object.keys(auth).length, 3);
            for (const [name, label] of [["account", "LOCAL"], [incoming.key, "SOURCE"], [named.key, "NAMED"]]) {
              assert.deepEqual(servers[name].args, [label]);
              assert.equal(auth[name].token, label);
            }
            assert.equal(settings.mcpServer, incoming.key);
            assert.deepEqual(settings.agents, [{serverName: named.key}]);
          }
        }
      });
    }
  }
}

test("real repeated merge preserves wrapped MCP credentials and references through an existing alias", async t => {
  const f = await fixture(t), alias = "account-backup-11111111";
  const server = label => ({command: "node", args: [label]});
  await put(f.source, "mcp.json", {mcpServers: {account: server("SOURCE"), [alias]: server("NAMED")}});
  await put(f.source, "mcp-auth.json", {servers: {account: {token: "SOURCE"}, [alias]: {token: "NAMED"}}});
  await put(f.source, "settings.json", {mcpServer: "account", agents: [{serverName: alias}]});
  await put(f.source, IDENTITY_FILE, catalog([identity("mcp", ids.incoming, "account"), identity("mcp", ids.named, alias)]));
  await put(f.target, "mcp.json", {mcpServers: {account: server("LOCAL"), [alias]: server("SOURCE")}});
  await put(f.target, "mcp-auth.json", {servers: {account: {token: "LOCAL"}, [alias]: {token: "PREVIOUS"}}});
  await put(f.target, IDENTITY_FILE, catalog([identity("mcp", ids.local, "account"), identity("mcp", ids.incoming, alias)]));
  await f.create();
  const renamed = alias + "-backup-22222222";
  for (let round = 0; round < 3; round++) {
    assert.equal((await f.restore()).committed, true);
    const definitions = (await read(f.target, "mcp.json")).mcpServers;
    const auth = (await read(f.target, "mcp-auth.json")).servers;
    assert.deepEqual(definitions, {account: server("LOCAL"), [alias]: server("SOURCE"), [renamed]: server("NAMED")});
    assert.deepEqual(auth, {account: {token: "LOCAL"}, [alias]: {token: "SOURCE"}, [renamed]: {token: "NAMED"}});
    assert.deepEqual(await read(f.target, "settings.json"), {mcpServer: alias, agents: [{serverName: renamed}]});
    const entities = (await read(f.target, IDENTITY_FILE)).entities.filter(e => e.type === "mcp");
    assert.equal(entities.length, 3);
    assert.equal(entities.find(e => e.id === ids.incoming).key, alias);
    assert.equal(entities.find(e => e.id === ids.named).key, renamed);
    assert.equal(entities.find(e => e.id === ids.local).key, "account");
  }
});

for (const type of ["provider", "mcp"]) for (const reverse of [false, true]) {
  test(`existing ${type} alias retains its identity when an incoming original claims that name (${reverse ? "reversed" : "forward"})`, () => {
    const alias = "account-backup-11111111";
    const incoming = ordered([identity(type, ids.incoming, "account"), identity(type, ids.named, alias)], reverse);
    let local = catalog([identity(type, ids.local, "account"), identity(type, ids.incoming, alias)]);
    for (let round = 0; round < 3; round++) {
      const plan = planEntityMerge(catalog(incoming), local, "agent", "merge", new Set(["account", alias]));
      const mapping = type === "provider" ? plan.providers : plan.mcp;
      assert.equal(mapping.get("account"), alias);
      assert.equal(mapping.get(alias), alias + "-backup-22222222");
      assert.equal(new Set(mapping.values()).size, 2);
      assert.equal(new Set(plan.entities.map(e => e.key)).size, 3);
      assert.equal(plan.entities.find(e => e.id === ids.incoming).key, alias);
      assert.equal(plan.entities.find(e => e.id === ids.named).key, mapping.get(alias));
      const credentials = {account: {token: "SOURCE"}, [alias]: {token: "NAMED"}};
      const expected = {[alias]: {token: "SOURCE"}, [mapping.get(alias)]: {token: "NAMED"}};
      const wrappers = type === "provider" ? [undefined, "providers"] : [undefined, "servers", "mcpServers", "credentials"];
      for (const wrapper of wrappers) {
        const rewritten = rewriteEntityConfig(wrapper ? {[wrapper]: credentials} : credentials, type === "provider" ? "auth.json" : "mcp-auth.json", plan);
        assert.deepEqual(rewritten, wrapper ? {[wrapper]: expected} : expected);
      }
      local = catalog(plan.entities);
    }
  });
}

for (const type of ["provider", "mcp"]) for (const reverse of [false, true]) {
  test(`${type} suffix allocation skips both local and incoming reserved names (${reverse ? "reversed" : "forward"})`, () => {
    const alias = "account-backup-11111111";
    const source = catalog(ordered([
      identity(type, ids.incoming, "account"),
      identity(type, ids.named, alias),
      identity(type, ids.branch, alias + "-2"),
    ], reverse));
    const local = catalog([identity(type, ids.local, "account"), identity(type, ids.localModel, alias + "-3")]);
    const plan = planEntityMerge(source, local, "agent", "merge", new Set(source.entities.map(e => e.key)));
    const mapping = type === "provider" ? plan.providers : plan.mcp;
    assert.equal(mapping.get("account"), alias + "-4");
    assert.equal(mapping.get(alias), alias);
    assert.equal(mapping.get(alias + "-2"), alias + "-2");
    assert.equal(new Set(mapping.values()).size, 3);
    assert.equal(new Set(plan.entities.map(e => e.key)).size, 5);
  });
  test(`${type} identity matching cannot consume another incoming ID through its business ID (${reverse ? "reversed" : "forward"})`, () => {
    const source = catalog(ordered([
      identity(type, ids.incoming, "account", {businessId: "shared"}),
      identity(type, ids.named, "named", {businessId: "shared"}),
    ], reverse));
    let local = catalog([identity(type, ids.named, "retained-alias", {businessId: "shared"})]);
    for (let round = 0; round < 3; round++) {
      const plan = planEntityMerge(source, local, "agent", "merge", new Set(["account", "named"]));
      const mapping = type === "provider" ? plan.providers : plan.mcp;
      assert.equal(mapping.get("account"), "account");
      assert.equal(mapping.get("named"), "retained-alias");
      assert.equal(new Set(mapping.values()).size, 2);
      assert.equal(plan.entities.length, 2);
      assert.equal(plan.entities.find(e => e.id === ids.incoming).key, "account");
      assert.equal(plan.entities.find(e => e.id === ids.named).key, "retained-alias");
      local = catalog(plan.entities);
    }
  });
}

for (const reverse of [false, true]) test(`sourceId matching cannot take an ID owned by a different incoming provider (${reverse ? "reversed" : "forward"})`, () => {
  const alias = "account-backup-44444444";
  const source = catalog(ordered([
    identity("provider", ids.incoming, "account"),
    identity("provider", ids.named, alias),
    identity("model", ids.model, "model", {parentId: ids.incoming}),
  ], reverse));
  let local = catalog([
    identity("provider", ids.incoming, "account"),
    identity("model", ids.localModel, "model", {parentId: ids.incoming}),
    identity("provider", ids.named, alias, {sourceId: ids.incoming, branch: ids.model}),
  ]);
  let branchId;
  for (let round = 0; round < 3; round++) {
    const plan = planEntityMerge(source, local, "agent", "merge", new Set(["account", alias]));
    assert.equal(plan.providers.get(alias), alias);
    assert.equal(plan.providers.get("account"), alias + "-2");
    assert.equal(new Set(plan.providers.values()).size, 2);
    const branch = plan.entities.find(e => e.type === "provider" && e.key === alias + "-2");
    assert.notEqual(branch.id, ids.named);
    assert.notEqual(branch.id, ids.incoming);
    assert.equal(branch.sourceId, ids.incoming);
    assert.equal(branch.branch, ids.model);
    if (branchId) assert.equal(branch.id, branchId);
    branchId = branch.id;
    assert.equal(plan.entities.find(e => e.id === ids.named).key, alias);
    assert.equal(plan.entities.find(e => e.id === ids.model).parentId, branch.id);
    assert.equal(plan.entities.filter(e => e.type === "provider").length, 3);
    local = catalog(plan.entities);
  }
});

for (const reverse of [false, true]) test(`existing sourceId/branch alias is reused without consuming a different incoming identity (${reverse ? "reversed" : "forward"})`, () => {
  const alias = "account-backup-44444444";
  const source = catalog(ordered([
    identity("provider", ids.incoming, "account"),
    identity("provider", ids.named, alias),
    identity("model", ids.model, "model", {parentId: ids.incoming}),
  ], reverse));
  let local = catalog([
    identity("provider", ids.incoming, "account"),
    identity("model", ids.localModel, "model", {parentId: ids.incoming}),
    identity("provider", ids.branch, alias, {sourceId: ids.incoming, branch: ids.model}),
    identity("model", ids.model, "model", {parentId: ids.branch}),
  ]);
  for (let round = 0; round < 3; round++) {
    const plan = planEntityMerge(source, local, "agent", "merge", new Set(["account", alias]));
    assert.equal(plan.providers.get("account"), alias);
    assert.equal(plan.providers.get(alias), alias + "-backup-22222222");
    assert.equal(new Set(plan.providers.values()).size, 2);
    assert.equal(plan.entities.find(e => e.id === ids.branch).sourceId, ids.incoming);
    assert.equal(plan.entities.find(e => e.id === ids.branch).branch, ids.model);
    assert.equal(plan.entities.find(e => e.id === ids.model).parentId, ids.branch);
    assert.equal(plan.entities.find(e => e.id === ids.named).key, plan.providers.get(alias));
    local = catalog(plan.entities);
  }
});
