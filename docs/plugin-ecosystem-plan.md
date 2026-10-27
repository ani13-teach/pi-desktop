# 插件生态重规划

基线：`package.json` 0.2.22，Pi 内核 1.1.0。本文记录插件分类、独立官方插件结构、实施阶段和验收口径。

## 1. 结论

插件分三类，由服务端按真实路径判定，不由前端根据来源字符串猜：

| 类别 | 来源 | 判定依据 | 检查更新 | 更新 | 移除 | 开关 |
| --- | --- | --- | --- | --- | --- | --- |
| 官方 | 随安装包内置 | 出现在构建期生成的官方清单 | 无 | 无 | 不支持 | 支持 |
| 本地 | 用户导入的本地路径、git 来源 | 实际路径不在 npm 目录内 | 无 | 无 | 支持，只移除配置声明 | 支持 |
| npm | 经 npm 安装 | 实际路径位于 `<agentDir>/npm` 或 `<cwd>/.pi/npm` 之下 | 支持 | 支持 | 支持，移除声明并卸载 | 支持 |

已确认：
- 废弃 `pi-shared-extensions` 汇总包，不再用「一个插件管理其他插件」的结构。
- 官方插件各自独立管理，列表由清单驱动，后续版本新增官方插件不改界面代码。
- 用户目录里的同名插件不删除，界面只显示官方项，加载时官方优先。

## 2. 官方插件清单

九个官方插件独立存放在 `builtin/<id>/`，不再依赖汇总插件。

| id | 显示名 | 当前源码 | 打包后入口 |
| --- | --- | --- | --- |
| `automode` | 自动模式 | `builtin/automode/` | `builtin/automode/dist/extension.js` |
| `codemode` | Code Mode | `builtin/codemode/` | `builtin/codemode/dist/extension.js` |
| `pi-mcp` | MCP 工具服务 | `builtin/pi-mcp/` | `builtin/pi-mcp/dist/extension.js` |
| `pi-subagents` | 子代理 | `builtin/pi-subagents/plugin/`；上游根源码保留在 `builtin/pi-subagents/` | `builtin/pi-subagents/extension.ts` |
| `model-thinking-memory` | 模型思考强度记忆 | `builtin/model-thinking-memory/` | `builtin/model-thinking-memory/dist/extension.js` |
| `pi-rpiv-todo` | 任务清单 | `builtin/pi-rpiv-todo/` | `builtin/pi-rpiv-todo/dist/extension.js` |
| `project-command-bash` | 项目命令 Bash | `builtin/project-command-bash/` | `builtin/project-command-bash/dist/extension.js` |
| `responses-instructions` | Responses 指令适配 | `builtin/responses-instructions/` | `builtin/responses-instructions/dist/extension.js` |
| `pi-tool-search` | 工具搜索 | `builtin/pi-tool-search/` | `builtin/pi-tool-search/dist/extension.js` |

入口路径相对 `dist/main/`。子代理入口加载同包 `dist/runtime.<hash>.mjs`，保留模块隔离协议。

用户目录里未纳入官方的扩展，按本地插件处理：`pi-grill-me`、`cache-optimizer-ui`、`tavily`、`usage-monitor`。

`codemode-preference` 的编排规则已并入官方 Code Mode 的工具提示词。其名称加入官方清单别名，旧 `.ts` / `.js` 副本保留文件、不再显示或加载；即使官方 Code Mode 关闭，也不回退加载旧副本。这里只识别明确声明的旧身份，不按任意工具重名自动删除或禁用用户插件。

`pi-subagents` 的目录形态例外：`builtin/pi-subagents/` 已存放上游源码与来源清单，插件包放在该目录的 `plugin/` 子目录，清单生成同时扫描 `builtin/*/package.json` 与 `builtin/*/plugin/package.json`。

## 3. 官方插件目录与清单

每个官方插件是一个普通 Pi 包，自带 `package.json` 与 `pi.extensions` 声明：

```text
builtin/<id>/
  package.json
  extension.ts          # 或 src/index.ts 作为入口，由 package.json 声明
  src/
  LICENSE / SOURCE.md   # 沿用现有许可与来源说明
```

构建期扫描生成 `dist/main/builtin/builtin-plugins.json`：

```json
{
  "schema": 1,
  "plugins": [
    {
      "id": "automode",
      "name": "自动模式",
      "version": "1.14.0",
      "packageName": "@pi-desktop/automode",
      "aliases": ["pi-automode", "auto-mode"],
      "entry": "builtin/automode/dist/extension.js",
      "extensions": ["builtin/automode/dist/extension.js"],
      "resources": { "extensions": 1, "skills": 0, "prompts": 0, "themes": 0 },
      "defaultEnabled": true
    }
  ]
}
```

约束：
- 清单是官方插件列表的唯一事实源；界面与接口都读它，不写死数量。
- 打包配置把 `dist/main/builtin/**/*` 加入 `asarUnpack`，保证插件入口和运行资源位于真实目录。
- 运行期路径相对 `backend.mjs` 解析，开发态与打包态共用同一份清单。

