/**
 * MCP 工具：`blockRef` — 按 UUID 或行范围读取笔记块内容。
 *
 * 两条路径：
 * 1. 按 `blockIds`：跨图谱联合检索，默认扫描工作区全部已索引图谱（传 `graphRoot` 可限定单库）；
 * 2. 按 `filePath` + `startLine`/`endLine`：直读磁盘精读一节，仅以该笔记所属图谱索引展开引用。
 */

import * as path from 'node:path';

import { parseMarkdown } from '../../core/blockParser';
import { buildExpandedNoteWithBudget } from '../../core/expandNote';
import { t } from '../../core/i18n';
import { sliceLines } from '../../core/lineSlice';
import { resolveBlock, resolveBlocks } from '../../core/resolve';
import {
	DEFAULT_HIDE_PROPERTIES,
	DEFAULT_MAX_OUTPUT_CHARS,
	findUuidInOtherGraphs,
	mcpText,
	normalizeUuid,
	truncateText,
	type McpToolContext,
	type McpToolTextResult,
} from './common';

export interface BlockRefInput {
	blockIds?: string[];
	filePath?: string;
	startLine?: number;
	endLine?: number;
	includeChildren?: boolean;
	compact?: boolean;
	maxDepth?: number;
	graphRoot?: string;
}

/** 执行 `blockRef` 工具。 */
export async function runBlockRef(
	ctx: McpToolContext,
	input: BlockRefInput,
): Promise<McpToolTextResult> {
	await ctx.graphs.ensureReady();

	// 路径 A：按行范围精读单篇笔记的一节。
	if (input.filePath && input.startLine !== undefined) {
		return readByLineRange(ctx, input);
	}

	// 路径 B：按 UUID 联合查询块内容。
	const rawIds = Array.isArray(input.blockIds) ? input.blockIds : [];
	const uuids = [...new Set(rawIds.map(normalizeUuid).filter((id) => id.length > 0))];
	if (uuids.length === 0) {
		return mcpText(
			t(
				'No valid block UUID received. Pass an ID such as `66c73a56-ddda-44d2-80dd-009e44406fd4`, or pass filePath + startLine to read a line range.',
			),
		);
	}
	if (uuids.length > 20) {
		return mcpText(
			t('At most 20 UUIDs per call; received {0}. Please split into several calls.', uuids.length),
		);
	}

	const graphs = await ctx.graphs.ensureGraphs(input.graphRoot);
	await ctx.graphs.refreshStaleAll();
	if (graphs.length === 0) {
		return mcpText('当前工作区未发现任何已索引的 Tine / Logseq 图谱。');
	}

	const multiGraph = graphs.length > 1;
	const maxDepth = input.maxDepth ?? ctx.config.maxDepth;

	// 单图谱直接走原版 resolveBlocks，保持输出 100% 一致。
	if (!multiGraph) {
		const index = graphs[0]!.index;
		const results = resolveBlocks(index, uuids, {
			includeChildren: input.includeChildren ?? true,
			compact: input.compact ?? false,
			maxDepth,
			maxChars: DEFAULT_MAX_OUTPUT_CHARS,
			hideProperties: [...DEFAULT_HIDE_PROPERTIES],
		});
		return formatBlockResults(uuids.length, results);
	}

	// 多图谱联合查询：每个 UUID 在所有图谱中查找，命中结果带 `[图谱名]` 来源标注。
	const sections: string[] = [];
	const missing: string[] = [];
	const ambiguous: string[] = [];
	let truncated = false;

	for (const uuid of uuids) {
		const matchedGraphs = graphs.filter((g) => g.index.lookupBlocks(uuid).length > 0);
		if (matchedGraphs.length === 0) {
			missing.push(uuid);
			sections.push(`<!-- ((${uuid})) 未在任何已索引图谱中找到 -->`);
			continue;
		}
		if (matchedGraphs.length > 1) {
			ambiguous.push(uuid);
		}
		for (const graph of matchedGraphs) {
			const res = resolveBlock(graph.index, uuid, {
				includeChildren: input.includeChildren ?? true,
				compact: input.compact ?? false,
				maxDepth,
				maxChars: DEFAULT_MAX_OUTPUT_CHARS,
				hideProperties: [...DEFAULT_HIDE_PROPERTIES],
			});
			if (res.duplicateCount > 0 && !ambiguous.includes(uuid)) {
				ambiguous.push(uuid);
			}
			if (res.truncated) {
				truncated = true;
			}
			sections.push(`[${path.basename(graph.graphRoot)}]\n${res.text}`);
		}
	}

	const summary: string[] = [t('Read {0} blocks.', uuids.length)];
	if (missing.length > 0) {
		summary.push(
			t(
				'{0} of them were not found: {1}. These references may be stale.',
				missing.length,
				missing.join(', '),
			),
		);
	}
	if (ambiguous.length > 0) {
		summary.push(
			t(
				'{0} of them have duplicate definitions: {1}. All candidates are listed.',
				ambiguous.length,
				ambiguous.join(', '),
			),
		);
	}
	if (truncated) {
		summary.push(
			t(
				'Part of the output was truncated to fit the character budget. For the full content, use a smaller batch or compact mode.',
			),
		);
	}

	return mcpText(truncateText([...summary, '', ...sections].join('\n\n'), DEFAULT_MAX_OUTPUT_CHARS + 600));
}

