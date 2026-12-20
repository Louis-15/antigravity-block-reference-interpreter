# Antigravity Block Reference Interpreter 移植与开发计划

> 状态说明：本计划文档已与用户对齐全部核心架构、接口契约与避坑约束，**已定稿（施工级蓝图）**。新对话可直接按本计划从 M0 依次推进。

---

## 1. 项目目标与架构定位

在独立新仓库 `d:/Projects/Block-Reference-Interpreter/Antigravity-block-reference-Interpreter`（GitHub 远端：`https://github.com/Louis-15/antigravity-block-reference-interpreter`）中，完整还原原 VS Code 扩展（`d:/Projects/Block-Reference-Interpreter/VS-Code-block-reference-Interpreter`，GitHub 远端保持 `https://github.com/Louis-15/block-reference-interpreter` 不改名）的全部功能（**AI 工具 + 常驻协作规则 + 编辑器全套 UI + 修复反链失效**），并面向 GitHub 分发。

> `plugin.json`、`package.json` 与 `README.md` 中的 `repository` / `homepage` / `bugs` 均指向 `https://github.com/Louis-15/antigravity-block-reference-interpreter`。

### 为什么采用「同仓共享 Core + 双形态产出」架构

Antigravity IDE 同时具备两套扩展机制，职责天然互补：

| 形态 | 标识 | 承载能力 | 为什么必须有它 |
|---|---|---|---|
| **Antigravity 插件**（仓库根目录即插件） | `plugin.json` `name`: `block-reference-interpreter`<br>MCP server: `tine-block-ref` | 8 个 MCP 工具 + 常驻系统规则 `rules/AGENTS.md` | Antigravity Agent 只消费 MCP 工具与 Antigravity Rules，不消费 VS Code 的 `vscode.lm.registerTool` 和 `.github/instructions/` |
| **Antigravity IDE 编辑器扩展（`.vsix`）** | `package.json` `publisher`: `louis-15`<br>`name`: `antigravity-block-reference-interpreter` | 行内渲染、悬停预览、回车/Shift+Enter、右键复制引用、命令面板、展开全文 Webview、**修复后的反链徽章与反链 Webview 面板** | Antigravity 插件协议不包含编辑器装饰/快捷键 API；IDE 编辑器内增强仍由 `.vsix` 提供 |

> ⚠️ **旧版扩展冲突防范**：新版 IDE 扩展 ID 为 `louis-15.antigravity-block-reference-interpreter`，与原 VS Code 扩展 `louis-15.block-reference-interpreter` 不同。必须在 `README.md` 与 `scripts/install.ps1` 中明确提醒：**安装新版 `.vsix` 前必须先卸载原版 `louis-15.block-reference-interpreter`**，避免双扩展同时激活导致行内渲染、反链徽章和回车快捷键重复冲突。

两者共享仓库内同一份 `src/core/` 与 `l10n/`，一次维护、两处生效；同时提供一键安装脚本，本地一条命令即可同时装好两半。

---

## 2. 目标仓库目录结构

严格遵循「单文件 400 行警戒、600 行红线」与「`src/core/` 零宿主依赖」原则：

