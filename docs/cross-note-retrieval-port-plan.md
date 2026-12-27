# Antigravity 版跨笔记检索、标签树与目录树移植计划（v0.6.1 → Antigravity）

> 更新于 2026-12-27（已完成三轮源码级深度审查，累计修补 14 处跨仓接口/路由/eager配置/URI解析/BOM/E2E与部署闭环隐患，并已对齐上游 `v0.6.1`） | 状态：待执行（施工级蓝图，新对话可直接按 M0 → M4 推进）
> 上游基准：`VS-Code-block-reference-Interpreter` **`v0.6.1`**（提交 `8e3fa67`、`8f07ec9`、`a68b334`、`e607f37`、`4969f62`、`d6791ea`，已发布至 VS Code 扩展市场与 GitHub Release，并在真实笔记库全链路实测通过）
> 目标仓库：`d:\Projects\Block-Reference-Interpreter\Antigravity-block-reference-Interpreter`（当前版本 `0.1.0`，**未经用户当轮明确授权，严禁改版本号、打 tag、push 或发版**）
> 真实笔记库（仅只读验证）：`d:\扁舟听雨工作室\网文创作理论`（阶段 2 已完成：有效非空打标率 **92.0%**，`outline-assistant/tag-tree.md` 105 标签 + `moc-tree.md` 54 目录页已就绪，本次移植**无需再对笔记库补标**）

---

## 一、移植目标与范围界定

将 VS Code 版 `v0.6.1` 的 **跨笔记检索、标签树、白名单目录树、三类概念桥梁与新版面向用户 README** 全套能力，完整移植到 Antigravity 仓库的「**同仓共享 Core + 双形态产出**」架构中：

1. **纯 Core 层（`src/core/`）**：整套迁入 VS Code 版验证通过的 **12 个零宿主依赖模块**（含 `4969f62` 已修复的跨平台路径兼容，原样零改动以保持两仓同源与单测兼容），并在既有 `src/core/multiGraph.ts` 补齐 `isPathWithinRoot` 与 `buildGraphDisplayNameMap`（不改动既有 `formatMultiGraphDisplayPath` 签名）。
2. **MCP Server 层（`src/mcp/` + `mcp_config.json`）**：新增 **2 个只读 MCP 工具**（`tagList`、`noteFind`），工具总数由 8 个扩充至 **10 个**；**同步在 `mcp_config.json` 中把两者登记为 `"eager": true`**（否则会被宿主隐藏为 lazy 工具）；既有 8 个工具的名称、参数与核心行为保持 100% 向后兼容（仅微调 `blockFind` 描述文案以引导与 `noteFind` 分流）。
3. **IDE 编辑器扩展层（`src/ide/`）**：Antigravity IDE 扩展不注册 `vscode.lm` 工具，仅同步在 `src/ide/config.ts` 与 `package.json` 的默认 `tineBlockRef.exclude` 中追加 `outline-assistant/**`，确保编辑器索引侧同样自动忽略配置目录。
4. **协作规则、国际化与文档**：同步 `l10n/bundle.l10n.zh-cn.json` 新增翻译键，基于用户当前工作区版本增量更新 `docs/block-reference-rules.md`（融入 VS Code 实测总结出的全部防发散刹车规则），同步更新 `README.md`、`AGENTS.md`、`plugin.json` 推荐提示词，并重新构建入库产物 `dist/mcp-server.cjs`。

---

## 二、VS Code 版 vs Antigravity MCP 版关键差异与适配决策

移植不是简单复制粘贴，两仓在宿主模型、多图谱管理、配置读取与工具协议上有以下 10 处明确差异，必须在施工前统一口径：