function formatBlockResults(
	count: number,
	results: ReturnType<typeof resolveBlocks>,
): McpToolTextResult {
	const sections = results.map((r) => r.text);
	const missing = results.filter((r) => r.notFound).map((r) => r.uuid);
	const ambiguous = results.filter((r) => r.duplicateCount > 0).map((r) => r.uuid);

	const summary: string[] = [t('Read {0} blocks.', count)];
	if (missing.length > 0) {
		summary.push(
			t(
				'{0} of them were not found: {1}. These references may be stale.',
				missing.length,
				missing.join(', '),
			),
		);
	}
	if (ambiguous.length > 0) {
		summary.push(
			t(
				'{0} of them have duplicate definitions: {1}. All candidates are listed.',
				ambiguous.length,
				ambiguous.join(', '),
			),
		);
	}
	if (results.some((r) => r.truncated)) {
		summary.push(
			t(
				'Part of the output was truncated to fit the character budget. For the full content, use a smaller batch or compact mode.',
			),
		);
	}

	return mcpText([...summary, '', ...sections].join('\n\n'));
}

/** 按行范围直读磁盘，并仅以当前笔记所属图谱索引展开引用。 */
async function readByLineRange(
	ctx: McpToolContext,
	input: BlockRefInput,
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
	const startLine = Math.max(0, (input.startLine ?? 1) - 1);
	const requestedEnd = input.endLine !== undefined ? Math.max(0, input.endLine - 1) : undefined;

	if (startLine >= parsed.lines.length) {
		return mcpText(
			t(
				'The requested start line ({0}) is outside this note; it has {1} lines.',
				startLine + 1,
				parsed.lines.length,
			),
		);
	}

	const endLine = requestedEnd ?? Math.max(0, parsed.lines.length - 1);
	const slice = sliceLines(parsed, startLine, endLine);
	if (slice.lines.length === 0) {
		return mcpText(
			t(
				'The requested range ({0}–{1}) is outside this note; it has {2} lines.',
				startLine + 1,
				endLine + 1,
				parsed.lines.length,
			),
		);
	}

	const maxDepth = input.maxDepth ?? ctx.config.maxDepth;
	const expandResult = buildExpandedNoteWithBudget(
		{ lines: slice.lines, references: slice.references },
		{
			includeHeader: false,
			maxChars: DEFAULT_MAX_OUTPUT_CHARS,
			resolve: (uuid) => {
				const resolved = resolveBlock(target.graph.index, uuid, {
					includeChildren: input.includeChildren ?? true,
					maxDepth,
					maxChars: Math.min(DEFAULT_MAX_OUTPUT_CHARS, 8000),
					hideProperties: [...DEFAULT_HIDE_PROPERTIES],
				});
				if (resolved.notFound) {
					const otherGraphs = findUuidInOtherGraphs(ctx.graphs, target.graph.graphRoot, uuid);
					if (otherGraphs.length > 0) {
						return `${resolved.text}\n（提示：该 UUID 位于另一图谱 [${otherGraphs.join(', ')}]，Tine 不会跨库渲染）`;
					}
				}
				return resolved.text;
			},
		},
	);

	const header = t(
		'{0} lines {1}–{2} ({3} lines){4}\n{5} block references in this range; expanded {6}.',
		target.displayPath,
		slice.startLine + 1,
		slice.endLine + 1,
		slice.lines.length,
		slice.expanded ? t(', widened to whole blocks') : '',
		slice.references.length,
		expandResult.expandedCount,
	);

	const parts = [header, '', expandResult.text];
	if (expandResult.skipped.length > 0) {
		parts.push(
			'',
			t(
				'Some references were not expanded because of the output budget. Call blockRef with their UUIDs, or narrow the range.',
			),
		);
	}

	return mcpText(truncateText(parts.join('\n'), DEFAULT_MAX_OUTPUT_CHARS + 600));
}