```text
Antigravity-block-reference-Interpreter/
├── plugin.json                      # Antigravity 插件清单（仅使用官方白名单字段）
├── mcp_config.json                  # Antigravity 插件 MCP 配置（使用 ${PLUGIN_ROOT} 启动 dist/mcp-server.cjs）
├── rules/
│   └── AGENTS.md                    # 常驻系统提示词（纯 Markdown，严禁带 YAML frontmatter）
├── assets/
│   └── logo.png                     # 插件图标（复用原 media/icon.png）
├── dist/
│   ├── mcp-server.cjs               # 预构建的单文件 MCP Server（提交入库，支持 GitHub URL 零依赖一键安装）
│   └── extension.js                 # IDE 编辑器扩展构建产物（打包进 .vsix，不入 git）
├── l10n/
│   └── bundle.l10n.zh-cn.json       # 中英文翻译包（MCP Server 静态内联打包；IDE 扩展运行时读取）
├── src/
│   ├── core/                        # 纯业务逻辑（完整移植自原项目 + 提升 blockRefMessages.ts，零 vscode / mcp 依赖）
│   ├── mcp/                         # 新增：Antigravity MCP Server 适配层
│   │   ├── server.ts                # MCP Server 启动入口（Stdio 传输 + 工具注册 + roots 探测）
│   │   ├── config.ts                # MCP 运行时配置（环境变量 / ${PLUGIN_DATA}/config.json / 默认值）
│   │   ├── l10n.ts                  # 纯 Node 翻译器初始化（静态 import bundle.l10n.zh-cn.json）
│   │   ├── graphManager.ts          # 工作区全图谱预索引管理器与多图谱联合路由
│   │   ├── fsIndexService.ts        # 纯 Node 并发建索引 + fs.watch 增量监听 + 轻量 stat 校验 mtime
│   │   └── tools/                   # 8 个 MCP 工具适配器（每文件职责单一，控制在 200 行内）
│   │       ├── common.ts            # UUID/路径规范化、截断、错误格式化、taken UUID 收集
│   │       ├── blockRef.ts          # 按 UUID 或行范围读块
│   │       ├── blockNote.ts         # 读整篇笔记（summary / expand / list / both）
│   │       ├── blockBacklinks.ts    # 查反向链接
│   │       ├── blockNewId.ts        # 生成新块 ID
│   │       ├── blockFind.ts         # 搜索块 / 标题清单 / 笔记目录（outline）
│   │       ├── blockMakeRef.ts      # 为单个无 ID 块生成补丁
│   │       ├── blockLink.ts         # 一次链接多个块
│   │       └── blockCheck.ts        # 审计块 ID 与引用
│   ├── ide/                         # M4 迁入原 src/vscode/ 编辑器 UI 模块（移除 tools/）；保留原 BacklinkInlayProvider，通过 configurationDefaults 修复反链默认隐藏
│   │   ├── ...                      # 行内渲染、悬停、回车拆块、反链/展开 Webview、命令等
│   │   └── extension.ts             # IDE 扩展入口（不再注册 vscode.lm 工具，专注编辑器体验）
│   └── test/                        # 原 551 条 core 单测 + 新增 src/test/mcp/ 单元测试与端到端测试
├── scripts/
│   └── install.ps1                  # 一键本地安装脚本（同时校验安装 Antigravity 插件与 IDE 扩展）
├── docs/
│   └── PLAN.md                      # 本计划文档
├── package.json                     # 依赖（@modelcontextprotocol/sdk、zod、esbuild、vitest 等）与 IDE 扩展清单
├── package.nls.json / package.nls.zh-cn.json
├── esbuild.mjs                      # 分阶段双入口打包：dist/mcp-server.cjs（M0起）+ dist/extension.js（M4追加）
├── tsconfig.json / vitest.config.ts / vitest.setup.ts
├── README.md / AGENTS.md / .gitignore / .vscodeignore / LICENSE
```

### `.gitignore` 与 `.vscodeignore` 精确分工

- **`.gitignore`**：**必须放行 `dist/mcp-server.cjs` 入库**，不可直接照抄原仓库忽略整个 `dist/` 的规则：
  ```gitignore
  node_modules/
  dist/*
  !dist/mcp-server.cjs
  out/
  *.vsix
  *.log
  .DS_Store
  Thumbs.db
  *.code-workspace
  ```
- **`.vscodeignore`**：打包 `.vsix` 时排除 Antigravity 插件专有文件和开发文件（`plugin.json`、`mcp_config.json`、`rules/**`、`dist/mcp-server.cjs`、`scripts/**`、`src/**`、`docs/**`、`**/*.map`、`**/*.test.ts`、`AGENTS.md` 等），避免 `.vsix` 膨胀。

---

## 3. 核心技术方案

### 3.1 MCP Server、i18n 与 8 个工具设计