| 编号 | 维度 | VS Code 版（`0.6.1`） | Antigravity 版适配方案 |
|---|---|---|---|
| P1 | 工具注册与 `eager` 暴露 | `package.json` + `vscode.lm.registerTool`（`#tagList` / `#noteFind`） | ① `src/mcp/server.ts` 中 `server.registerTool` + `zod` schema；工具名沿用本仓短驼峰风格：**`tagList`** 与 **`noteFind`**；② **必须在 `mcp_config.json` 的 `tools` 中追加 `"tagList": { "eager": true }` 与 `"noteFind": { "eager": true }`**，否则宿主会将新工具降级为 lazy 隐藏，模型首轮不可见 |
| P2 | 实时性与 `overrides` | 与编辑器同进程，传 `collectOpenMarkdownOverrides()` 读取未保存文档 | MCP Server 为独立 Stdio 进程，**直接读磁盘**，不传编辑器内存 `overrides`；每次 `tagList`/`noteFind` 调用前**先执行 `await ctx.graphs.refreshStaleAll()`**，确保外部修改与新建笔记即时生效 |
| P3 | `outline-assistant/` 读取 | `src/vscode/assistantFiles.ts`（优先内存文档，回退 `fs`） | 新建 `src/mcp/assistantFiles.ts`：每次查询按需 `fs.readFileSync` 直读 `<graphRoot>/outline-assistant/{tag-tree,moc-tree}.md`（UTF-8 并剥除可选 BOM，文件 < 2 KB，缺失返回 `undefined` 静默降级）；**必须对齐解析选项**：`tag-tree.md` 传 `{ stripHashPrefix: true, filePath }`，`moc-tree.md` 传 `{ stripHashPrefix: false, filePath, inferSingleRootAsIndex: true }` |
| P4 | `multiGraph.ts` 导出差异 | `multiGraph.ts`（263 行）含 `isPathWithinRoot` 与 `buildGraphDisplayNameMap` | 本仓 `src/core/multiGraph.ts`（131 行）缺 `isPathWithinRoot`（`noteSignals.ts` 唯一缺失依赖）与 `buildGraphDisplayNameMap` → **M0 一并补齐这两个导出函数**（不改动既有 `formatMultiGraphDisplayPath` 签名以保持 100% 向后兼容），多图谱同名文件夹标题自动消歧 |
| P5 | 多图谱路由、纯图谱名与 `cwd` 陷阱 | 通过 `GraphRegistry` + `graphFileRouter.ts` 支持路径或唯一图谱名消歧 | **源码深挖防坑**：`GraphManager.ensureGraphs("VaultB")` 会先对纯图谱名调 `path.resolve("VaultB")` 再调 `detectGraphRoot` 向上爬父目录——**若 `process.cwd()` 恰好落在 `VaultA` 内部，传 `"VaultB"` 会被错误路由到 `VaultA`！** → 不改超线的 `graphManager.ts`（409 行），在 `src/mcp/tools/common.ts` 新增 `resolveScopedGraphsForMcp(manager, graphRoot)`：**先无参 `await manager.ensureGraphs()`**；再判断入参形态——纯单段名（不含 `/`、`\`、`:` 且不以 `.` 开头）**只**在已加载图谱中按 `path.basename` 大小写无关匹配（唯一命中 / 同名冲突报错 / 未找到报错列出已加载图谱）；仅路径或 `file://` URI 才走 `await manager.ensureGraphs(graphRoot)` 自动纳管；`formatDisplayPath(p, owner)` 须对 `owner` 做非空保护 |
| P6 | `tags` 容错、`hideProperties` 与 `mcpText` | `vscode.lm` 手写归一化；传 30+ 项 `DEFAULT_HIDDEN_PROPERTIES` | ① MCP `zod` schema 用 `z.union([z.array(z.string()), z.string()]).optional()` 容错；② **避坑**：`src/mcp/tools/common.ts` 里的旧 `DEFAULT_HIDE_PROPERTIES` 仅含 3 项，**严禁传给 `findNotes`**（应省略不传让 core 自动用 30+ 项 `DEFAULT_HIDDEN_PROPERTIES`）；③ 业务提示/错误统一返回 `mcpText(...)`（与既有 8 个工具保持一致，不用 `mcpError` 避免宿主中断提示阅读） |
| P7 | 输出字符预算 | `tineBlockRef.maxOutputChars` 默认 `20000` | 本仓 `common.ts` 现有 `DEFAULT_MAX_OUTPUT_CHARS = 12000`，对 105 标签 + 54 目录页的 `tagList({ includeIssues: true })` 略偏紧。在 `src/mcp/config.ts` 增加可选 `maxOutputChars`（默认 `20000`，允许 `config.json` 覆写），**仅作用于新工具 `tagList`/`noteFind`**（不动既有 8 工具的 `12000` 保证零回归）；多图谱时按 `Math.max(1000, Math.floor(maxChars / graphs.length))` 均分，由 `noteSearchRender.ts` 边界收口 + `truncateText` 兜底 |
| P8 | `file://` URI 与自动纳管 | VS Code 层由 `GraphRegistry` 统一管理工作区根 | `resolvePageSelector` 只认本地绝对路径，不剥离 `file://`；且 `normalizeRootInput` 会把普通页名拼成 `<cwd>/页名`。→ `noteFind.ts` 中**仅当** `relatedTo`/`inMoc` 满足 `startsWith('file://') || path.isAbsolute(...)` 时才转本地路径，**并用转换后的本地路径替换原参数传给路由和 `findNotes`**；仅在未显式传 `graphRoot` 时自动纳管未登记图谱（与 `GraphManager.resolveFileTarget` 一致） |
| P9 | 规则模板位置、多根陷阱与用户改动 | `templates/github/instructions/block-reference.instructions.md` | 本仓已于 `e2c6828` 将规则迁至 `docs/block-reference-rules.md`（带 `trigger: always_on` frontmatter；**注意当前工作区有用户未提交小改，必须基于现内容增量编辑，切勿整文件覆写**；同步到 Antigravity 多根工作区时必须放在**第一个工作区文件夹**的 `.agents/rules/` 下才会生效；顺手纠偏 `AGENTS.md` 中已作废的 `rules/AGENTS.md` 旧描述） |
| P10 | E2E 测试构建顺序与本地部署 | Vitest 直接跑 TS 源码 | 本仓 `src/test/mcp/stdioE2e.test.ts` **直接拉起打包产物 `dist/mcp-server.cjs` 子进程**并断言精确工具清单！因此 M3 必须先 `npm run build` 再 `npm test`；M4 真机测试前必须跑 `.\scripts\install.ps1` 将新版 `dist/mcp-server.cjs`、`mcp_config.json`、`plugin.json` 同步至 `%USERPROFILE%\.gemini\config\plugins\block-reference-interpreter` |

