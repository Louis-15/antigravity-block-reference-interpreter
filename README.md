# Antigravity Block Reference Interpreter

[简体中文](#简体中文) | [English](#english)

---

<a id="简体中文"></a>

## 简体中文

为 **Antigravity** 打造的 Tine / Logseq 块引用解释器，采用「**同仓共享 Core + 双形态产出**」架构：

| 形态 | 标识 | 承载能力 |
|---|---|---|
| **Antigravity 插件**（MCP + 常驻规则） | `plugin.json`: `block-reference-interpreter`<br>MCP Server: `tine-block-ref` | 8 个 MCP 工具 + 常驻系统规则 `rules/AGENTS.md` + 工作区全图谱预索引 |
| **Antigravity IDE 编辑器扩展（`.vsix`）** | `louis-15.antigravity-block-reference-interpreter` | 行内渲染、悬停预览、回车/Shift+Enter、右键复制引用、命令面板、展开全文 Webview、**默认常显 `🔗 N` 反链徽章与反链面板**、工作区多图谱并行索引 |

> ⚠️ **安装前必读（防止与旧版冲突）**：新版 IDE 扩展 ID 为 `louis-15.antigravity-block-reference-interpreter`，与原 VS Code 扩展 `louis-15.block-reference-interpreter` 不同。**安装新版 `.vsix` 前请务必先卸载旧版 `louis-15.block-reference-interpreter`**，避免双扩展同时激活导致行内渲染、反链徽章和回车快捷键重复冲突。

### 安装方式

#### 方式一：本地一键脚本（推荐）

在仓库根目录执行 PowerShell 脚本：

```powershell
.\scripts\install.ps1
```

脚本会自动：
1. 将 Antigravity 插件文件（`plugin.json`、`mcp_config.json`、`rules/AGENTS.md`、`assets/logo.png`、`dist/mcp-server.cjs`）安装到 `%USERPROFILE%\.gemini\config\plugins\block-reference-interpreter`；
2. 校验并提示 `.vsix` 安装包路径（如需重新构建/打包可加 `-Build` 参数）。

> 提示：`.vsix` 扩展请在 Antigravity IDE 扩展面板中先卸载旧版 `louis-15.block-reference-interpreter`，再通过 **Install from VSIX...** 手动安装。

#### 方式二：手动安装

1. **Antigravity 插件**：将仓库中的 `plugin.json`、`mcp_config.json`、`rules/AGENTS.md`、`assets/logo.png`、`dist/mcp-server.cjs` 复制到 `%USERPROFILE%\.gemini\config\plugins\block-reference-interpreter\`，然后在 Antigravity 的 **Customizations / Plugins** 中启用 **Block Reference Interpreter**。
2. **IDE 编辑器扩展**：在扩展面板点击 `...` → **Install from VSIX...**，选择仓库中打包生成的 `antigravity-block-reference-interpreter-*.vsix`。

### 8 个 MCP 工具一览

所有工具均为**只读不写盘**（`blockMakeRef` / `blockLink` 只返回精确补丁，由 AI 使用自带编辑工具落盘），支持可选参数 `graphRoot`：

- `blockRef`：按 `blockIds` 跨库联合读块，或按 `filePath` + `startLine`/`endLine` 精读一节并展开引用
- `blockNote`：读整篇笔记（`summary` / `expand` / `list` / `both`）
- `blockBacklinks`：跨图谱联合查某 UUID 的反向链接（按页面分组、带 `›` 祖先路径）
- `blockNewId`：生成 1~20 个唯一 UUID v4 + `id::` 行 + 引用模板
- `blockFind`：关键词跨库搜块、`headingsOnly` 列标题、`outline: true` 生成笔记目录（带行范围与引用数）
- `blockMakeRef`：为单个无 `id::` 块规划补丁与 unified diff
- `blockLink`：一次规划多个目标块补 `id::` + 落点引用补丁（**自动拒绝跨图谱引用，防止死链**）
- `blockCheck`：审计悬空引用、重复 UUID、`id::` 位置、畸形引用与引用前缺空格

### 工作区多图谱与同步边界

- **多图谱并行索引**：在工作区同时打开多个 Tine / Logseq 笔记库时，IDE 扩展与 MCP Server 均自动并行索引全部图谱；跨库检索结果自动带 `[图谱名]` 前缀，单图谱保持原样。
- **单图谱引用红线**：Tine / Logseq 的 `((uuid))` 仅在同一图谱内生效。`blockLink` 会拒绝跨图谱建立引用；`blockNote` / `blockCheck` 遇到另一图谱的 UUID 时不会冒充有效引用，会明确标注跨库提示。
- **未保存编辑边界**：MCP Server 运行在独立 Node.js 进程，仅读取已落盘内容；手动编辑笔记后请保存（或开启 Auto Save）再由 AI 读取。

### 仓库与反馈

- GitHub：[https://github.com/Louis-15/antigravity-block-reference-interpreter](https://github.com/Louis-15/antigravity-block-reference-interpreter)
- Issues：[https://github.com/Louis-15/antigravity-block-reference-interpreter/issues](https://github.com/Louis-15/antigravity-block-reference-interpreter/issues)
- License：MIT

---

<a id="english"></a>

## English

A Tine / Logseq block reference interpreter built for **Antigravity**, using a **shared-core, dual-artifact** architecture:

- **Antigravity Plugin** (`plugin.json`, `mcp_config.json`, `rules/AGENTS.md`, `dist/mcp-server.cjs`): provides 8 eager MCP tools (`tine-block-ref`) and always-on collaboration rules with multi-graph pre-indexing.
- **Antigravity IDE Editor Extension** (`louis-15.antigravity-block-reference-interpreter` `.vsix`): provides inline rendering, hover preview, Enter/Shift+Enter outline editing, copy-block-reference commands, full-note expansion webview, **always-visible `🔗 N` backlink badges** (via `[markdown]` `configurationDefaults`), and parallel multi-graph indexing.

> ⚠️ **Important before installing**: Uninstall the legacy VS Code extension `louis-15.block-reference-interpreter` before installing `antigravity-block-reference-interpreter-*.vsix` to avoid duplicate inline decorations, backlink badges, and keybinding conflicts.

### Quick Start

```powershell
# Install the Antigravity MCP plugin locally (add -Build to rebuild & package .vsix)
.\scripts\install.ps1
```

Then install the generated `antigravity-block-reference-interpreter-*.vsix` in Antigravity IDE via **Extensions → `...` → Install from VSIX...**, and enable **Block Reference Interpreter** under **Customizations / Plugins**.

### Development Commands

```bash
npm install
npm run typecheck
npm run build
npm test
npm run package:vsix
```