- **协议与 SDK**：使用官方 `@modelcontextprotocol/sdk`（Stdio 传输），`esbuild` 打成单文件 `dist/mcp-server.cjs`（将 `@modelcontextprotocol/sdk`、`zod` 和中文语言包全部内联打包，不设 `vscode` external，用户只需本机有 Node.js 即可运行）。
- **Stdio 通道铁律**：Stdio 模式下 **`stdout` 仅用于 JSON-RPC 协议帧**，MCP 运行时严禁任何 `console.log(...)`，全部日志必须输出到 `stderr`（`console.error` / `process.stderr.write`）。
- **i18n 静态内联与 Windows 兼容语言检测（`src/mcp/l10n.ts`）**：
  - 直接静态 `import zhCnBundle from '../../l10n/bundle.l10n.zh-cn.json'`，打包进 `dist/mcp-server.cjs`，彻底消除运行时相对路径找文件失败的风险；
  - 语言检测优先级：`TINE_BLOCK_REF_LANG` 环境变量（`zh-cn` / `en` / `auto`）→ `Intl.DateTimeFormat().resolvedOptions().locale`（**Windows 下 `process.env.LANG` 常为空，不可只读 `LANG`**）→ `process.env.LC_ALL` / `process.env.LANG`；识别为简体中文（排除 `zh-tw`/`zh-hk`/`zh-hant`）时启用中文 bundle，否则回退英文原文。
- **共享拒绝原因文案**：M0 迁移时将原 `src/vscode/blockRefMessages.ts`（纯函数、零 `vscode` 依赖）提升到 `src/core/blockRefMessages.ts`，供 MCP 工具与 IDE 命令共用。
- **8 个工具名与参数对齐原版**：

| MCP 工具名 | 对应原工具 | 核心能力 | 写入约束 |
|---|---|---|---|
| `blockRef` | `#blockRef` | 按 `blockIds` 读块，或按 `filePath` + `startLine`/`endLine` 精读一节 | 纯只读 |
| `blockNote` | `#blockNote` | 读整篇笔记：`summary` / `expand` / `list` / `both` | 纯只读 |
| `blockBacklinks` | `#blockBacklinks` | 查某 UUID 的反向链接（按页面分组、带面包屑路径） | 纯只读 |
| `blockNewId` | `#blockNewId` | 生成 1~20 个唯一 UUID v4 + `id::` 行 + 引用模板 | 纯只读 |
| `blockFind` | `#blockFind` | 关键词搜块 / `headingsOnly` 列标题 / `outline: true` 查笔记目录 | 纯只读 |
| `blockMakeRef` | `#blockMakeRef` | 为无 `id::` 的单个块返回 `oldText`/`newText` 补丁 + unified diff | **只返回补丁，不改盘** |
| `blockLink` | `#blockLink` | 一次规划多目标补 `id::` + 落点引用补丁（自动保前导空格） | **只返回补丁，不改盘** |
| `blockCheck` | `#blockCheck` | 审计悬空引用、重复 UUID、`id::` 位置、畸形引用、引用前缺空格 | 纯只读 |

> **可选增强参数**：所有工具在原参数基础上兼容可选的 `graphRoot?: string`（不传时由 `GraphManager` 自动路由，需要时可用于多图谱工作区限定单库）。

### 3.2 工作区全图谱预索引模式（`GraphManager`）

针对「单图谱零额外开销、双/多图谱（如同时打开网文创作理论库 + 当前小说库）零漏查」的核心需求，采用**工作区全图谱预索引 + 多图谱联合路由**：

1. **启动即全量索引当前工作区打开的所有图谱**：
   - **MCP `roots/list` 握手时序与安全降级**：严禁在 `server.connect(transport)` 之前调用 `listRoots()`。在 `server.oninitialized` 回调（或首次工具调用 `ensureReady()`）时，先检查 `server.getClientCapabilities()?.roots`：仅当客户端声明支持时调用 `server.listRoots()` 并注册 `RootsListChangedNotificationSchema` 监听动态变更；若客户端未声明支持，平滑降级至 `TINE_GRAPH_ROOTS` 环境变量 / `process.cwd()` / 工具入参绝对路径自动纳管，绝不抛出未捕获异常。
   - 拿到工作区文件夹列表后，筛选出其中所有的 Tine / Logseq 图谱，**一次性全部建立索引并全部挂上 `fs.watch` 实时监听**（单库 ~0.3–0.6s，双库约 ~1s，内存仅几 MB）。