---

## 三、架构红线与文件体量预警

严格遵守本仓 `AGENTS.md` 与工作区 400/600 行守则：

1. **零改动超线 / 高压线文件**：
   - `src/core/backlinkHtml.ts`（454 行）、`src/mcp/fsIndexService.ts`（436 行）、`src/mcp/graphManager.ts`（409 行）、`src/ide/inlineRenderer.ts`（398 行）、`src/core/graphIndex.ts`（395 行）→ **全部 0 行改动**。
2. **迁入压线文件注意**：
   - `src/core/noteSearchRender.ts`（395 行）与 `src/core/outlineListTree.ts`（385 行）均紧贴 400 行警戒线——本次原样迁入即可；若后续需扩充渲染逻辑，先拆出 `tagListRender.ts` 与 `noteFindRender.ts` 再动。
3. **MCP Stdio 硬红线**：
   - `src/mcp/` 下严禁出现任何 `console.log`，所有诊断日志统一走 `console.error`；
   - `dist/mcp-server.cjs` 已入 git，代码改完必须跑 `npm run build` 刷新该产物；
   - 严禁触碰 `src/core/` 的零宿主依赖边界（不 import `vscode` 或 `@modelcontextprotocol/sdk`）。
4. **编码与跨平台红线**：
   - 所有文件修改一律使用专用工具（UTF-8 无 BOM），严禁 PowerShell `>` / `Out-File`；
   - 单测禁止写死 Windows 反斜杠 `d:\` 而不区分平台（直接沿用 `4969f62` 修复后的跨平台写法）。
5. **发版红线**：
   - 改代码 + 验证通过 + 真机测试前，**不改 `package.json`、`plugin.json`、`src/mcp/server.ts` 中的版本号，不打 tag、不 push、不建 Release**。

---

## 四、分阶段施工路线（M0 → M4）

### M0：前置依赖补齐与配置同步

| 操作文件 | 改动说明 | 预估体量 |
|---|---|---|
| `src/core/multiGraph.ts` | 补齐导出函数 `isPathWithinRoot(filePath, root, platform = process.platform)` 与 `buildGraphDisplayNameMap(roots, platform = process.platform)`（保持既有 `formatMultiGraphDisplayPath` 签名不变，零破坏向后兼容） | 131 → ~215 行 |
| `src/test/multiGraph.test.ts` | 补充 `isPathWithinRoot`（相似前缀防误伤、跨盘符、POSIX 边界）与 `buildGraphDisplayNameMap`（同名文件夹逐级父目录消歧）单测 | 96 → ~135 行 |
| `src/mcp/config.ts` | `DEFAULT_EXCLUDE` 增加 `'**/outline-assistant/**'`（与其余 4 条风格一致）；新增 `maxOutputChars` 配置项（默认 `20000`，范围 `[1000, 200000]`，允许 `config.json` 覆写） | 200 → ~212 行 |
| `src/test/mcp/configAndL10n.test.ts` | 补充 `maxOutputChars` 默认值（`20000`）与 `config.json` 覆写及越界回退单测 | 130 → ~145 行 |
| `src/ide/config.ts` | 默认 `exclude` 增加 `'outline-assistant/**'` | 59 → 60 行 |
| `package.json` | `tineBlockRef.exclude.default` 同步增加 `"outline-assistant/**"`（**不动 `version`**） | +1 行 |
| `l10n/bundle.l10n.zh-cn.json` | **强前置依赖（必须在 M1 跑测试前完成）**：本仓 `vitest.setup.ts` 自动加载中文 bundle；采用「保留本仓已有键的值 + 增量补齐 VS Code 版缺失键」方式同步，一次性补齐跨笔记检索键（~79 条）及前期 `outline`/`summary`/`readByLineRange` 漏翻键（~30 条），并校验 **0 重复键** | 326 → ~435 行 |

**M0 验证**：`npm run typecheck`、`npx vitest run src/test/multiGraph.test.ts src/test/mcp/configAndL10n.test.ts`、JSON 键唯一性检查通过。

---

### M1：纯 Core 12 模块 + 8 组单测整套迁入

直接从 `VS-Code-block-reference-Interpreter`（`v0.6.1` / `d6791ea`，纯 core 代码与 `4969f62` 一致）迁入以下 12 个纯 core 文件到 `src/core/`（均已核对 100% 兼容本仓既有 `blockLine.ts`、`blockParser.ts`、`blockPath.ts`、`fence.ts`、`graphIndex.ts`、`hiddenProperties.ts`、`i18n.ts`、`pageTitle.ts`、`refText.ts`、`types.ts`）：

| 分层 | 文件（`src/core/`） | 现行数 | 核心职责 |
|---|---|---:|---|
| 标签与大纲 | `pageTags.ts` | 145 | 前言区 `tags::` 解析（全/半角逗号切分、`、` 不切分、保留中文括号） |
| | `outlineListTree.ts` | 385 | 纯 `- ` 大纲与 `index::` 解析、多父 DAG、环检测、纯 `- ` 渲染 |
| | `tagLint.ts` | 204 | `auditTags` + `auditMocTree`（未登记、缺父、悬空、环、大小写、缺失目录页） |
| 信号与概念桥 | `noteSignals.ts` | 342 | `WeakMap` 单文件信号缓存、有效正文字数、空占位/系统页、`isAssistantConfigPath`（含跨平台 `platform` 参数） |
| | `noteLinks.ts` | 339 | `buildGraphLinkSnapshot`、`resolvePageSelector`、三类概念桥梁汇总（未建页/空页/短页）、`___` ↔ `/` |
| 目录树引擎 | `mocIndex.ts` | 304 | 白名单 MOC 索引、`onStack` 防环递归（正文边 ∪ 树缩进子项边）、同节兄弟、500 节点预算 |
| | `mocScoring.ts` | 194 | `inMoc + query` 5 档分层打分（标题 > 备注 > 直接父小节 > 祖先 > 正文） |
| 检索与渲染 | `noteSearchTypes.ts` | 88 | `TagListResult` / `NoteFindResult` / `NoteFindHit` 类型定义 |
| | `noteSearchScoring.ts` | 320 | 同区共现防霸榜、多词 AND 0 命中部分词兜底、`relatedTo` 6 信号加权 |
| | `noteSearchMoc.ts` | 184 | `inMoc` 骨架模式、穿透搜索、`relatedTo + inMoc` 少于 3 条自动附骨架 |
| | `noteSearch.ts` | 310 | `listTags`、`findNotes` 7 种参数组合总编排 |
| | `noteSearchRender.ts` | 395 | 纯文本渲染与预算截断（走 `core/i18n.ts` 的 `t()`） |

同步迁入对应的 **8 个核心测试文件**至 `src/test/`（注意 `src/test/realGraph.notes.smoke.test.ts` 中若使用本仓 `i18nStub`，核对与现有 `src/test/realGraph.smoke.test.ts` 保持一致）：
- `pageTags.test.ts`、`outlineListTree.test.ts`、`tagLint.test.ts`、`noteLinks.test.ts`（取 `4969f62` 跨平台版）、`mocIndex.test.ts`、`noteSearch.test.ts`、`noteSearchRender.test.ts`、`realGraph.notes.smoke.test.ts`。

**M1 验证**：`npm run typecheck` + `npm test` 全部通过（预期测试文件增至 54 个、用例增至 ~660+ 全绿）。

---

### M2：MCP 适配层接入（2 个新工具 + 1 个配置读取器）

#### 1. 补强 `src/mcp/tools/common.ts`（125 → ~175 行）与新建 `src/mcp/assistantFiles.ts`（~75 行）
- **`src/mcp/tools/common.ts`**：新增 `resolveScopedGraphsForMcp(manager: GraphManager, graphRoot?: string)`：
  - 先调用无参 `await manager.ensureGraphs()`（完成初始图谱、共享发现文件与节流 roots 同步）；
  - 若 `graphRoot` 为空，直接返回已加载图谱列表（空则给出明确无图谱提示）；
  - 若 `graphRoot` 非空且为**纯图谱名**（不含 `/`、`\`、`:` 且不以 `.` 开头，如 `"网文创作理论"`）：**严禁再调用 `manager.ensureGraphs(graphRoot)`**（防 `path.resolve` + `detectGraphRoot` 在 `cwd` 位于另一图谱内时向上误命中）；直接在 `manager.getGraphs()` 中按 `path.basename(g.graphRoot)` 大小写无关匹配——唯一命中返回该图谱，多图谱同名冲突显式报错并列出完整路径，0 命中报错并列出已加载图谱；
  - 若 `graphRoot` 是**路径或 `file://` URI**：调用 `await manager.ensureGraphs(graphRoot)`（支持未登记合法图谱自动纳管）；仍返回空数组时明确报错区分「指定路径不存在/非合法图谱」与「工作区无图谱」。
