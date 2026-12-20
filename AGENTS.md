# Antigravity Block Reference Interpreter — 仓库开发约定（AGENTS.md）

本文件面向后续维护本仓库的 AI Agent 与开发者。

## 1. 仓库架构

本仓采用「**同仓共享 Core + 双形态产出**」：

- `src/core/`：纯业务逻辑，**零 `vscode` / MCP 依赖**，全部可在 plain Node + Vitest 下运行。
- `src/mcp/`：Antigravity MCP Server 适配层（`@modelcontextprotocol/sdk` + `zod`），打包为单文件 `dist/mcp-server.cjs`（**已入 git**，支持零依赖运行）。
- `src/ide/`：Antigravity IDE 编辑器扩展（UI 增强 + 多图谱 `GraphRegistry`），打包为 `dist/extension.js`（`external: ['vscode']`）并产出 `.vsix`（不入 git）。
- `plugin.json`、`mcp_config.json`、`rules/AGENTS.md`、`assets/logo.png`：Antigravity 插件根目录清单与常驻协作规则。

## 2. 常用命令

```bash
npm run typecheck      # TypeScript 严格类型检查
npm run build          # 双入口 esbuild（dist/mcp-server.cjs + dist/extension.js）
npm test               # Vitest 全量单测（含真实笔记库只读冒烟 + MCP Stdio E2E）
npm run package:vsix   # 打包 Antigravity IDE 扩展 .vsix
```

## 3. 硬性避坑与维护红线

1. **严禁 `console.log`**：`src/mcp/` 在 Stdio 模式下 `stdout` 仅用于 JSON-RPC 协议帧，所有日志必须走 `console.error`。
2. **`rules/AGENTS.md` 禁止 YAML frontmatter**：Antigravity 插件规则是纯 Markdown，不要加顶部 `--- ... ---`。
3. **`.gitignore` 必须放行 `dist/mcp-server.cjs`**：保持 `dist/*` + `!dist/mcp-server.cjs`。
4. **Windows 语言检测必须用 `Intl`**：不要只读 `process.env.LANG`，同时兼容下划线与连字符。
5. **不要在 `connect()` 前调 `listRoots()`**：先检查 `getClientCapabilities()?.roots` 并在 `oninitialized` 后调用。
6. **严禁跨图谱建立 `((uuid))` 引用**：`blockLink` 发现跨图谱必须拒绝；`blockNote` / `blockCheck` 只以所属图谱索引为准。
7. **单文件行数红线**：400 行警戒、600 行红线；`src/core/` 严禁引入 `vscode` 或 MCP 依赖。
8. **编码与数据安全**：所有源码必须通过专用工具以 UTF-8 读写（禁止 PowerShell `>` / `Out-File` 写源码）；复杂逻辑补充详细中文注释；临时测试目录建在 `os.tmpdir()` 并在 `afterEach` 清理；真实笔记库仅作只读验证。
9. **改代码 ≠ 发版**：未经用户当轮明确授权，严禁执行 `git push`、`git tag`、改版本号或创建 GitHub Release。