2. **`GraphManager` 核心接口契约**：
   - `ensureReady(): Promise<void>`：确保初始图谱发现与索引构建完成。
   - `syncFromRoots(roots: string[]): Promise<void>`：按最新工作区根目录列表增删图谱索引（移除已关闭的，新增刚打开的）。
   - `refreshStaleAll(): Promise<void>`：对所有已索引图谱执行轻量 `mtime` 校验并增量刷新变动文件。
   - `resolveFileTarget(filePath: string, graphRoot?: string): Promise<{ graph: FsIndexService; absolutePath: string; displayPath: string } | { error: string }>`：统一处理绝对路径精准匹配、未登记绝对路径自动纳管、单库相对路径匹配、多库相对路径唯一命中、以及多库同名相对路径冲突报错（列出全部完整候选路径）。
   - `getGraphs(graphRoot?: string): FsIndexService[]`：传了 `graphRoot` 返回对应单库，未传返回全部已索引图谱。
   - `formatDisplayPath(absolutePath: string, graphRoot: string): string`：单图谱输出 `pages/foo.md`；多图谱输出 `[图谱文件夹名] pages/foo.md`。
3. **多图谱下的语义红线（防止跨库死链）**：
   - **跨库联合检索工具**（`blockFind(query)`、`blockRef(blockIds)`、`blockBacklinks`、`blockNewId`）：默认**联合检索工作区所有已索引图谱**（满足理论库 + 小说库交叉查阅需求），多图谱结果带 `[图谱名]` 前缀；传 `graphRoot` 或 `filePath` 可限定单库。
   - **单文件展开与审计工具**（`blockNote`、`blockRef(行范围)`、`blockCheck`）：Tine / Logseq 的 `((uuid))` 仅在**同一图谱内**生效，因此展开或审计某篇笔记内的引用时**只以该笔记所属图谱的索引为准**；若某 UUID 在本图谱缺失但存在于工作区另一图谱，可额外标注提示「该 UUID 位于另一图谱，Tine 不会跨库渲染」，绝不静默拿别库的块冒充有效引用。
   - **写入规划工具（`blockLink`）**：检测到 `destination` 与任一 `target` 属于不同图谱时，**明确拒绝并解释原因**（防止 AI 误把理论库的 UUID 写进小说库，导致 Tine 中出现死链）。
4. **极端边界兜底**：
   - 工具收到绝对路径指向尚未登记的图谱时，自动将其纳入当前图谱集并建索引；
   - 支持环境变量 `TINE_GRAPH_ROOTS`（支持 `;` 或 `,` 分隔多个路径）与 `process.cwd()` 显式兜底。

### 3.3 文件实时同步与零脏读策略（`FsIndexService`）

- **进程边界说明**：MCP Server 运行在独立 Node.js 进程，看不到编辑器内存中尚未按 `Ctrl+S` 保存的文本；但 Antigravity AI 的 `edit_file` / `write_file` 以及 Tine 自身均为**直接写盘**。
- **冷启动并发建索引**：复用 `core/graphFiles.ts` 的静态目录枚举 + 并发读取 + 严格按 `relativePath` 字典序提交（防止重复 ID 候选顺序抖动）+ 重建期间 `PendingChangeQueue` 排队重放。
- **实时同步双保险**：
  1. **单文件工具直读磁盘**：`blockNote`、`blockRef`（行范围）、`blockFind(outline)`、`blockMakeRef`、`blockLink`、`blockCheck` 每次调用直接读取磁盘最新内容，若 `mtime`/size 相对索引已变化则同步刷新该文件索引。
  2. **跨文件工具 `fs.watch` + 轻量 `stat` 校验 `mtime`**：后台通过 `fs.watch` 监听 `pages/` 与 `journals/` 的 `.md` 变更（250ms 防抖增量更新）；同时在每次跨文件工具调用前做一次轻量级全目录 `stat` 校验 `mtime`（1166 文件在 Windows SSD 上约 20–50ms，仅重读变动文件），彻底杜绝 watcher 漏事件与脏读。