- **`src/mcp/assistantFiles.ts`**：导出 `readAssistantOutlineFile(graphRoot: string, fileName: 'tag-tree.md' | 'moc-tree.md'): string | undefined` 与 `loadAssistantTrees(graphRoot: string)`：
  - `fs.readFileSync` 读取 `<graphRoot>/outline-assistant/<fileName>`（UTF-8，顺手剥除可选 UTF-8 BOM `\uFEFF`，缺失返回 `undefined` 静默降级，异常仅写 `console.error`）；
  - **严格对齐解析参数**：`tag-tree.md` 传 `{ stripHashPrefix: true, filePath }`，`moc-tree.md` 传 `{ stripHashPrefix: false, filePath, inferSingleRootAsIndex: true }`。

#### 2. 新建 `src/mcp/tools/tagList.ts`（预估 ~115 行）
- 入参接口 `TagListInput`：
  ```ts
  export interface TagListInput {
    graphRoot?: string;
    includeIssues?: boolean;
    limit?: number; // 默认 200，夹取到 [1, 200]
  }
  ```
- 执行流程（与 VS Code 版 `tagListTool.ts` 精确签名对齐）：
  1. `const scoped = await resolveScopedGraphsForMcp(ctx.graphs, input.graphRoot)` + `await ctx.graphs.refreshStaleAll()`；若 `'error' in scoped` 或空列表则返回 `mcpText(...)` 清晰提示；
  2. 用 `buildGraphDisplayNameMap(scoped.graphs.map((g) => g.graphRoot))` 计算无冲突图谱展示名；
  3. 对每个目标图谱：`const { tagTree, mocTree } = loadAssistantTrees(graph.graphRoot)` → `const snapshot = buildGraphLinkSnapshot(graph.graphRoot, graph.index)`（内部自动排除 `outline-assistant/`）→ **`const data = listTags(displayName, snapshot, tagTree, mocTree, includeIssues)`**；
  4. 调 **`renderTagList(data, { limit, includeIssues, showHeader: multi, maxChars: Math.max(1000, Math.floor(ctx.config.maxOutputChars / scoped.graphs.length)) })`**，多图谱段间 `\n\n` 拼接后经 `truncateText(..., ctx.config.maxOutputChars)` 兜底输出 `mcpText(...)`。

