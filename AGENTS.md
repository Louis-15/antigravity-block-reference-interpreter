# Antigravity Block Reference Interpreter — 仓库开发约定（AGENTS.md）

本文件面向后续维护本仓库的 AI Agent 与开发者。

## 1. 仓库架构

本仓采用「**同仓共享 Core + 双形态产出**」：

- `src/core/`：纯业务逻辑，**零 `vscode` / MCP 依赖**，全部可在 plain Node + Vitest 下运行。
  - 原有块引用解析、反链、展开、ID 插入与多图谱路由模块（含 `multiGraph.ts` 导出的 `isPathWithinRoot` 与 `buildGraphDisplayNameMap`）。
  - 自 VS Code 版 `v0.6.1` 迁入的 12 个跨笔记检索纯模块：`pageTags.ts`、`outlineListTree.ts`、`tagLint.ts`、`noteSignals.ts`、`noteLinks.ts`、`mocIndex.ts`、`mocScoring.ts`、`noteSearchTypes.ts`、`noteSearchScoring.ts`、`noteSearchMoc.ts`、`noteSearch.ts`、`noteSearchRender.ts`。
- `src/mcp/`：Antigravity MCP Server 适配层（`@modelcontextprotocol/sdk` + `zod`），打包为单文件 `dist/mcp-server.cjs`（**已入 git**，支持零依赖运行）。
  - 共注册 **10 个 eager MCP 工具**（须同步在 `mcp_config.json` 中标记 `"eager": true`）：`blockRef`、`blockNote`、`blockBacklinks`、`blockNewId`、`blockFind`、`blockMakeRef`、`blockLink`、`blockCheck`、`tagList`、`noteFind`。
  - `src/mcp/assistantFiles.ts` 直读 `<graphRoot>/outline-assistant/{tag-tree,moc-tree}.md` 并剥除可选 UTF-8 BOM。
- `src/ide/`：Antigravity IDE 编辑器扩展（UI 增强 + 多图谱 `GraphRegistry`），打包为 `dist/extension.js`（`external: ['vscode']`）并产出 `.vsix`（不入 git）。
- `plugin.json`、`mcp_config.json`、`assets/logo.png`：Antigravity 插件根目录清单。
- `docs/block-reference-rules.md`：按工作区按需挂载的 AI 协作规则模板（**含 `trigger: always_on` YAML frontmatter**；已替代旧版 `rules/AGENTS.md`，插件不再全局注入常驻规则）。

## 2. 常用命令

```bash
npm run typecheck      # TypeScript 严格类型检查
npm run build          # 双入口 esbuild（dist/mcp-server.cjs + dist/extension.js）
npm test               # Vitest 全量单测（含真实笔记库只读冒烟 + MCP Stdio E2E，需先 build）
npm run package:vsix   # 打包 Antigravity IDE 扩展 .vsix
```

> ⚠️ `src/test/mcp/stdioE2e.test.ts` 会直接启动已打包的 `dist/mcp-server.cjs` 子进程断言 10 个工具，因此涉及 MCP 改动后必须**先 `npm run build` 再 `npm test`**。

## 3. 硬性避坑与维护红线

1. **严禁 `console.log`**：`src/mcp/` 在 Stdio 模式下 `stdout` 仅用于 JSON-RPC 协议帧，所有日志必须走 `console.error`。
2. **`docs/block-reference-rules.md` 必须保留 YAML frontmatter**：顶部需含 `trigger: always_on`；同步到 Antigravity 多根工作区时必须放在**第一个工作区文件夹**的 `.agents/rules/` 下才会生效。
3. **`mcp_config.json` 必须登记 `"eager": true`**：新增 MCP 工具若未在 `mcp_config.json` 中显式标记 eager，会被宿主隐藏为 lazy 延迟工具。
4. **`.gitignore` 必须放行 `dist/mcp-server.cjs`**：保持 `dist/*` + `!dist/mcp-server.cjs`。
5. **Windows 语言检测必须用 `Intl`**：不要只读 `process.env.LANG`，同时兼容下划线与连字符。
6. **不要在 `connect()` 前调 `listRoots()`**：先检查 `getClientCapabilities()?.roots` 并在 `oninitialized` 后调用。
7. **纯图谱名防 `cwd` 误路由**：`tagList` / `noteFind` 统一走 `src/mcp/tools/common.ts` 的 `resolveScopedGraphsForMcp`，纯单段图谱名绝不再走 `GraphManager.ensureGraphs(name)`（否则 `path.resolve` + `detectGraphRoot` 在 `cwd` 位于另一图谱内时会误命中）。
8. **严禁跨图谱建立 `((uuid))` 引用或混查**：`blockLink` 与 `noteFind`（`relatedTo` + `inMoc`）发现跨图谱必须拒绝；`blockNote` / `blockCheck` 只以所属图谱索引为准。
9. **单文件行数红线**：400 行警戒、600 行红线；以下文件已超线或紧贴警戒线，改动前必须先评估拆分，禁止盲目追加功能：
   - 已超/高压线：`src/core/backlinkHtml.ts`、`src/mcp/fsIndexService.ts`、`src/mcp/graphManager.ts`、`src/ide/inlineRenderer.ts`、`src/core/graphIndex.ts`
   - 新迁入压线：`src/core/noteSearchRender.ts`（395 行）、`src/core/outlineListTree.ts`（385 行）
10. **编码与数据安全**：所有源码必须通过专用工具以 UTF-8 无 BOM 读写（禁止 PowerShell `>` / `Out-File` 写源码）；复杂逻辑补充详细中文注释；临时测试目录建在 `os.tmpdir()` 并在 `afterEach` 清理；真实笔记库仅作只读验证。
11. **改代码 ≠ 发版**：未经用户当轮明确授权，严禁执行 `git push`、`git tag`、改版本号或创建 GitHub Release。
