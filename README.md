# Block Reference Interpreter for Antigravity（块引用解读工具）

Read, render, navigate, and search Tine / Logseq `((uuid))` block references right inside **Antigravity** — for both human reading and your AI assistant.

<a id="zh"></a>

**简体中文** ｜ [English](#en)

| 项目 | 说明 |
|---|---|
| IDE 扩展 ID | `louis-15.antigravity-block-reference-interpreter` |
| MCP 插件 ID | `block-reference-interpreter`（Server：`tine-block-ref`） |
| 适用软件 | Tine、Logseq 及使用相同块引用语法的 Markdown 大纲笔记库 |
| 运行平台 | Windows / macOS / Linux（MCP 插件需本机已安装 Node.js） |
| 数据安全 | 所有 AI 工具与读取功能均只读；唯一写盘操作是手动执行「复制当前块的引用 / 嵌入引用」（缺 `id::` 时补一行并保存） |
| 许可证 | MIT |

---

## 核心功能

### 行内渲染
- 直接把源码中的 `((uuid))`、`{{embed ((uuid))}}`（同时兼容中文输入法全角 `（（ ））` 与带空格变体）显示为目标块标题，在 Antigravity IDE 里也能像在 Tine / Logseq 中一样流畅阅读。
- **默认采用 `activeLine` 模式**：浏览时显示清爽标题，光标移到所在行时自动还原真实 `((uuid))`，选中、复制、编辑都不受影响；也支持切换为始终隐藏原文（`replace`）或在原文后追加标题（`append`）。
- 目标块被删除时会醒目标注 `⚠ 块不存在`，同一 UUID 重复定义时会提示 `（N 处重复）`，及时发现失效引用。

### 悬停预览与展开全文
- **悬停预览**：鼠标移到任意块引用上（包括 `{{embed` 前缀和括号位置），即可直接预览目标块的来源文件、行号、正文及下级子块。
- **展开全文**：点击悬停框中的「展开全文」，或通过命令面板展开单个块 / 光标处引用 / 整篇笔记，在侧边面板中以还原缩进的大纲形式完整阅读；每个块都附带可点击的来源路径，左键单击直接跳回原笔记并选中对应行。

### 反向链接
- 复刻 Tine / Logseq 的反链体验：每个被其他笔记引用过的块，行尾都会默认常显 `🔗 N` 引用计数徽章。
- 鼠标悬停在徽章上即可查看引用该块的页面清单与所在章节面包屑（例如 `3 性能优化 › 3.2 索引策略`）。
- 打开「完整反链面板」可按页面分组通读全部引用，还原缩进并展开引用处的全部子块，支持单条折叠 / 全部折叠（切换标签页自动记住状态），左键单击块标题直接跳转。

### 大纲编辑与一键复制引用
- 仅在已索引的 Tine / Logseq 笔记内生效，不影响其他普通 Markdown 仓库：
  - **`Enter`**：将当前块拆分为同级新块（在普通正文行插入 `- ` 转为大纲块；在空块上回车继续新建空块）；
  - **`Shift+Enter`**：在当前块内插入软换行并保持缩进，不产生新块；
  - 代码块、frontmatter、表格以及聊天输入框中自动保持编辑器原生行为。
- 右键菜单「**复制当前块的引用 / 嵌入引用**」：手感同 Tine 的复制块引用——如果当前块还没有 `id::`，会自动补上一行并保存，再把 `((uuid))` 或 `{{embed ((uuid))}}` 复制到剪贴板。

### 多图谱与同步边界
- 打开同时包含 `pages/` 与 `logseq/` 的文件夹即自动识别并后台建索引（千篇级笔记库冷启动不到 1 秒），无需任何手动配置。
- 多根工作区（如同时打开「理论库」与「正文库」）自动并行索引全部图谱，跨库结果自动带 `[图谱名]` 前缀（同名文件夹自动附带父目录消歧），且严格隔离单图谱边界，避免写出跨库死链。
- **同步边界说明**：IDE 扩展会实时同步未保存编辑；MCP 插件运行在独立 Node.js 进程中，仅读取磁盘上的已保存内容。手动修改笔记后请先保存（或开启 Auto Save），再让 AI 读取。

### AI 深度读写与跨笔记检索
- 内置 **10 个专用 MCP 工具**，让 Antigravity 真正读懂并协助维护你的笔记库：
  - **跨笔记找资料**：支持按受控标签树（含多父展开）、白名单目录树（多级穿透与骨架浏览）、6 信号关联笔记 / 三类概念桥梁（未建页 / 空页 / 短页）以及关键词共现排序，在几百上千篇笔记中快速定位目标资料；
  - **按需精读**：先看笔记目录（每节行范围与引用数），再按需精读指定章节并自动展开块引用，或用 `summary` 快速扫览整篇引用的规模，避免整篇展开撑爆上下文；
  - **安全写引用**：自动生成不重复的块 ID，一次调用即可批量链接多个已有块（自动补 `id::`、对齐缩进、保证引用前空格），写完一键审计悬空引用与格式问题；所有写入均以补丁形式交给 AI 自带编辑工具落盘，随时可审阅或撤销。

---

## 安装步骤（完整三步）

> ⚠️ **安装前必读（防止与旧版冲突）**：本扩展 ID 为 `louis-15.antigravity-block-reference-interpreter`，与原 VS Code 扩展 `louis-15.block-reference-interpreter` 不同。**安装新版 `.vsix` 前请务必先卸载旧版 `louis-15.block-reference-interpreter`**，避免双扩展同时激活导致行内渲染、反链徽章和回车快捷键重复冲突。

直接前往 GitHub **Releases** 页面下载 3 个附件即可完成全部安装（无需克隆仓库；MCP 插件需本机已安装 Node.js）：

### 第一步：安装 IDE 编辑器扩展（`.vsix`）

1. 先卸载旧版 VS Code 扩展 `louis-15.block-reference-interpreter`（如曾安装）；
2. 在 Antigravity IDE 扩展面板点击右上角 `...` → **Install from VSIX...**，选择下载的 `antigravity-block-reference-interpreter-*.vsix`；
3. 安装后重载窗口，即可获得行内渲染、悬停预览、反链徽章与回车拆块能力。

### 第二步：安装 Antigravity MCP 插件（`.zip`）

1. 下载 Release 中的 `antigravity-block-reference-interpreter-mcp-*.zip`；
2. 将压缩包内的文件（`plugin.json`、`mcp_config.json`、`assets/logo.png`、`dist/mcp-server.cjs`）解压到：
   `%USERPROFILE%\.gemini\config\plugins\block-reference-interpreter\`
   （解压后确保 `plugin.json` 就在该目录第一层，不要多套一层同名文件夹）；
3. 打开 Antigravity 的 **Customizations / Plugins**，启用 **Block Reference Interpreter**。

> 已克隆本仓库的用户也可以直接运行 `.\scripts\install.ps1` 自动完成本步安装（加 `-Build` 参数可同时重新构建与打包 `.vsix`）。

### 第三步：配置 AI 协作规则（推荐，按工作区按需挂载）

块引用与跨笔记检索规则仅在笔记库中需要；为了避免在普通代码仓库中白占上下文与分散 AI 注意力，**本插件不再全局注入常驻规则**。

1. 下载 Release 中的 `block-reference-rules.md`（或从仓库 [docs/block-reference-rules.md](docs/block-reference-rules.md) 复制）；
2. 将其放入笔记工作区的 `.agents/rules/block-reference.md`（可与该工作区已有的其他规则文件并存）；
3. **保留文件顶部的 YAML frontmatter（`trigger: always_on`）**，否则 Antigravity 不会将其作为常驻规则加载。

> ⚠️ **多根工作区避坑提示**：实测在 Antigravity 的多根工作区（Multi-root Workspace）中，**只有排在第一位的文件夹**下的 `.agents/rules/*.md` 会生效。请务必将 `block-reference.md` 放到多根工作区**第一个文件夹**的 `.agents/rules/` 目录中。

> **升级插件后请同步更新规则文件**：升级插件不会自动改动你笔记工作区中的 `.agents/rules/block-reference.md`，发布新版本后请记得重新下载覆盖。

---

## 10 个 MCP 工具一览

配置好插件与规则后，直接用自然语言提问即可，不需要背工具名。全部 10 个工具均为**只读不写盘**（`blockMakeRef` / `blockLink` 只返回精确补丁），支持可选参数 `graphRoot`：

| 工具名 | 作用 |
|---|---|
| `tagList` | 列出笔记库的受控标签大纲与已登记目录页清单，支持可选配置体检（`includeIssues: true`） |
| `noteFind` | 跨笔记检索：支持按前言区 `tags`、白名单目录树 `inMoc`、关联笔记或概念桥梁 `relatedTo` 及关键词 `query` 发现笔记 |
| `blockRef` | 按 UUID 读取目标块及其子块，或按行范围精读某篇笔记的指定章节并展开引用 |
| `blockNote` | 读取整篇笔记的块引用：支持规模摘要（`summary`）、全文展开（`expand`）或引用清单（`list` / `both`） |
| `blockBacklinks` | 跨图谱查询某个块 UUID 被哪些笔记的哪些章节引用（带 `›` 面包屑路径） |
| `blockFind` | 按关键词在笔记内搜索块、列出标题，或生成笔记目录（`outline: true`，含行范围与引用数） |
| `blockNewId` | 生成 1–20 个唯一 UUID v4 块 ID、对应 `id::` 属性行与引用模板 |
| `blockLink` | 一次调用为多个已有块规划补 `id::` 与目标落点引用补丁（自动拒绝跨图谱引用，防止死链） |
| `blockMakeRef` | 为单个缺少 `id::` 的块规划插入补丁与引用文本 |
| `blockCheck` | 审计笔记中的悬空引用、重复 UUID、`id::` 位置错误、畸形引用与引用前缺空格问题 |

### 可选配置：标签树与目录树（`outline-assistant/`）

如果你希望 `tagList` 和 `noteFind` 理解笔记库的标签层级与多级目录页，可在笔记库根目录新建可选文件夹 `outline-assistant/`（插件只读、默认不混入普通笔记索引；不建也能正常使用）：

- `outline-assistant/tag-tree.md`：纯 `- ` 缩进的受控标签层级表（支持多父标签）。
- `outline-assistant/moc-tree.md`：纯 `- ` 缩进的目录页（MOC）白名单，首行可用 `index:: <总入口页名>` 声明总入口：

```markdown
index:: 索引

- 索引
  - 事业线
  - 爱情线
  - 人物
    - 人设标签
```

---

## 快捷键、常用命令与关键设置

### 快捷键（仅在已索引的 Tine / Logseq 笔记内生效）

| 操作 | 效果 |
|---|---|
| `Enter` | 将当前块拆分为同级新块（在普通正文行插入 `- ` 转为大纲块） |
| `Shift+Enter` | 在当前块内插入软换行，保持缩进不建新块 |
| 右键 → **复制当前块的引用 / 嵌入引用** | 缺 `id::` 时自动补上并保存，随后复制 `((uuid))` 或 `{{embed ((uuid))}}` |

### 常用命令（`Ctrl+Shift+P` → 搜索「块引用：」）

- **展开当前笔记为可读版** / **展开光标处的块引用** / **按 UUID 展开单个块**
- **打开反链面板** / **查看光标处块引用的反向链接**
- **复制当前块的引用** / **复制当前块的嵌入引用**
- **选择 Tine 图谱目录** / **重建索引** / **显示日志**

### 常用设置（在设置中搜索 `tineBlockRef` 查看全部选项）

| 设置项 | 默认值 | 说明 |
|---|---|---|
| `tineBlockRef.language` | `auto` | 运行时文案语言：`auto`（跟随编辑器）/ `en` / `zh-cn` |
| `tineBlockRef.graphRoots` | `[]` | 额外指定的图谱根目录列表（会与工作区自动探测结果合并去重） |
| `tineBlockRef.inlineRender.enabled` | `true` | 是否在编辑器中将 `((uuid))` 显示为块标题 |
| `tineBlockRef.inlineRender.mode` | `activeLine` | `activeLine`（光标行显示原文）/ `replace`（始终隐藏原文）/ `append`（追加标题） |
| `tineBlockRef.enterSplitBlock` | `true` | 是否在图谱笔记内启用 Tine 风格的回车拆块与 `Shift+Enter` 软换行 |
| `tineBlockRef.backlinks.style` | `inline` | 反链计数呈现方式：`inline`（行尾 `🔗 N` 徽章）/ `lens`（块上方一行）/ `off` |
| `tineBlockRef.backlinks.panel` | `html` | 反链面板模式：`html`（左键直接跳转）/ `text`（支持 Ctrl+F 与自由复制） |
| `tineBlockRef.maxOutputChars` | `20000` | 展开与检索输出字符预算上限（MCP 端默认同为 `20000`，可在 `config.json` 中覆写） |

---

## 常见问题

- **AI 没有看到 `tagList` 或 `noteFind`**：确认已在 `Customizations / Plugins` 重载启用新版 **Block Reference Interpreter**，并检查 `%USERPROFILE%\.gemini\config\plugins\block-reference-interpreter\mcp_config.json` 中是否包含全部 10 个 `"eager": true` 工具。
- **AI 不按规则调用工具**：确认 `.agents/rules/block-reference.md` 保留了顶部的 `trigger: always_on` YAML frontmatter；如果是**多根工作区**，确认它放在排在**第一位**的工作区文件夹下。
- **看不到 `🔗 N` 反链徽章**：检查 `editor.inlayHints.enabled` 是否被关掉（或将 `tineBlockRef.backlinks.style` 改为 `lens`），并确认该块确实被其他笔记引用过。
- **没有自动识别笔记库**：请以**文件夹**形式打开同时包含 `pages/` 与 `logseq/` 的目录（不要只打开单个文件），或执行命令「块引用：选择 Tine 图谱目录」手动指定。
- **写进笔记的引用在 Tine / Logseq 里没有渲染**：Tine / Logseq 要求 `((uuid))` 与 `{{embed` 位于行首或空格之后。例如应写 `- 参考： ((uuid))` 而不是紧贴冒号的 `- 参考：((uuid))`。
- **插件会擅自修改我的笔记吗？**：不会。所有 AI 工具与读取功能均为只读；只有你主动执行右键「复制当前块的引用 / 嵌入引用」时才会在缺 ID 时补一行 `id::` 并保存。AI 写入操作只生成补丁，由自带编辑工具应用并可随时撤销。

---

<a id="en"></a>

[简体中文](#zh) ｜ **English**

| Item | Detail |
|---|---|
| IDE Extension ID | `louis-15.antigravity-block-reference-interpreter` |
| MCP Plugin ID | `block-reference-interpreter` (Server: `tine-block-ref`) |
| Works with | Tine, Logseq, and compatible Markdown outline vaults |
| Platforms | Windows / macOS / Linux (MCP plugin requires Node.js) |
| Data safety | All AI tools and reading features are read-only; the only write action is the manual **Copy Reference / Embed** command (adds one `id::` line when missing) |
| License | MIT |

---

## Features

### Inline Rendering
- Displays `((uuid))` and `{{embed ((uuid))}}` (including full-width `（（ ））` and spaced variants) directly as the target block's title, so notes stay readable right inside Antigravity IDE.
- Uses **`activeLine` mode by default**: references render as titles while reading, and automatically reveal the raw `((uuid))` when your cursor moves onto that line so you can select, copy, and edit normally. Switch to `replace` (always show title) or `append` (keep UUID and append title) anytime.
- Missing targets are flagged as `⚠ Block not found`, and duplicate UUIDs show `(N duplicates)` so broken references stand out immediately.

### Hover Preview & Expanded View
- **Hover preview**: Hover over any block reference (including the `{{embed` prefix or brackets) to see the source file, line number, target block, and its child blocks.
- **Expanded view**: Click **Expand full text** in the hover card — or run a command to expand a single block, cursor reference, or whole note — to read the full content with restored outline indentation in a side panel. Left-click any source link to jump straight back to the original note with that line highlighted.

### Backlinks
- Brings Tine / Logseq-style backlinks to Antigravity IDE: every referenced block displays an always-visible `🔗 N` count badge at the end of its line.
- Hovering the badge lists referencing pages along with section breadcrumbs (e.g. `3 Performance › 3.2 Indexing`).
- Opening the full backlinks panel groups all references by page, restores indentation with expanded child blocks, supports collapsing individual branches or all branches at once (remembered across tab switches), and jumps to the exact line on a single left-click.

### Outline Editing & One-Click Reference Copy
- Active only inside indexed Tine / Logseq notes (ordinary Markdown folders are untouched):
  - **`Enter`** splits the current block into a sibling block (or turns a plain line into a `- ` outline block; empty blocks keep creating empty blocks).
  - **`Shift+Enter`** inserts a soft line break inside the current block while preserving indentation.
  - Code fences, frontmatter, tables, and chat inputs keep the editor's native behavior.
- Right-click → **Copy Reference / Embed to Current Block**: works like Tine's copy-block-reference — if the block has no `id::` yet, one is inserted and saved automatically before copying `((uuid))` or `{{embed ((uuid))}}`.

### Multi-Graph & Sync Boundaries
- Automatically detects any folder containing `pages/` and `logseq/` and builds the index in the background (sub-second cold start on a 1,000+ note vault), with zero manual setup.
- Multi-root workspaces index all opened vaults in parallel, prefixing cross-graph results with `[graph-name]` (automatically disambiguating duplicate folder names) while strictly preventing invalid cross-graph `((uuid))` links.
- **Sync boundary**: The IDE extension tracks unsaved edits live. The MCP plugin runs in a separate Node.js process and reads saved files on disk — save your note (or enable Auto Save) before asking AI to read recent edits.

### AI Reading, Writing & Cross-Note Discovery
- Ships **10 eager MCP tools** so Antigravity can truly understand and organize your vault:
  - **Discover notes across the vault**: find relevant notes across hundreds or thousands of files by controlled tag hierarchies, whitelisted MOC directory trees, 6-signal related notes / concept bridges (missing, placeholder, and short pages), or co-occurrence ranked keywords.
  - **Read on demand**: inspect a note's outline (with line ranges and reference counts) and read only the needed section with references expanded, or scan all references via `summary` without blowing up context.
  - **Write references safely**: generate unique block IDs, link multiple existing blocks in one call (automatically adding `id::`, matching indentation, and guaranteeing the required leading space), and audit the result for broken links or formatting issues. Changes are returned as patches for reviewable edits.

---

## Installation (3 Steps)

> ⚠️ **Important before installing**: Uninstall the legacy VS Code extension `louis-15.block-reference-interpreter` before installing `antigravity-block-reference-interpreter-*.vsix` to avoid duplicate inline decorations, backlink badges, and keybinding conflicts.

Download the 3 assets from GitHub **Releases** (MCP plugin requires Node.js):

1. **Install IDE Extension (`.vsix`)**: Uninstall legacy `louis-15.block-reference-interpreter` first, then install `antigravity-block-reference-interpreter-*.vsix` via **Extensions → `...` → Install from VSIX...** and reload the window.
2. **Install Antigravity MCP Plugin (`.zip`)**: Extract `antigravity-block-reference-interpreter-mcp-*.zip` into `%USERPROFILE%\.gemini\config\plugins\block-reference-interpreter\` (so `plugin.json` sits directly inside that folder), then enable **Block Reference Interpreter** under **Customizations / Plugins**. *(Repo users can alternatively run `.\scripts\install.ps1`.)*
3. **Add Workspace Rules (Recommended)**: Copy `block-reference-rules.md` (keeping its `trigger: always_on` YAML frontmatter) into `.agents/rules/block-reference.md` of your note workspace. *(In Antigravity multi-root workspaces, only `.agents/rules/*.md` inside the **first** workspace folder is loaded.)*

> **When upgrading**, re-download and overwrite `.agents/rules/block-reference.md` — plugin updates never modify workspace files.

---

## MCP Tools (10)

All 10 tools are **read-only** (`blockMakeRef` / `blockLink` return exact patches without modifying files) and accept an optional `graphRoot`:

| Tool | What it does |
|---|---|
| `tagList` | List controlled tag outline and registered MOC index pages, with optional health check (`includeIssues: true`) |
| `noteFind` | Discover notes across the vault by front-matter `tags`, whitelisted `inMoc` directory trees, `relatedTo` links/siblings/concept bridges, or keyword `query` |
| `blockRef` | Read target block(s) by UUID, or read a specific line range of a note with block references expanded |
| `blockNote` | Read an entire note with references summarized (`summary`), expanded (`expand`), or listed (`list` / `both`) |
| `blockBacklinks` | Find all notes and sections that reference a given block UUID across indexed graphs |
| `blockFind` | Search blocks by keywords, list headings, or inspect a note's outline (`outline: true`) with line ranges and reference counts |
| `blockNewId` | Generate 1–20 unique UUID v4 block IDs along with `id::` lines and reference templates |
| `blockLink` | Link one or more existing blocks into a target note in one call (rejects cross-graph links automatically) |
| `blockMakeRef` | Plan an `id::` insertion patch and reference text for a single block |
| `blockCheck` | Audit a note for dangling references, duplicate UUIDs, misplaced `id::` lines, malformed syntax, and missing leading spaces |

### Optional: Tag Tree & MOC Directory Tree (`outline-assistant/`)

To unlock structured tag hierarchies and multi-level directory traversal for `tagList` and `noteFind`, create an optional `outline-assistant/` folder at your vault root (read-only, ignored by normal note indexing; everything still works without it):

- `outline-assistant/tag-tree.md` — controlled tag hierarchy in plain `- ` outline format (supports multiple parents).
- `outline-assistant/moc-tree.md` — list of index / MOC pages (declare the root index on line 1 with `index:: <Page Name>`):

```markdown
index:: Index

- Index
  - Plot
  - Characters
    - Character Tags
```

---

## Shortcuts, Commands & Common Settings

| Shortcut (indexed notes only) | Action |
|---|---|
| `Enter` | Split current block into a sibling block (or insert `- ` on a plain line) |
| `Shift+Enter` | Insert a soft line break inside the current block |
| Right-click → **Copy Reference / Embed to Current Block** | Insert `id::` if missing, save, and copy `((uuid))` or `{{embed ((uuid))}}` |

Frequently used commands (`Ctrl+Shift+P` → `Block Reference:`): **Expand Current Note**, **Expand Reference at Cursor**, **Open Backlinks Panel**, **Select Tine Graph Directory**, **Rebuild Index**, **Show Log**.

Key settings (search `tineBlockRef`): `language` (`auto`), `graphRoots` (`[]`), `inlineRender.enabled` (`true`), `inlineRender.mode` (`activeLine`), `enterSplitBlock` (`true`), `backlinks.style` (`inline`), `backlinks.panel` (`html`), `maxOutputChars` (`20000`).

---

## FAQ

- **AI does not see `tagList` or `noteFind`**: Reload/enable **Block Reference Interpreter** under **Customizations / Plugins** and confirm all 10 tools have `"eager": true` in `%USERPROFILE%\.gemini\config\plugins\block-reference-interpreter\mcp_config.json`.
- **AI does not follow the workflow rules**: Ensure `.agents/rules/block-reference.md` keeps its `trigger: always_on` YAML frontmatter, and in multi-root workspaces sits inside the **first** workspace folder.
- **Backlink `🔗 N` badges do not appear**: Make sure `editor.inlayHints.enabled` is not `off` (or switch `tineBlockRef.backlinks.style` to `lens`), and confirm the block is referenced elsewhere.
- **Vault not detected automatically**: Open the **folder** containing both `pages/` and `logseq/`, or run **Block Reference: Select Tine Graph Directory**.
- **Does it modify my notes?**: All AI tools and reading features are read-only. Only the manual **Copy Reference / Embed** command writes an `id::` line when needed.

---

> 开发者与维护者请参阅 [AGENTS.md](AGENTS.md) ｜ Issues & Releases：[GitHub](https://github.com/Louis-15/antigravity-block-reference-interpreter)