- **未保存编辑边界**：在文档与规则中明确注明 MCP 仅读取已落盘内容，用户在编辑器手动修改后需保存（或开启 Auto Save）方对 AI 生效。

### 3.4 Antigravity 插件配置与常驻系统提示词

- **`plugin.json`**：严格只使用官方白名单顶层字段（`name`、`displayName`、`version`、`description`、`logo`、`author`、`homepage`、`repository`、`suggestedPrompts` [最多 3 条]），**禁止添加未知顶层字段**。
- **`mcp_config.json`**：
  - 使用 `node` + `${PLUGIN_ROOT}/dist/mcp-server.cjs`，传入 `--data-dir=${PLUGIN_DATA}`；
  - Server 名设为 `tine-block-ref`；
  - 将全部 8 个工具的 `tools.<toolName>.eager` 设为 `true`（打开对话即可直接调用，无需多一轮查 schema 往返，贯彻原项目「往返次数第一」的设计原则）。
- **`rules/AGENTS.md`（常驻系统提示词）**：
  - **严禁包含 YAML frontmatter**（与原 `.github/instructions/*.instructions.md` 不同，Antigravity 插件的 `rules/AGENTS.md` 是纯 Markdown，启用即生效）；
  - 完整保留原 `block-reference.instructions.md` 的全部 6 大章节（强制展开规则、读长笔记先 `blockFind(outline)` 再 `blockRef` 行范围、`blockNote` 模式选择、反链路径语义、写笔记生成引用流程与 `((` 前空格规则、块内软换行 vs 子块、最短路径禁终端扫文件与整篇只跑一次 `blockCheck`）；
  - 所有工具引用统一改写为 MCP 工具名（`blockRef`、`blockNote`、`blockBacklinks`、`blockNewId`、`blockFind`、`blockLink`、`blockMakeRef`、`blockCheck`），去掉 Copilot 的 `#` 前缀写法，并明确用 Antigravity 自带编辑工具应用补丁；
  - 顶部加明确**触发前提**：仅当处理的目录或文件属于 Tine / Logseq 笔记库（包含 `pages/`、`journals/`、`logseq/` 或正文出现 `((uuid))`）时生效，避免影响普通代码项目，同时保证笔记长对话中永不被遗忘。

### 3.5 Antigravity IDE 反链失效根因与修复方案

- **实锤根因**（已通过本机 Antigravity IDE 1.107.0 日志与主程序核实）：
  - 原插件索引、反链注册、悬停与 Webview 展开在 Antigravity IDE 中均正常、0 报错；
  - 真正原因是 Antigravity IDE 将 `editor.inlayHints.enabled` 的内置核心默认值改成了 `"offUnlessPressed"`（平时隐藏全部 InlayHint，仅按住 `Ctrl+Alt` 时临时显示），导致基于 `InlayHintsProvider` 实现的 `🔗 N` 行尾反链徽章被默认隐藏。
- **定稿修复方案（方案 2：声明式 `configurationDefaults`，不篡改用户配置）**：
  1. 在 IDE 扩展 `package.json` 的 `contributes.configurationDefaults` 中声明：
     ```json
     "[markdown]": {
       "editor.inlayHints.enabled": "on"
     }
     ```
     利用宿主原生配置优先级（用户显式设置 > 扩展语言级 `configurationDefaults` > 宿主核心默认值），实现**装上扩展即默认常显 `🔗 N`、卸载即恢复原样、绝不修改/篡改用户 `settings.json`**，且不影响代码文件的 InlayHints 行为。
  2. 继续沿用原版成熟的 `BacklinkInlayProvider`、`BacklinkLensProvider`、`buildAnchorTooltip` 与 `ReusableWebviewPanel`，保持最小改动量。
  3. 若运行期检测到当前对 Markdown 生效的 `editor.inlayHints.enabled` 仍非 `"on"`（例如用户自行显式关闭），仅在输出通道打印一条清晰日志说明原因，绝不私自写用户配置。
  4. 移除原 `src/vscode/tools/` 与 `package.json` 中的 `languageModelTools` 声明，使 IDE 扩展专注编辑器 UI，所有 AI 工具统一由 Antigravity MCP 插件提供。