## 4. 加载链路

加载职责：
- `lib/official-plugins.ts` 校验清单、读取官方开关、判定同名身份和迁移旧声明。
- `lib/extension-loader-options.ts` 解析 packages、应用项目信任和资源过滤、按真实路径去重、挑选唯一子代理执行插件，把结果写入 `additionalExtensionPaths`。
- `lib/rpc-manager.ts` 在会话创建处调用上述函数，再由 `createAgentSessionFromServices` 绑定会话。官方插件不写入 `packages`。
- 子代理完整路径选择器按规范化绝对路径精确匹配；不会因九个入口都叫 `extension.js` 而扩大白名单。
- `extensions:false` 禁用普通插件；隐藏的工具范围守卫 `<inline:pi-agent-tool-scope>` 独立保留。

加载顺序：

```text
读取官方清单 + settings 中的官方开关
  → 解析用户 packages（npm / 本地）
  → 按真实路径与服务端 kind 分类
  → 同名去重：官方优先；本地与 npm 之间沿用现有 realpath 去重
  → 过滤未信任项目、已禁用项
  → 合并为 additionalExtensionPaths
  → SDK 加载并绑定会话
```

官方入口固定排在最前；用户目录中与官方同名的插件不进入加载列表，也不在前端显示，仅在诊断中留一条说明。判定同名使用包名与目录名的规范化比较，不依赖路径字面量。

## 5. 服务端接口与数据模型

`app/api/plugins/route.ts`：
- `readPlugins` 增加官方组，返回项新增服务端判定的 `kind: "official" | "local" | "npm"`。
- `POST` 使用 `enable` / `disable` 配合 `source: "builtin:<id>"` 切换官方插件，同时兼容 `official-enable` / `official-disable`。
- 自动发现的本地扩展用 `remove-extension`（`source` 为绝对路径）移除；写入 `removedLocalExtensions`，阻止下一次扫描和加载再次出现，磁盘文件不变。
- `restore-extension` 删除相应排除记录；`dismiss-migration` 确认迁移通知。
- `remove` 对官方返回 400；`update` 对非 npm 返回 400。
- npm 判定使用 `npmRoots`（`<agentDir>/npm`、`<cwd>/.pi/npm`）与解析后的真实路径做包含判断。

`lib/plugin-updates.ts` 的 `isPluginSourceCheckable` 只在 kind 为 npm 时参与界面与接口判断。

`app/api/plugins/builtins/route.ts` 保留为无状态的 410 兼容入口，提示使用 `/api/plugins`，不提供独立官方设置通道。旧 `/api/plugins/local`、`/api/plugins/options` 已撤销。

## 6. 开关与迁移

官方开关存 `settings.json` 的独立字段，按插件 id 记录，缺省启用；与 `packages` 完全隔离，避免与 npm/本地插件的启用语义混淆。

启动迁移：
1. 仅移除 `packages` 中确属程序旧目录或旧安装记录拥有的汇总包、子代理声明；不按名字删除用户自己选择的有效包；
2. 迁移提示在插件页显示一次；
3. 用户目录同名的本地插件保持不动。

## 7. 界面结构

左栏固定三组，顺序不变，各带数量：官方插件、本地插件、npm 插件。取消现有按 `npm/git/path` 与全局/项目交叉分组的结构（`components/PluginsConfig.tsx` 的 `pluginSourceKind` 分组）。

详情页五个区块：基本信息、安装路径、资源概览、运行状态、当前会话状态。按钮矩阵：

| 操作 | 官方 | 本地 | npm |
| --- | --- | --- | --- |
| 开关 | 显示 | 显示 | 显示 |
| 检查更新 | 隐藏 | 隐藏 | 显示 |
| 更新 | 隐藏 | 隐藏 | 显示 |
| 移除 | 隐藏 | 显示 | 显示 |

移除确认文案区分：本地提示仅从配置移除、磁盘文件保留；npm 提示将卸载该包并移除配置。

## 8. 删除清单

- `local-plugins/pi-shared-extensions/`（源迁入 `builtin/<id>/` 后）
- `scripts/build-shared-extensions.mjs`
- `lib/automode-builtin.ts`、`lib/session-extensions-builtin.ts`
- `lib/i18n/messages/*.ts` 中的 `plugins.entry.*` 键
- `/api/plugins/builtins` 仅保留 410 兼容提示，不再引用失效接口。

## 9. 测试矩阵

| 层 | 用例 | 验收点 |
| --- | --- | --- |
| 单元 | 分类函数 | npm 目录内/外、git 来源、官方 id 判定正确 |
| 路由 | 移除 npm 插件 | 包目录消失且 packages 声明消失 |
| 路由 | 移除本地插件 | 声明消失、磁盘目录仍存在 |
| 路由 | 移除官方插件 | 返回 400 |
| 路由 | 更新本地/官方 | 返回 400 |
| 加载 | 同名冲突 | 官方胜出，用户副本未被导入执行 |
| 加载 | 官方关闭 | 关闭项不进入加载结果 |
| 迁移 | 旧配置 | 失效声明被清理，提示只出现一次 |
| 清单 | 虚构官方项 | 出现在接口与界面，无需改前端 |
| 组件 | 三类详情页 | 按钮可见性符合矩阵 |
| IPC | 安装→启用→移除 | 真实后台进程与临时 agentDir 全链路 |