#### 3. 新建 `src/mcp/tools/noteFind.ts`（预估 ~255 行）
- 入参接口 `NoteFindInput`：
  ```ts
  export interface NoteFindInput {
    query?: string;
    tags?: string[] | string;  // 容错兼容单字符串
    tagMode?: 'all' | 'any';   // 默认 'all'
    includeChildren?: boolean; // 默认 false
    relatedTo?: string;
    inMoc?: string;
    maxMocDepth?: number;      // 默认 3，夹取 [1, 5]
    includeContent?: boolean;  // 默认 true
    limit?: number;            // 默认 20，夹取 [1, 50]
    graphRoot?: string;
  }
  ```
- 多图谱隔离、自动纳管与路由契约（与 VS Code `0.6.1` `noteFindTool.ts` 100% 对齐，并补齐 MCP 特有路径场景）：
  1. `query` / `tags` / `relatedTo` / `inMoc` 全空时直接返回 `mcpText(renderNoteFind({ mode: 'usage', hits: [] }))`，绝不倾倒全库；
  2. **绝对路径 / `file://` URI 归一化与自动纳管**：
     - 仅当 `relatedTo` 或 `inMoc` 满足 `raw.startsWith('file://') || path.isAbsolute(raw)` 时，调用 `normalizeRootInput(raw)` 转为本地绝对路径，**并用该本地路径替换原 `relatedTo` / `inMoc`**（因为 `resolvePageSelector` 不剥离 `file://` 前缀；普通短名绝不走 `normalizeRootInput`）；
     - 仅在用户**未显式传 `graphRoot`** 时，对转换后的绝对路径调用 `detectGraphRoot` + `isGraphRoot`，若合法且尚未登记则调 `await ctx.graphs.registerGraphRoot(detected)` 自动纳管（与 `GraphManager.resolveFileTarget` 行为一致）；
  3. 调用 `resolveScopedGraphsForMcp(ctx.graphs, input.graphRoot)` + `await ctx.graphs.refreshStaleAll()`；
  4. **单图谱定位与防跨库规则**：
     - 传 `relatedTo` 或 `inMoc` 时严格限定在目标笔记所属图谱内解析；
     - **同时传 `relatedTo` 与 `inMoc` 必须归属同一图谱**：显式跨图谱直接拒绝；未传 `graphRoot` 且 `relatedTo` 已唯一确定图谱时，`inMoc` 直接在该图谱内解析，防多库同名目录误报冲突；
     - 同名实体页或目录页在多图谱冲突时，显式报错并列出 `graphRoot` 候选路径，绝不静默挑第一个；
     - `relatedTo` 在全部图谱均未命中实体页且未传 `inMoc` 时，再回退查**未建页概念桥梁**（单库命中返回单库反链，多库命中按 `buildGraphDisplayNameMap` 消歧后的 `## [图谱名]` 分节返回）；
  5. **`hideProperties` 避坑**：调用 `findNotes` 时**不要**传入 `common.ts` 里仅 3 项的旧 `DEFAULT_HIDE_PROPERTIES`（省略该字段让 `noteSearch.ts` 自动用 `core/hiddenProperties.ts` 的 30+ 项 `DEFAULT_HIDDEN_PROPERTIES`）；
  6. **多图谱联合查询合并重排**：仅传 `tags` / `query` 且多图谱时，按各图谱独立的 `tag-tree.md` 展开后代，合并后**按 `score` 降序重排再按 `limit` 截取**；传给 `renderNoteFind` 的 `formatPath` 须对 `pathOwner.get(p)` 做非空保护：`const owner = pathOwner.get(p); return owner ? ctx.graphs.formatDisplayPath(p, owner) : p;`；
  7. 最终经 `renderNoteFind(..., { maxChars: ctx.config.maxOutputChars, ... })` + `truncateText(..., ctx.config.maxOutputChars)` 输出 `mcpText(...)`（所有业务提示/错误统一用 `mcpText`）。

