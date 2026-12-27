/**
 * MCP 工具公共辅助函数与上下文定义。
 *
 * 职责：
 * - 定义统一的 `McpToolContext` 与 `McpToolTextResult`；
 * - 提供 UUID 规范化、文本截断、全工作区 taken UUID 收集、跨图谱缺失 UUID 诊断等公共能力。
 */

import * as path from 'node:path';

import { t } from '../../core/i18n';
import type { ParsedFile } from '../../core/types';
import type { McpConfig } from '../config';
import type { FsIndexService } from '../fsIndexService';
import type { GraphManager } from '../graphManager';

/** MCP 工具默认单次输出字符上限（与原 VS Code 扩展保持一致）。 */
export const DEFAULT_MAX_OUTPUT_CHARS = 12000;

/** MCP 工具默认隐藏的属性键（与原 VS Code 扩展保持一致）。 */
export const DEFAULT_HIDE_PROPERTIES: readonly string[] = ['id', 'collapsed', 'logseq.order-list-type'];

/** MCP 工具默认反链面包屑深度。 */
export const DEFAULT_BACKLINK_PATH_DEPTH = 3;

/** MCP 工具共享执行上下文。 */
export interface McpToolContext {
	readonly config: McpConfig;
	readonly graphs: GraphManager;
}

/** MCP 工具标准文本返回格式。 */
export interface McpToolTextResult {
	[key: string]: unknown;
	content: Array<{ type: 'text'; text: string }>;
	isError?: boolean;
}

/** 构造成功的 MCP 文本结果。 */
export function mcpText(text: string): McpToolTextResult {
	return {
		content: [{ type: 'text', text }],
	};
}

/** 构造错误的 MCP 文本结果。 */
export function mcpError(text: string): McpToolTextResult {
	return {
		content: [{ type: 'text', text }],
		isError: true,
	};
}

/**
 * 规范化块 UUID：剥除首尾引号、空白与一层半角/全角双括号，并统一小写。
 */
