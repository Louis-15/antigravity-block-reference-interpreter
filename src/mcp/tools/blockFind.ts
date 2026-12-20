/**
 * MCP 工具：`blockFind` — 搜索块、列标题或生成笔记目录（outline）。
 *
 * 三种用法：
 * 1. `outline: true` + `filePath`：输出笔记目录（每节带行范围与块引用数）；
 * 2. `filePath`（可选 `headingsOnly` / `headingLevel` / `query`）：列出单篇笔记的块或标题；
 * 3. `query`（不传 `filePath`）：默认联合检索工作区所有已索引图谱，多图谱结果带 `[图谱名]` 前缀。
 */

import { parseMarkdown } from '../../core/blockParser';
import { searchBlocks, type BlockSearchCandidate } from '../../core/blockSearch';
import { t } from '../../core/i18n';
import { buildNoteOutline, outlineWasCollapsed, renderOutline } from '../../core/noteOutline';
import {
	DEFAULT_BACKLINK_PATH_DEPTH,
	mcpText,
	type McpToolContext,
	type McpToolTextResult,
} from './common';

export interface BlockFindInput {
	query?: string;
	filePath?: string;
	limit?: number;
	includeContent?: boolean;
	headingsOnly?: boolean;
	headingLevel?: number;
	outline?: boolean;
	outlineDepth?: number;
	graphRoot?: string;
}

/** 执行 `blockFind` 工具。 */
export async function runBlockFind(
	ctx: McpToolContext,
	input: BlockFindInput,
): Promise<McpToolTextResult> {
	await ctx.graphs.ensureReady();

	// 1. 笔记目录模式（outline: true）。
	if (input.outline === true) {
		if (!input.filePath || input.filePath.trim().length === 0) {
			return mcpText(
				t(
					'outline mode needs a filePath: pass the note you want the outline of, for example `pages/some-note.md`.',
				),
			);
		}
		return buildOutlineResult(ctx, input);
	}

	const query = typeof input.query === 'string' ? input.query.trim() : '';
	const headingsOnly = input.headingsOnly === true;

	if (query.length === 0 && (!input.filePath || input.filePath.trim().length === 0)) {
		return mcpText(
			t(
				'The query parameter is missing. Pass a block title or a phrase from the block, or pass filePath (optionally with headingsOnly: true) to list blocks in one note.',
			),
		);
	}

	const limit = Math.max(1, Math.min(Math.floor(input.limit ?? 10), 200));
	const headingLevel =
		typeof input.headingLevel === 'number' && input.headingLevel >= 1
			? Math.min(Math.trunc(input.headingLevel), 6)
			: undefined;

	// 2. 限定单篇笔记搜索/列块。
	if (input.filePath && input.filePath.trim().length > 0) {
		const target = await ctx.graphs.resolveFileTarget(input.filePath, input.graphRoot);
		if ('error' in target) {
			return mcpText(target.error);
		}
		const content = await target.graph.readFileFresh(target.absolutePath);
		if (content === null) {
			return mcpText(t('Cannot read file: {0}', target.displayPath));
		}

		const candidates = searchBlocks(target.graph.index, {
			query,
			filePath: target.absolutePath,
			limit,
			includeContent: input.includeContent ?? false,
			headingsOnly,
			headingLevel,
			pathDepth: DEFAULT_BACKLINK_PATH_DEPTH,
		});
		return formatCandidates(
			ctx,
			candidates.map((c) => ({ candidate: c, graphRoot: target.graph.graphRoot })),
			query,
		);
	}

	// 3. 跨图谱联合搜索（传入未登记的合法 graphRoot 时自动纳管）。
	const graphs = await ctx.graphs.ensureGraphs(input.graphRoot);
	await ctx.graphs.refreshStaleAll();
	if (graphs.length === 0) {
		return mcpText('当前工作区未发现任何已索引的 Tine / Logseq 图谱。');
	}

	const merged: Array<{ candidate: BlockSearchCandidate; graphRoot: string }> = [];
	for (const graph of graphs) {
		const hits = searchBlocks(graph.index, {
			query,
			limit,
			includeContent: input.includeContent ?? false,
			headingsOnly,
			headingLevel,
			pathDepth: DEFAULT_BACKLINK_PATH_DEPTH,
		});
		for (const hit of hits) {
			merged.push({ candidate: hit, graphRoot: graph.graphRoot });
		}
	}

	// 按相关度得分降序排列后截断到 limit。
	merged.sort((a, b) => b.candidate.score - a.candidate.score);
	return formatCandidates(ctx, merged.slice(0, limit), query);
}

/** 渲染 `outline: true` 的笔记目录。 */
async function buildOutlineResult(
	ctx: McpToolContext,
	input: BlockFindInput,
): Promise<McpToolTextResult> {
	const target = await ctx.graphs.resolveFileTarget(input.filePath ?? '', input.graphRoot);
	if ('error' in target) {
		return mcpText(target.error);
	}
	const content = await target.graph.readFileFresh(target.absolutePath);
	if (content === null) {
		return mcpText(t('Cannot read file: {0}', target.displayPath));
	}

	const parsed = parseMarkdown(target.absolutePath, content, { tabSize: ctx.config.tabSize });
	const outlineOptions = {
		limit: input.limit ?? 200,
		maxLevel:
			typeof input.outlineDepth === 'number' && input.outlineDepth >= 1
				? Math.min(Math.trunc(input.outlineDepth), 6)
				: undefined,
	};
	const outline = buildNoteOutline(parsed, outlineOptions);

	const lines: string[] = [
		t('# Outline: {0}', target.displayPath),
		t('{0} lines, {1} block references in total.', parsed.lines.length, parsed.references.length),
		'',
		renderOutline(outline),
	];
	if (outlineWasCollapsed(parsed, outlineOptions)) {
		lines.push(
			'',
			t(
				'Some deep headings were collapsed. Pass a larger `outlineDepth` if you want to see deeper levels.',
			),
		);
	}
	return mcpText(lines.join('\n').trimEnd());
}

/** 格式化搜索候选列表。 */
function formatCandidates(
	ctx: McpToolContext,
	items: Array<{ candidate: BlockSearchCandidate; graphRoot: string }>,
	query: string,
): McpToolTextResult {
	if (items.length === 0) {
		return mcpText(
			query
				? t('No blocks matched "{0}".', query)
				: t('No matching blocks were found in this note.'),
		);
	}

	const lines: string[] = [t('Found {0} matching block(s):', items.length), ''];
	for (let i = 0; i < items.length; i++) {
		const { candidate, graphRoot } = items[i]!;
		const displayPath = ctx.graphs.formatDisplayPath(candidate.path, graphRoot);
		const idText = candidate.uuid
			? `id: \`${candidate.uuid}\``
			: candidate.invalidId
				? t('invalid id: {0}', candidate.invalidId)
				: t('no id:: yet');
		const breadcrumb = candidate.pathText ? ` [${candidate.pathText}]` : '';
		lines.push(
			`${i + 1}. ${displayPath}:${candidate.startLine + 1} (${idText})${breadcrumb}`,
		);
		lines.push(`   ${candidate.title || t('(empty block)')}`);
	}
	return mcpText(lines.join('\n'));
}