#### 4. 最小接线 `src/mcp/server.ts`（265 → ~335 行）与 `mcp_config.json`（+2 行）
- `src/mcp/server.ts`：
  - 导入 `runTagList` 与 `runNoteFind`；
  - 微调 `blockFind` 的 `description`，补充一句话引导分流（如：`Use noteFind to discover notes by tag/MOC/relation/topic across the vault; use blockFind for searching specific blocks or inspecting one note's outline.`）；
  - 注册 `tagList` 与 `noteFind` 两个 MCP 工具（英文简洁准确的 `description` 与 `zod` `inputSchema`，并在 `query` 描述中显式写明 `Space-separated short keywords (strict AND, not OR — avoid chaining synonyms)`，防止模型把多个同义词拼进一次查询）。
- **`mcp_config.json`（关键，切勿遗漏）**：
  - 在 `mcpServers["tine-block-ref"].tools` 中追加：
    ```json
    "tagList": { "eager": true },
    "noteFind": { "eager": true }
    ```
  - 确保 10 个工具全部以 eager 模式直接暴露给模型，避免新工具退化为 lazy 延迟工具。

---

### M3：MCP 专项单测、Stdio E2E 与双产物构建验证

1. **新建 `src/test/mcp/noteTools.test.ts`**（独立新测试文件，避免 `src/test/mcp/tools.test.ts` 膨胀）：
   - `tagList`：无 `outline-assistant/` 静默降级、有配置树时输出双大纲与 `includeIssues: true` 体检、多图谱分节、`outline-assistant/` 不混入覆盖率分母；
   - `noteFind`：全空提示、`inMoc` 骨架模式与 5 档打分、`tags` + `includeChildren` 多父展开、`relatedTo` 6 信号与三类概念桥梁（未建页 / 空页 / 短页）、`relatedTo + inMoc` 少于 3 条自动附骨架、跨图谱拒绝与同名目录冲突报错、多图谱按总分重排、单字符串 `tags` 容错、0 命中部分词兜底、**纯图谱名在 `cwd` 位于另一图谱内时不误路由、以及 `file://` URI / 未登记图谱绝对路径自动纳管与 UTF-8 BOM 配置文件兼容**。
