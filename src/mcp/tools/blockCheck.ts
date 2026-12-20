/**
 * MCP 工具：`blockCheck` — 审计单篇笔记的块 ID 与块引用。
 *
 * 多图谱红线：严格只以当前笔记所属图谱的索引为准；
 * 若某悬空引用对应的 UUID 存在于工作区另一图谱，在错误条后附带说明，
 * 提醒用户/AI Tine 不会跨库渲染。
 */

import { parseMarkdown } from '../../core/blockParser';
import { t } from '../../core/i18n';
import { auditReferences, type RefAuditIssue } from '../../core/refAudit';
import {
	findUuidInOtherGraphs,
	mcpText,
	normalizeUuid,
	type McpToolContext,
	type McpToolTextResult,
} from './common';

export interface BlockCheckInput {
	filePath: string;
	blockIds?: string[];
	graphRoot?: string;
}

/** 渲染审计问题列表。 */
function renderIssues(
	ctx: McpToolContext,
	graphRoot: string,
	title: string,
	issues: RefAuditIssue[],
): string[] {
	if (issues.length === 0) {
		return [];
	}

	const sorted = [...issues].sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
	const lines = [title];
	for (const issue of sorted) {
		const location =
			issue.path && issue.path.length > 0
				? `${ctx.graphs.formatDisplayPath(issue.path, graphRoot)}:${(issue.line ?? 0) + 1}`
				: issue.line !== undefined
					? `${(issue.line ?? 0) + 1}`
					: '';
		let extra = '';
		if (issue.code === 'dangling-reference' && issue.uuid) {
			const otherGraphs = findUuidInOtherGraphs(ctx.graphs, graphRoot, issue.uuid);
			if (otherGraphs.length > 0) {
				extra = `（提示：该 UUID 位于另一图谱 [${otherGraphs.join(', ')}]，Tine 不会跨库渲染）`;
			}
		}
		lines.push(`- ${location ? `${location} ` : ''}[${issue.code}] ${issue.message}${extra}`);
	}
	lines.push('');
	return lines;
}

/** 执行 `blockCheck` 工具。 */
export async function runBlockCheck(
	ctx: McpToolContext,
	input: BlockCheckInput,
): Promise<McpToolTextResult> {
	if (!input.filePath || input.filePath.trim().length === 0) {
		return mcpText(
			t(
				'The filePath parameter is missing. Pass the note path, absolute or relative to the graph root.',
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
			t(
				'Cannot read file: {0}\nCheck that the path is correct. The graph root is: {1}',
				target.absolutePath,
				target.graph.graphRoot,
			),
		);
	}

	const parsed = parseMarkdown(target.absolutePath, content, { tabSize: ctx.config.tabSize });
	const blockIds = Array.isArray(input.blockIds)
		? input.blockIds.map((v) => normalizeUuid(v)).filter((v) => v.length > 0)
		: undefined;

	const result = auditReferences(parsed, target.graph.index, {
		blockIds,
		tabSize: ctx.config.tabSize,
	});

	const header = result.ok
		? t('Audit of {0}: OK', target.displayPath)
		: t(
				'Audit of {0}: {1} error(s), {2} warning(s)',
				target.displayPath,
				result.errors.length,
				result.warnings.length,
			);

	const lines: string[] = [header, ''];
	lines.push(...renderIssues(ctx, target.graph.graphRoot, t('Errors:'), result.errors));
	lines.push(...renderIssues(ctx, target.graph.graphRoot, t('Warnings:'), result.warnings));
	lines.push(
		t(
			'Summary: {0} reference(s), {1} block ID(s), {2} malformed reference(s).',
			result.referenceCount,
			result.idCount,
			result.malformedCount,
		),
	);

	return mcpText(lines.join('\n').trimEnd());
}