---

## 4. 分阶段实施路线图与验收闸口

每个阶段完成后必须运行 `npm run typecheck` 与 `npm test`（全绿才算完成），并在可独立体验的节点主动暂停，通过 `ask_question` 邀用户人工实测后再继续下一阶段：

| 阶段 | 核心交付物（精确文件清单） | 验收命令与闸口 |
|---|---|---|
| **M0 · 仓库初始化与 Core 迁移** | 初始化 `package.json`（安装 `@modelcontextprotocol/sdk`、匹配的 `zod`、`esbuild`、`typescript`、`vitest`、`@types/node`）、`tsconfig.json`、`vitest.config.ts`、`vitest.setup.ts`、`esbuild.mjs`（先配置 MCP 入口）、`.gitignore`（放行 `!dist/mcp-server.cjs`）；迁入 `src/core/`（并提升 `blockRefMessages.ts` 进 `core/`）、`l10n/`、`assets/logo.png`、`LICENSE` 及原 `src/test/` 全部 551 条单测 | `npm run typecheck` + `npm test`（551 项全绿，含真实笔记库只读冒烟测试） |
| **M1 · MCP 基础设施层** | 实现 `src/mcp/config.ts`、`src/mcp/l10n.ts`（静态内联中文 bundle + `Intl` locale 检测）、`src/mcp/fsIndexService.ts`（并发索引 + 字典序提交 + `PendingChangeQueue` + `fs.watch` + 轻量 `stat` 校验 `mtime`）、`src/mcp/graphManager.ts`（工作区全图谱预索引 + 多图谱路由 + 冲突拦截） | `npm run typecheck` + `npm test`（新增 `src/test/mcp/` 多图谱预索引、同名相对路径冲突、mtime 刷新单测全绿） |
| **M2 · 8 个 MCP 工具与 Server 实现** | 实现 `src/mcp/tools/common.ts`、8 个工具文件（`blockRef`/`blockNote`/`blockBacklinks`/`blockNewId`/`blockFind`/`blockMakeRef`/`blockLink`/`blockCheck`）与 `src/mcp/server.ts`（Stdio + `oninitialized` 安全 `roots/list`）；补齐详细中文注释 | `npm run typecheck` + `npm run build` + `npm test`（新增 8 工具单测 + 跨图谱拒绝 `blockLink` 单测 + MCP Stdio 端到端测试 + 真实笔记库只读冒烟） |
| **M3 · Antigravity 插件打包与规则** | 编写 `plugin.json`、`mcp_config.json`、`rules/AGENTS.md`（无 frontmatter）；构建 `dist/mcp-server.cjs`；执行 `agy plugin validate --strict .` 校验并通过 `agy plugin install` 本地安装 | `agy plugin validate --strict .` 通过 + 本地 MCP 握手验证 → **【人工测试闸口 1：请用户在 Antigravity 中实测 AI 调用 8 个工具与常驻规则】** |
| **M4 · IDE 编辑器扩展与反链修复** | 迁入 `src/ide/` 全部编辑器 UI 模块（移除 `vscode.lm` 工具；不向 609 行的 `indexService.ts` 追加新代码）；在 `package.json` 补全 IDE 扩展清单（新 ID `antigravity-block-reference-interpreter` + `[markdown]` `configurationDefaults`）、在 `src/ide/extension.ts` 的 `registerBacklinkMarkers` 加 5~8 行诊断日志；`esbuild.mjs` 追加 `dist/extension.js`（`external: ['vscode']`）并打包 `.vsix` | `npm run typecheck` + `npm run build` + `npm test` 全绿 + 本地打包 `.vsix` → **【人工测试闸口 2：请用户先卸载旧版 `louis-15.block-reference-interpreter`，安装新版 `.vsix`，验证零手动改配置即常显 `🔗 N` 反链徽章，并实测悬停跳转、反链面板、行内渲染与回车拆块】** |
| **M5 · 仓库收尾与分发准备** | 编写中英双语 `README.md`、本仓 `AGENTS.md`、一键安装脚本 `scripts/install.ps1`、`.vscodeignore`；核对所有文件 UTF-8 编码、详细中文注释与 400/600 行红线 | 全量构建 + 全量测试 + `agy plugin validate --strict .` 全绿；汇报改动摘要、建议版本号与 changelog 草稿（**绝不自行 push / 打 tag / 发版**） |