2. **更新 `src/test/mcp/stdioE2e.test.ts`**：
   - 验证 Stdio 模式下 `tools/list` 返回全部 **10 个工具**（包含 `tagList` 与 `noteFind`）；
   - 端到端通过 Stdio 调用一次 `tagList` 与一次 `noteFind`，验证 JSON-RPC 帧纯净（`stdout` 零杂音）。
3. **验证门槛（注意严格按此顺序执行！）**：
   - ① `npm run typecheck` 通过；
   - ② **`npm run build` 必须在 `npm test` 之前执行**：因为 `src/test/mcp/stdioE2e.test.ts` 直接启动已打包的 `dist/mcp-server.cjs` 子进程断言 10 个工具，先测后编会跑旧包报错！同时核验 `dist/extension.js` 构建通过；
   - ③ `npm test` 全部通过（含真实笔记库只读冒烟 + MCP Stdio E2E）；
   - ④ 核查 `src/mcp/` 零 `console.log`，核查 `l10n/bundle.l10n.zh-cn.json` 零重复键，核查 `mcp_config.json` 已将全部 10 个工具登记为 `"eager": true`。

---

### M4：规则模板调优、文档同步与真机实测

1. **增量更新 `docs/block-reference-rules.md`**（保留用户当前未提交修改，完整吸收 VS Code 实测总结的 5 项调优）：
   - frontmatter `description` 补齐 `tagList` / `noteFind` 跨笔记找资料指引；
   - 「二、读笔记与写笔记的 MCP 工具」总表最前面新增 `tagList`、`noteFind`，并在 `blockFind(query)` 注明分流；
   - 「三、笔记结构说明」补上 `pages/` 平铺无主题物理子文件夹（用户说的「目录/目录体系」指 MOC 目录页）与 `outline-assistant/` 只读配置目录说明；
   - 「六、最短路径」与新增「**七、跨笔记检索（3 步漏斗）**」补齐：① `tagList` / `noteFind` → `blockFind(outline)` → `blockRef(行范围)`；② `query` 空格拆词是**严格 AND（不是 OR）**，禁拼同义词；③ 禁再用终端或内置全文/通配符搜索做二次核验；④ 只问「有哪些相关笔记」或大类概览时直接按清单/骨架收口，不逐篇读正文或批量对概念桥梁调 `blockNote`；
   - 保留本仓特有的「MCP 读磁盘已保存内容」落盘边界提醒。
