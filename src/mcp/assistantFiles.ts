/**
 * MCP 侧读取图谱配置目录 `<graphRoot>/outline-assistant/` 下的 `tag-tree.md` 与 `moc-tree.md`。
 *
 * 与 VS Code 版 `src/vscode/assistantFiles.ts` 的差异：
 * - MCP Server 为独立 Stdio 进程，直接读取磁盘上的已保存文件（无编辑器内存未保存文档）；
 * - 两个文件均为可选：缺失或不可读时静默返回 `undefined`，绝不抛错中断查询；
 * - 读取 UTF-8 时顺手剥除可选 BOM（`\uFEFF`），避免 Windows 记事本等工具保存的文件导致首行匹配失败；
 * - 解析选项严格与 VS Code 版对齐：
 *   - `tag-tree.md`：`{ stripHashPrefix: true, filePath }`
 *   - `moc-tree.md`：`{ stripHashPrefix: false, filePath, inferSingleRootAsIndex: true }`
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import { ASSISTANT_DIR_NAME } from '../core/noteSignals';
import { parseOutlineListTree, type OutlineListTree } from '../core/outlineListTree';

/** 单个配置大纲文件名。 */
export type AssistantOutlineFileName = 'tag-tree.md' | 'moc-tree.md';

/** 图谱的两份配置大纲树。 */
export interface GraphAssistantTrees {
	tagTree?: OutlineListTree;
	mocTree?: OutlineListTree;
}

/** 剥除文本开头的 UTF-8 BOM（`\uFEFF`）。 */
function stripUtf8Bom(text: string): string {
	return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/**
 * 直读 `<graphRoot>/outline-assistant/<fileName>` 文本内容。
 *
 * - 文件不存在（`ENOENT`）时静默返回 `undefined`；
 * - 其他读取异常仅向 `stderr` 记录诊断日志（严禁 `console.log`），并返回 `undefined` 降级。
 */
export function readAssistantOutlineFile(
	graphRoot: string,
	fileName: AssistantOutlineFileName,
): string | undefined {
	const filePath = path.join(graphRoot, ASSISTANT_DIR_NAME, fileName);
	try {
		const raw = fs.readFileSync(filePath, 'utf8');
		return stripUtf8Bom(raw);
	} catch (error) {
		const code = (error as NodeJS.ErrnoException)?.code;
		if (code !== 'ENOENT') {
			console.error(
				`[tine-block-ref] 读取配置文件失败 (${filePath})，将按未配置降级:`,
				error instanceof Error ? error.message : String(error),
			);
		}
		return undefined;
	}
}

/**
 * 按需加载并解析某个图谱的 `tag-tree.md` 与 `moc-tree.md`。
 */
export function loadAssistantTrees(graphRoot: string): GraphAssistantTrees {
	const tagFilePath = path.join(graphRoot, ASSISTANT_DIR_NAME, 'tag-tree.md');
	const mocFilePath = path.join(graphRoot, ASSISTANT_DIR_NAME, 'moc-tree.md');

	const tagRaw = readAssistantOutlineFile(graphRoot, 'tag-tree.md');
	const mocRaw = readAssistantOutlineFile(graphRoot, 'moc-tree.md');

	return {
		tagTree:
			tagRaw !== undefined
				? parseOutlineListTree(tagRaw, {
						stripHashPrefix: true,
						filePath: tagFilePath,
					})
				: undefined,
		mocTree:
			mocRaw !== undefined
				? parseOutlineListTree(mocRaw, {
						stripHashPrefix: false,
						filePath: mocFilePath,
						inferSingleRootAsIndex: true,
					})
				: undefined,
	};
}