export function normalizeUuid(input: string): string {
	let value = input.trim().replace(/^["'`]+|["'`]+$/g, '');
	if (value.startsWith('((') && value.endsWith('))')) {
		value = value.slice(2, -2);
	} else if (value.startsWith('（（') && value.endsWith('））')) {
		value = value.slice(2, -2);
	}
	return value.trim().toLowerCase();
}

/** 截断过长文本，并附带明确的截断提示。 */
export function truncateText(text: string, maxChars: number): string {
	if (text.length <= maxChars) {
		return text;
	}
	return `${text.slice(0, maxChars)}\n\n${t('(output exceeded the {0} character limit and was truncated)', maxChars)}`;
}

/**
 * 收集工作区全部已索引图谱（以及可选的当前实时解析文件）中已占用的 UUID 集合。
 *
 * 用于 `blockNewId` / `blockMakeRef` / `blockLink` 避免生成重复 UUID。
 */
export function collectTakenUuidsAcrossGraphs(
	graphs: readonly FsIndexService[],
	extraParsed: readonly ParsedFile[] = [],
): Set<string> {
	const taken = new Set<string>();
	for (const graph of graphs) {
		for (const filePath of graph.index.listFiles()) {
			const parsed = graph.index.getParsedFile(filePath);
			if (!parsed) {
				continue;
			}
			for (const uuid of parsed.blocksById.keys()) {
				taken.add(uuid);
			}
		}
	}
	for (const parsed of extraParsed) {
		for (const uuid of parsed.blocksById.keys()) {
			taken.add(uuid);
		}
	}
	return taken;
}

/**
 * 检测一个在当前图谱缺失的 UUID 是否存在于工作区的其他图谱中。
 *
 * 若命中，返回其他图谱的文件夹名列表，供 `blockNote` / `blockCheck` 给出跨库提示
 * （Tine 不会跨图谱渲染 `((uuid))`，严禁静默拿别库的块冒充有效引用）。
 */
export function findUuidInOtherGraphs(
	manager: GraphManager,
	currentGraphRoot: string,
	uuid: string,
): string[] {
	const hits: string[] = [];
	for (const graph of manager.getGraphs()) {
		if (graph.graphRoot === currentGraphRoot) {
			continue;
		}
		if (graph.index.lookupBlocks(uuid).length > 0) {
			hits.push(path.basename(graph.graphRoot));
		}
	}
	return hits;
}

/** `resolveScopedGraphsForMcp` 的返回结果。 */
export type ScopedGraphsResult = { graphs: FsIndexService[] } | { error: string };

/**
 * 为 `tagList` / `noteFind` 解析作用域图谱列表，规避纯图谱名在 `cwd` 位于另一图谱内时的误路由陷阱。
 *
 * 背景说明：
 * `GraphManager.ensureGraphs("VaultB")` 会先对 `"VaultB"` 调用 `path.resolve("VaultB")`
 * 再调用 `detectGraphRoot` 向上爬父目录；若当前 `process.cwd()` 恰好落在 `VaultA` 内，
 * 传纯图谱名 `"VaultB"` 会被错误路由到 `VaultA`。
 *
 * 路由策略：
 * 1. 先无参 `await manager.ensureGraphs()` 完成初始加载、共享发现文件与节流 roots 同步；
 * 2. 若未传 `graphRoot` → 直接返回全部已加载图谱；
 * 3. 若 `graphRoot` 为纯单段名称（不含 `/`、`\`、`:` 且不以 `.` 开头）→
 *    只在 `manager.getGraphs()` 中按 `path.basename` 大小写无关匹配（唯一命中 / 冲突报错 / 未找到报错）；
 * 4. 若 `graphRoot` 为路径或 `file://` URI → 调用 `await manager.ensureGraphs(trimmed)` 支持自动纳管。
 */
export async function resolveScopedGraphsForMcp(
	manager: GraphManager,
	graphRoot?: string,
): Promise<ScopedGraphsResult> {
	await manager.ensureGraphs();

	const trimmed = typeof graphRoot === 'string' ? graphRoot.trim() : '';
	if (!trimmed) {
		return { graphs: manager.getGraphs() };
	}

	const isPureName = !/[\\/:]/.test(trimmed) && !trimmed.startsWith('.');
	if (isPureName) {
		const loaded = manager.getGraphs();
		const targetLower = trimmed.toLowerCase();
		const matches = loaded.filter(
			(graph) => path.basename(graph.graphRoot).toLowerCase() === targetLower,
		);
		if (matches.length === 1) {
			return { graphs: matches };
		}
		if (matches.length > 1) {
			const list = matches.map((g) => `  - ${g.graphRoot}`).join('\n');
			return {
				error: t(
					'"{0}" matches notes in multiple graphs. Please pass `graphRoot` to disambiguate:\n{1}',
					trimmed,
					list,
				),
			};
		}
		if (loaded.length === 0) {
			return { error: t('No Tine graph is currently indexed.') };
		}
		return {
			error: t(
				'Graph root "{0}" is not loaded. Currently indexed graph roots:\n  - {1}',
				trimmed,
				loaded.map((g) => g.graphRoot).join('\n  - '),
			),
		};
	}

	// 路径或 file:// URI：允许未登记合法图谱自动纳管。
	const resolved = await manager.ensureGraphs(trimmed);
	if (resolved.length > 0) {
		return { graphs: resolved };
	}
	const loaded = manager.getGraphs();
	if (loaded.length === 0) {
		return {
			error: t('No Tine graph is currently indexed.'),
		};
	}
	return {
		error: t(
			'Graph root "{0}" is not loaded. Currently indexed graph roots:\n  - {1}',
			trimmed,
			loaded.map((g) => g.graphRoot).join('\n  - '),
		),
	};
}