2. **更新 `plugin.json`、`AGENTS.md` 并重写面向用户的 `README.md`**：
   - `plugin.json`：`suggestedPrompts` 追加 1–2 条跨笔记检索示例（**不改 `version`**）；
   - **`README.md`（参照 VS Code 版新版 `README.md` 重写，面向终端用户、中英双语对称）**：
     - 剥离内部架构与开发细节（统一归口 `AGENTS.md`，底部 1 行链接引出），聚焦普通用户真正关心的「是什么 / 怎么装 / 有什么功能 / 怎么用」；
     - 展开 6 个面向用户的核心功能小节（行内渲染、悬停与展开全文、反链、大纲编辑与一键复制、多图谱与同步边界、AI 深度读写与跨笔记检索），保留 Antigravity 独有的「双形态安装 3 步走（`.vsix` + MCP `.zip` + `.agents/rules/` 及多根工作区首文件夹避坑）」；
     - 用简洁 2 列表格列出全部 **10 个 MCP 工具**名称与一句话用途，并附 `<graphRoot>/outline-assistant/` 可选配置极简示例、快捷键/常用命令/关键设置与高频 FAQ；
   - `AGENTS.md`：更新目录结构、12 个纯 core 模块与 10 个 MCP 工具说明、已超 400 行文件预警，**并纠偏旧版中残留的 `rules/AGENTS.md`（“禁止 YAML frontmatter”）过时描述**，统一为 `docs/block-reference-rules.md`（需保留 `trigger: always_on` frontmatter）。
3. **Antigravity 真机实测前置同步与回归清单**（直接复用真实笔记库 `d:\扁舟听雨工作室\网文创作理论`）：
   - **前置同步（必做，否则测到旧版）**：
     1. 运行 `.\scripts\install.ps1` 将新构建的 `dist/mcp-server.cjs`、更新后的 `mcp_config.json`（含 10 个 eager 工具）与 `plugin.json` 安装到 `%USERPROFILE%\.gemini\config\plugins\block-reference-interpreter`，并在 Antigravity 中重载该插件；
     2. 将更新后的 `docs/block-reference-rules.md` 同步覆盖到你笔记工作区（或公共规则目录）对应的 `.agents\rules\` 规则文件中（**多根工作区注意：Antigravity 仅加载排在第一位的文件夹下的 `.agents/rules/*.md`**，请确保放对位置）；
     3. （可选）如需同时在 IDE 编辑器侧验证 `outline-assistant/**` 排除生效，可再执行 `npm run package:vsix` 并在 Antigravity IDE 重装测试 `.vsix`（不改版本号）。
   - 确认 Antigravity MCP 工具列表加载到 **10 个工具**（含 `tagList`、`noteFind`）；
   - 用纯大白话实测 4 条核心回归题（不提工具名，验证 AI 自主选工具与收口）：
     1. 全库地图与体检：`帮我检查一下笔记库里的标签树和目录树配置，看看有没有漏登记的标签或不存在的目录页。`
     2. 目录树穿透：`在我「谍战」整个目录体系下面，找一下和「审讯」相关的笔记有哪些？`（验证 1–2 轮内干净收口、穿透 `情报特务机构职能`、不退化为原生全文搜）
     3. 概念桥梁直查：`我笔记库里有哪些笔记提到了「挑逗、撩拨」？还有哪些提到了「勇敢」？`
     4. 综合 3 步漏斗实战：`我想在谍战文里设计一段剧情：男主被敌方怀疑调查，同时和一个带「反差」感的女主发生「暧昧互动」或「修罗场」。先查查我笔记库里的相关理论，再结合里面的具体招式给我出一版剧情设计方案，并注明用了哪几篇笔记的要点。`

---

## 五、收尾与发版门禁（最高优先级）

- M0–M4 全部完成且通过测试、并经用户真机实测验收后，**停下来汇报**：
  1. 改动清单与验证结果；
  2. 目标发版版本号：**`0.6.1`**（与 VS Code 版对齐；发版时同步更新 `package.json`、`plugin.json`、`src/mcp/server.ts` 三处版本载体）；
  3. CHANGELOG 草稿与打包命令（`npm run build` + `npm run package:vsix` + MCP 插件压缩包）。
- **未经用户在当轮明确下达发版指令，严禁修改版本号、打 tag、push 或创建 GitHub Release**。