---

## 5. 硬性约束与待实测确认项

- **数据安全红线**：所有读路径与 MCP 工具严禁写盘（`blockLink`/`blockMakeRef` 只返回补丁）；用户真实笔记库 `d:\扁舟听雨工作室\网文创作理论` 仅作只读验证，绝不修改。
- **编码与维护性**：全部通过专用工具以 UTF-8 读写（禁止 PowerShell `>` / `Out-File` 写源码）；新增和修改的复杂逻辑均补充详细中文注释；单文件严守 400 行警戒线 / 600 行红线。
- **发版守则**：各阶段开发与验证完成后仅做本地汇报，未经用户当轮明确下达发布指令，绝不执行 `git push`、`git tag` 或发版。
- **待实测确认的平台细节**：
  1. 验证 Antigravity MCP 客户端是否通过 `roots/list` 下发多根工作区的全部文件夹及 `notifications/roots/list_changed` 变更通知；若存在边界则自动走绝对路径补登记与 `TINE_GRAPH_ROOTS` 兜底路径；
  2. `mcp_config.json` 中 `tools.<name>.eager: true` 在插件嵌套场景下是否被 `agy plugin validate --strict` 与 Antigravity 宿主完全接受（M3 阶段实测验证，若有差异即时调整）；
  3. 验证 Antigravity IDE 是否按标准优先级应用扩展 `package.json` 中 `contributes.configurationDefaults["[markdown]"]["editor.inlayHints.enabled"] = "on"`（压过其内置 `"offUnlessPressed"` 默认值），以及反链悬停 `command:` 链接与 Webview 面板的实际表现（M4 人工测试闸口 2 实地验收）。

---

## 6. 新对话执行避坑清单（给执行 Agent 的硬约束）

1. **严禁 `console.log`**：MCP Stdio 模式下 `stdout` 只允许输出 JSON-RPC 帧，任何调试/状态日志必须走 `console.error`。
2. **`rules/AGENTS.md` 禁止 frontmatter**：不要把原 `.github/instructions/block-reference.instructions.md` 顶部的 `--- ... ---` YAML 抄进来。
3. **`dist/mcp-server.cjs` 必须能被 git 追踪**：`.gitignore` 必须写 `dist/*` + `!dist/mcp-server.cjs`，不要照抄原项目的 `dist/`。
4. **Windows 语言检测必须用 `Intl`**：不要只读 `process.env.LANG`，Windows 下它经常是空的，必须用 `Intl.DateTimeFormat().resolvedOptions().locale`。
5. **不要在 `connect()` 前调 `listRoots()`**：先检查 `server.getClientCapabilities()?.roots` 并在 `oninitialized` 后调用，不支持时静默降级。
6. **严禁跨图谱建立 `((uuid))` 引用**：`blockLink` 发现 `destination` 与 `target` 不在同一图谱时必须拒绝并说明原因；`blockNote`/`blockCheck` 只以当前笔记所属图谱索引为准。
7. **不要往 `indexService.ts` 追加代码**：原文件已 609 行，M4 的反链诊断日志放在 `src/ide/extension.ts` 的 `registerBacklinkMarkers` 中。
8. **匹配 `@modelcontextprotocol/sdk` 与 `zod` 版本**：安装依赖后立刻跑 `npm run typecheck`，确认工具注册泛型无类型冲突。
9. **分阶段构建 `esbuild.mjs`**：M0~M3 只构建 `dist/mcp-server.cjs`（不设 `vscode` external），M4 再加入 `src/ide/extension.ts` → `dist/extension.js`（`external: ['vscode']`）。
10. **临时测试目录及时清理**：新增的 MCP 单测使用 `os.tmpdir()` 下的独立临时目录并在 `afterEach` 清理，严禁污染真实笔记库或仓库目录。
