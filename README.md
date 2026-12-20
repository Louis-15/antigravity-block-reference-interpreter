# Antigravity Block Reference Interpreter

[简体中文](#简体中文) | [English](#english)

---

<a id="简体中文"></a>

## 简体中文

为 **Antigravity** 打造的 Tine / Logseq 块引用解释器，采用「**同仓共享 Core + 双形态产出**」架构：

| 形态 | 标识 | 承载能力 |
|---|---|---|
| **Antigravity 插件**（MCP 工具） | `plugin.json`: `block-reference-interpreter`<br>MCP Server: `tine-block-ref` | 8 个 MCP 工具 + 工作区全图谱预索引（**不挂载全局常驻提示词**，AI 协作规则模板见 `docs/block-reference-rules.md`） |
| **Antigravity IDE 编辑器扩展（`.vsix`）** | `louis-15.antigravity-block-reference-interpreter` | 行内渲染、悬停预览、回车/Shift+Enter、右键复制引用、命令面板、展开全文 Webview、**默认常显 `🔗 N` 反链徽章与反链面板**、工作区多图谱并行索引 |

> ⚠️ **安装前必读（防止与旧版冲突）**：新版 IDE 扩展 ID 为 `louis-15.antigravity-block-reference-interpreter`，与原 VS Code 扩展 `louis-15.block-reference-interpreter` 不同。**安装新版 `.vsix` 前请务必先卸载旧版 `louis-15.block-reference-interpreter`**，避免双扩展同时激活导致行内渲染、反链徽章和回车快捷键重复冲突。

### 安装方式（完整三步）

面向普通用户，直接前往 GitHub **Releases** 页面下载 3 个附件即可完成全部安装（无需克隆仓库；需本机已安装 Node.js）：

#### 第一步：安装 IDE 编辑器扩展（`.vsix`）

1. 先卸载旧版 VS Code 扩展 `louis-15.block-reference-interpreter`（如曾安装）；
2. 在 Antigravity IDE 扩展面板点击右上角 `...` → **Install from VSIX...**，选择下载的 `antigravity-block-reference-interpreter-*.vsix`；
3. 安装后重载窗口，即可获得行内渲染、悬停预览、反链徽章与回车拆块能力。

#### 第二步：安装 Antigravity MCP 插件（AI 块引用工具）

1. 下载 Release 中的 `antigravity-block-reference-interpreter-mcp-*.zip`；
2. 将压缩包内的文件（`plugin.json`、`mcp_config.json`、`assets/logo.png`、`dist/mcp-server.cjs`）解压到：
   `%USERPROFILE%\.gemini\config\plugins\block-reference-interpreter\`
   （解压后确保 `plugin.json` 就在该目录第一层，不要多套一层同名文件夹）；
3. 打开 Antigravity 的 **Customizations / Plugins**，启用 **Block Reference Interpreter**。

> 开发者若已克隆本仓库，也可以直接运行 `.\scripts\install.ps1` 自动完成本步安装（加 `-Build` 参数可同时重新构建与打包 `.vsix`）。

#### 第三步：配置 AI 协作系统提示词（按工作区按需挂载）

块引用规则仅在 Tine / Logseq 笔记库中需要；为了避免在普通代码仓库中白占 Token 与分散 AI 注意力，**本插件不再随插件目录全局注入 `rules/AGENTS.md`**。

1. 下载 Release 中的 `block-reference-rules.md`（或从仓库 [docs/block-reference-rules.md](docs/block-reference-rules.md) 复制）；
2. 将其放入笔记工作区的 `.agents/rules/block-reference.md`（可与该工作区已有的 `workspace-rules.md` 并存）；
3. 保留文件顶部的 YAML frontmatter（`trigger: always_on`），否则 Antigravity 不会将其作为常驻规则加载。

> ⚠️ **多根工作区避坑提示**：与 VS Code 不同，实测在 Antigravity 的多根工作区（Multi-root Workspace）中，**只有第一个工作区文件夹**下的 `.agents/rules/*.md` 会生效，放在第二个及之后文件夹中的规则文件不会被加载。因此请务必将 `block-reference.md` 放到多根工作区**排在第一位**的文件夹的 `.agents/rules/` 目录中。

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

- **Antigravity Plugin** (`plugin.json`, `mcp_config.json`, `dist/mcp-server.cjs`): provides 8 eager MCP tools (`tine-block-ref`) with multi-graph pre-indexing. **No global always-on rule is shipped in the plugin directory** to avoid consuming tokens and attention in non-note workspaces; copy [docs/block-reference-rules.md](docs/block-reference-rules.md) (keeping its `trigger: always_on` frontmatter) into `.agents/rules/` of your note workspace. Note: in Antigravity multi-root workspaces, only `.agents/rules/*.md` inside the **first** workspace folder is loaded.
- **Antigravity IDE Editor Extension** (`louis-15.antigravity-block-reference-interpreter` `.vsix`): provides inline rendering, hover preview, Enter/Shift+Enter outline editing, copy-block-reference commands, full-note expansion webview, **always-visible `🔗 N` backlink badges** (via `[markdown]` `configurationDefaults`), and parallel multi-graph indexing.

> ⚠️ **Important before installing**: Uninstall the legacy VS Code extension `louis-15.block-reference-interpreter` before installing `antigravity-block-reference-interpreter-*.vsix` to avoid duplicate inline decorations, backlink badges, and keybinding conflicts.

### Quick Start (3 Steps)

Download the 3 assets from GitHub **Releases** (requires Node.js):

1. **Install IDE Extension (`.vsix`)**: Uninstall legacy `louis-15.block-reference-interpreter` first, then install `antigravity-block-reference-interpreter-*.vsix` via **Extensions → `...` → Install from VSIX...**.
2. **Install Antigravity MCP Plugin (`.zip`)**: Extract `antigravity-block-reference-interpreter-mcp-*.zip` into `%USERPROFILE%\.gemini\config\plugins\block-reference-interpreter\` (so `plugin.json` sits directly inside that folder), then enable **Block Reference Interpreter** under **Customizations / Plugins**. *(Repo users can alternatively run `.\scripts\install.ps1`.)*
3. **Add Workspace Rules (Optional, Recommended)**: Copy `block-reference-rules.md` (keeping its `trigger: always_on` frontmatter) into `.agents/rules/block-reference.md` of your note workspace (in multi-root workspaces, place it in the **first** folder).

### Development Commands

```bash
npm install
npm run typecheck
npm run build
npm test
npm run package:vsix
```
