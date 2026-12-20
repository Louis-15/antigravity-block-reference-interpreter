/**
 * MCP 工具：`blockNote` — 读取整篇笔记并按模式展开块引用。
 *
 * 模式：`summary` / `expand`（默认）/ `list` / `both`。
 * 多图谱红线：展开或列出某篇笔记的引用时，严格只以该笔记所属图谱的索引为准；
 * 若某 UUID 在本图谱缺失但存在于另一图谱，仅附加提示说明 Tine 不会跨库渲染。
 */

import { parseMarkdown } from '../../core/blockParser';
import { buildExpandedNoteWithBudget } from '../../core/expandNote';
import { t } from '../../core/i18n';
import { getBlockTitle, measureSubtree } from '../../core/render';
import { resolveBlock } from '../../core/resolve';
import {
	DEFAULT_HIDE_PROPERTIES,
	DEFAULT_MAX_OUTPUT_CHARS,
	findUuidInOtherGraphs,
	mcpText,
	truncateText,
	type McpToolContext,
	type McpToolTextResult,
} from './common';

export interface BlockNoteInput {
	filePath: string;
	mode?: 'summary' | 'expand' | 'list' | 'both';
	includeChildren?: boolean;
	maxDepth?: number;
	graphRoot?: string;
}

const TAIL_RESERVE_MARGIN = 600;

/** 生成引用清单中单条引用的可读描述。 */
function describeReference(
	ctx: McpToolContext,
	graphRoot: string,
	uuid: string,
	detailed = false,
): string {
	const graph = ctx.graphs.getGraphs(graphRoot)[0];
	const candidates = graph ? graph.index.lookupBlocks(uuid) : [];
	if (candidates.length === 0) {
		const otherGraphs = findUuidInOtherGraphs(ctx.graphs, graphRoot, uuid);
		const base = t('⚠ The target block does not exist (it may have been deleted)');
		if (otherGraphs.length > 0) {
			return `${base}（提示：该 UUID 位于另一图谱 [${otherGraphs.join(', ')}]，Tine 不会跨库渲染）`;
		}
		return base;
	}
	const first = candidates[0];
	if (!first) {
		return t('(block data missing)');
	}
	const block = first.parsed.blocks[first.blockIndex];
	const title = block ? getBlockTitle(block.ownLines[0] ?? '') : '';
	const suffix =
		candidates.length > 1 ? t(' ({0} more duplicate definitions)', candidates.length - 1) : '';

	if (!detailed || !block) {
		return `→ ${title}${suffix}`;
	}
	const size = measureSubtree(first.parsed, first.blockIndex);
	const meta = t('({0} child blocks, {1} chars)', block.children.length, size.chars);
	return `→ ${title} ${meta}${suffix}`;
}

