/**
 * MCP 工具：`tagList`。
 *
 * 一次调用返回每个图谱的两部分纯 Logseq 大纲：
 * 1. 受控标签大纲（含有效覆盖数与同名主题页状态）；
 * 2. 总入口与 `moc-tree.md` 已登记目录页大纲（供 `noteFind` 的 `inMoc` 直接使用）。
 * 可选 `includeIssues: true` 同时体检两份配置文件。
 */

import * as path from 'node:path';

import { t } from '../../core/i18n';
import { buildGraphDisplayNameMap, normalizeGraphKey } from '../../core/multiGraph';
import { buildGraphLinkSnapshot } from '../../core/noteLinks';
import { listTags } from '../../core/noteSearch';
import { renderTagList } from '../../core/noteSearchRender';
import { loadAssistantTrees } from '../assistantFiles';
import {
	mcpText,
	resolveScopedGraphsForMcp,
	truncateText,
	type McpToolContext,
	type McpToolTextResult,
} from './common';

export interface TagListInput {
	/** 可选：多图谱下限定单个图谱根目录或唯一图谱文件夹名。 */
	graphRoot?: string;
	/** 可选：是否同时体检 `tag-tree.md` 与 `moc-tree.md`，默认 false。 */
	includeIssues?: boolean;
	/** 可选：最多展示多少个标签，默认 200，夹取到 [1, 200]。 */
	limit?: number;
}

/**
 * 执行 `tagList` 工具。
 *
 * 边界说明：
 * - MCP Server 直接读磁盘，调用前先 `refreshStaleAll()` 确保外部改动即时生效；
 * - 业务错误/提示统一走 `mcpText(...)`（与本仓既有 8 个工具一致），避免宿主截断提示文本；
 * - 输出预算使用 `ctx.config.maxOutputChars`（默认 20000），多图谱按库数均分（保底 1000）。
 */
export async function runTagList(
	ctx: McpToolContext,
	input: TagListInput,
): Promise<McpToolTextResult> {
	const scoped = await resolveScopedGraphsForMcp(ctx.graphs, input.graphRoot);
	if ('error' in scoped) {
		return mcpText(scoped.error);
	}
	if (scoped.graphs.length === 0) {
		return mcpText(t('No Tine graph is currently indexed.'));
	}

	await ctx.graphs.refreshStaleAll();

	const limit = Math.max(1, Math.min(Math.trunc(input.limit ?? 200), 200));
	const includeIssues = input.includeIssues === true;
	const multi = scoped.graphs.length > 1;
	const displayNames = buildGraphDisplayNameMap(scoped.graphs.map((g) => g.graphRoot));
	const perGraphChars = Math.max(1000, Math.floor(ctx.config.maxOutputChars / scoped.graphs.length));
	const sections: string[] = [];

	for (const graph of scoped.graphs) {
		const { tagTree, mocTree } = loadAssistantTrees(graph.graphRoot);
		// buildGraphLinkSnapshot 内部已硬编码排除 outline-assistant/ 配置文件。
		const snapshot = buildGraphLinkSnapshot(graph.graphRoot, graph.index);
		const displayName =
			displayNames.get(normalizeGraphKey(graph.graphRoot)) ?? path.basename(graph.graphRoot);
		const data = listTags(displayName, snapshot, tagTree, mocTree, includeIssues);
		sections.push(
			renderTagList(data, {
				limit,
				includeIssues,
				showHeader: multi,
				maxChars: perGraphChars,
			}),
		);
	}

	const combined = sections.join('\n\n');
	return mcpText(truncateText(combined, ctx.config.maxOutputChars));
}