全部使用临时 `PI_CODING_AGENT_DIR`，不触碰真实配置与凭据，不请求模型。

## 10. 实施阶段

- [x] 阶段 1：迁移源码到 `builtin/<id>/`，补 `package.json`，删除汇总包与相关脚本
- [x] 阶段 2：构建期清单生成，打包配置纳入产物
- [x] 阶段 3：服务端 kind 判定、官方组返回、官方开关接口、remove/update 约束
- [x] 阶段 4：加载链路注入官方入口与同名去重
- [x] 阶段 5：旧配置迁移与一次性提示
- [x] 阶段 6：界面三组结构与按钮矩阵
- [x] 阶段 7：按测试矩阵补齐用例并运行
- [x] 阶段 8：类型检查、构建、定向回归

### 验收入口与结果

| 命令 | 已验证结果 |
| --- | --- |
| `npm run build` | 退出 0；后台、界面及九个独立官方插件构建完成 |
| `npm run typecheck` | 退出 0 |
| `node --test scripts/build-builtin-plugins.test.mjs scripts/build-local-plugins.test.mjs` | 10 项通过 |
| `node --test lib/official-plugins.test.mjs lib/plugin-updates.test.mjs app/api/plugins/route.test.mjs app/api/plugins/ecosystem.test.mjs` | 60 项通过 |
| `node --test tests/automode-loader.test.mjs lib/filtered-resource-loader.test.mjs lib/subagent-extension.test.mjs lib/subagent-plugin-discovery.test.mjs app/api/plugins/builtins/route.test.mjs` | 37 项通过 |
| `node --test components/PluginsConfig.test.mjs components/CatalogConfig.test.mjs` | 8 项通过；其中真实 Electron 界面 39 项检查通过 |
| `node tests/plugin-ecosystem-ipc.mjs` | 真实后台 IPC 56 项检查通过；包含旧 Code Mode 全局／项目副本排除；无网络请求；两个后台进程正常退出 |
| `git diff --check` | 退出 0 |

界面检查覆盖 320、420、1000 像素宽度、明暗主题、开关、取消与确认移除、单文件本地扩展移除、清单新增官方项、官方／本地详情及底栏无更新入口。截图及报告写入 `.artifacts/catalog-settings/`。

npm 移除验证使用本地离线包夹具，检查包目录、npm 依赖声明和插件声明同时移除；路径声明形式与全局／项目作用域均有回归覆盖。本地插件移除检查文件内容保留，自动发现扩展通过排除记录阻止再次加载。

### Code Mode 偏好兼容回归

`builtin/codemode/extension.ts` 使用官方 `createCodemodeExtension({ mode: "on" })` 创建唯一工具。中文编排规则放入 `promptGuidelines`，进入工具提示词与系统规则；初始描述和动态 `prepareLoadout` 描述保持 SDK 英文用法说明。工具参数、执行实现、权限检查和可调用范围保持不变。

本次修改步骤：

1. 将中文编排规则整体替换为用户提供的「提示词规则」，保留标题、分组、条目和原文。同一批次有 ≥2 个工具调用时必须通过 codemode；连续多步且中途无需模型判断、需要筛选统计去重汇总时优先使用；单次调用可直接执行。独立调用使用 `Promise.allSettled` 并保留失败信息，依赖或冲突操作顺序执行，只返回下一步判断所需内容。
2. 更新插件测试，检查提示词与描述分离、规则不重复以及 SDK 契约不变；增加真实 SDK 请求验证，检查系统规则、工具声明和启停行为。
3. 运行相关回归测试并核对差异，不安装依赖、不打包安装、不提交推送。

独立验收 `node --test builtin/codemode/extension.test.mjs lib/official-plugins.test.mjs app/api/plugins/ecosystem.test.mjs scripts/build-builtin-plugins.test.mjs`：35 项通过。覆盖单次注册、动态描述不重复、保留内核工具行为、加载前屏蔽旧副本、关闭不回退、接口隐藏、文件内容不变。真实后台 IPC 增加全局 `.ts` 和项目 `.js` 冲突夹具，56 项通过。

## 11. 风险与限制

- `pi-subagents` 的插件包依赖构建期生成 `dist/runtime.<hash>.mjs`；修改 `lib/subagent-core/` 后先执行 `node scripts/sync-subagent-core.mjs`，使 `builtin/pi-subagents/plugin/src/core/` 与宿主保持一致。正常构建会检查该快照。
- `builtin/mcp` 的 `core.mjs` 是 vendored 上游实现，迁移时保留许可与 `SOURCE.md`，不修改内容。
- 移除官方插件不支持，只在接口层拒绝；不提供「删除内置」的隐藏入口。
- 打包与安装不包含在本次范围内，只做源码、构建与测试。