/** 执行 `blockNote` 工具。 */
export async function runBlockNote(
	ctx: McpToolContext,
	input: BlockNoteInput,
): Promise<McpToolTextResult> {
	if (!input.filePath || input.filePath.trim().length === 0) {
		return mcpText(
			t(
				'The filePath parameter is missing. Pass the absolute path of the note, or a path relative to the graph root, for example `pages/some-note.md`.',
			),
		);
	}

	const target = await ctx.graphs.resolveFileTarget(input.filePath, input.graphRoot);
	if ('error' in target) {
		return mcpText(target.error);
	}

	const content = await target.graph.readFileFresh(target.absolutePath);
	if (content === null) {
		return mcpText(
			t('Cannot read file: {0}\n', target.absolutePath) +
				t('Check that the path is correct. The graph root is: {0}', target.graph.graphRoot),
		);
	}

	const parsed = parseMarkdown(target.absolutePath, content, { tabSize: ctx.config.tabSize });
	const mode = input.mode ?? 'expand';
	const referenceCount = parsed.references.length;

	if (mode === 'summary') {
		const parts: string[] = [
			t('# Note: {0}', target.displayPath),
			t('{0} source lines, {1} block references in total.', parsed.lines.length, referenceCount),
		];
		if (referenceCount === 0) {
			parts.push(t('This note contains no block references.'));
			return mcpText(parts.join('\n\n'));
		}
		parts.push(
			t(
				'Every reference is listed below with its target block first line and size. To read any of them in full, call `blockRef` with the UUID — or read a section directly with `blockRef` (filePath + startLine + endLine).',
			),
		);
		const lines = parsed.references.map((hit) =>
			t(
				'- line {0} `{1}` {2}',
				hit.line + 1,
				hit.uuid,
				describeReference(ctx, target.graph.graphRoot, hit.uuid, true),
			),
		);
		parts.push(t('## Block reference summary\n\n{0}', lines.join('\n')));

		const body = parts.join('\n\n');
		const cap = DEFAULT_MAX_OUTPUT_CHARS + TAIL_RESERVE_MARGIN;
		if (body.length <= cap) {
			return mcpText(body);
		}
		const kept = body.slice(0, cap);
		const lastBreak = kept.lastIndexOf('\n');
		const clipped = lastBreak > 0 ? kept.slice(0, lastBreak) : kept;
		const shown = clipped.split('\n').filter((line) => line.startsWith('- line ')).length;
		return mcpText(
			clipped +
				'\n\n' +
				t(
					'⚠ {0} of {1} references are shown; the rest was cut by the output limit. Call `blockNote` with `mode: "list"` for the complete list, or read sections with `blockRef` (filePath + startLine + endLine).',
					shown,
					referenceCount,
				),
		);
	}

	const autoListThreshold = 8;
	const shouldList =
		mode === 'list' || mode === 'both' || (mode === 'expand' && referenceCount > autoListThreshold);

	const parts: string[] = [
		t('# Note: {0}', target.displayPath),
		t('{0} source lines, {1} block references in total.', parsed.lines.length, referenceCount),
	];

	if (shouldList) {
		const listLines = parsed.references.map((hit) =>
			t(
				'- line {0} `{1}` {2}',
				hit.line + 1,
				hit.uuid,
				describeReference(ctx, target.graph.graphRoot, hit.uuid, false),
			),
		);
		parts.push(
			listLines.length > 0
				? t('## Block reference list\n\n{0}', listLines.join('\n'))
				: t('## Block reference list\n\n(this file has no block references)'),
		);
	}

	let expandedInfo = '';
	if (mode === 'expand' || mode === 'both') {
		const usedByHead = parts.join('\n\n').length + 200;
		const remainingBudget = Math.max(DEFAULT_MAX_OUTPUT_CHARS - usedByHead - TAIL_RESERVE_MARGIN, 2000);
		const maxDepth = input.maxDepth ?? ctx.config.maxDepth;

		const result = buildExpandedNoteWithBudget(
			{ lines: parsed.lines, references: parsed.references },
			{
				includeHeader: false,
				fileName: target.displayPath,
				maxChars: remainingBudget,
				resolve: (uuid) => {
					const resolved = resolveBlock(target.graph.index, uuid, {
						includeChildren: input.includeChildren ?? true,
						maxDepth,
						maxChars: Math.min(remainingBudget, 8000),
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

		parts.push(t('## Expanded content\n\n{0}', result.text));
		expandedInfo =
			result.skipped.length > 0
				? t(
						'Expanded {0} references; {1} more were not expanded because of the output budget. ',
						result.expandedCount,
						result.skipped.length,
					) +
					t(
						'The full list is in the block reference list above; read them by UUID with blockRef when needed.',
					)
				: t('All {0} references were expanded.', result.expandedCount);
	}

	if (expandedInfo) {
		parts.splice(2, 0, expandedInfo);
	}

	return mcpText(truncateText(parts.join('\n\n'), DEFAULT_MAX_OUTPUT_CHARS + TAIL_RESERVE_MARGIN));
}
