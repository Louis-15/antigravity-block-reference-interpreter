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
