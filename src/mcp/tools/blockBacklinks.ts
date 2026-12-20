/**
 * MCP 工具：`blockBacklinks` — 查询指定块 UUID 的反向链接。
 *
 * 默认联合检索工作区所有已索引图谱（传 `graphRoot` 可限定单库）。
 */

import * as path from 'node:path';

import { buildBacklinkReport, renderBacklinkReport } from '../../core/backlinkReport';
import { t } from '../../core/i18n';
import {
	DEFAULT_BACKLINK_PATH_DEPTH,
	mcpText,
	normalizeUuid,
	type McpToolContext,
	type McpToolTextResult,
} from './common';

export interface BlockBacklinksInput {
	blockId: string;
	limit?: number;
	graphRoot?: string;
}

/** 执行 `blockBacklinks` 工具。 */
export async function runBlockBacklinks(
	ctx: McpToolContext,
	input: BlockBacklinksInput,
): Promise<McpToolTextResult> {
	await ctx.graphs.ensureReady();

	const uuid = normalizeUuid(input.blockId ?? '');
	if (!uuid) {
		return mcpText(
			t(
				'The blockId parameter is missing. Pass the block UUID, for example `66c73a56-ddda-44d2-80dd-009e44406fd4`.',
			),
		);
	}

	const graphs = await ctx.graphs.ensureGraphs(input.graphRoot);
	await ctx.graphs.refreshStaleAll();
	if (graphs.length === 0) {
		return mcpText('当前工作区未发现任何已索引的 Tine / Logseq 图谱。');
	}

	const limit = Math.max(1, Math.min(input.limit ?? 50, 200));

	if (graphs.length === 1) {
		const graph = graphs[0]!;
		const report = buildBacklinkReport(graph.index, uuid, {
			maxPathDepth: DEFAULT_BACKLINK_PATH_DEPTH,
		});
		const text = renderBacklinkReport(report, {
			graphRoot: graph.graphRoot,
			maxItemsPerGroup: limit,
			maxTotalItems: limit,
			purpose: 'tool',
		});
		return mcpText(text);
	}

	// 多图谱联合查反链：汇总各图谱命中结果，无命中时返回标准空报告。
	const sections: string[] = [];
	let remaining = limit;
	for (const graph of graphs) {
		if (remaining <= 0) {
			break;
		}
		const report = buildBacklinkReport(graph.index, uuid, {
			maxPathDepth: DEFAULT_BACKLINK_PATH_DEPTH,
		});
		if (report.itemCount === 0) {
			continue;
		}
		const rendered = renderBacklinkReport(report, {
			graphRoot: graph.graphRoot,
			maxItemsPerGroup: remaining,
			maxTotalItems: remaining,
			purpose: 'tool',
		});
		sections.push(`### [${path.basename(graph.graphRoot)}]\n\n${rendered}`);
		remaining -= report.itemCount;
	}

	if (sections.length === 0) {
		const emptyReport = buildBacklinkReport(graphs[0]!.index, uuid, {
			maxPathDepth: DEFAULT_BACKLINK_PATH_DEPTH,
		});
		return mcpText(
			renderBacklinkReport(emptyReport, {
				graphRoot: graphs[0]!.graphRoot,
				maxItemsPerGroup: limit,
				maxTotalItems: limit,
				purpose: 'tool',
			}),
		);
	}

	return mcpText(sections.join('\n\n'));
}
