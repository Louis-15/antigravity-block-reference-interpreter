/**
 * MCP 工具：`blockMakeRef` — 为单个无 `id::` 的块生成 ID 与精确补丁。
 *
 * 严格只读不写盘：返回 `uuid`、引用文本、`oldText` / `newText` 补丁以及 unified diff，
 * 由 AI 使用自带的编辑工具落盘。
 */

import { formatBlockRef } from '../../core/blockIdentity';
import { findDeepestBlockAtLine, parseMarkdown } from '../../core/blockParser';
import { describeIdInsertionReject } from '../../core/blockRefMessages';
import { t } from '../../core/i18n';
import { buildIdInsertionPlan } from '../../core/idInsertion';
import { buildInsertionDiff } from '../../core/idInsertionPatch';
import { getBlockTitle } from '../../core/render';
import {
	collectTakenUuidsAcrossGraphs,
	mcpText,
	type McpToolContext,
	type McpToolTextResult,
} from './common';

export interface BlockMakeRefInput {
	filePath: string;
	line: number;
	expectedFirstLine: string;
	kind?: 'inline' | 'embed';
	graphRoot?: string;
}

/** 执行 `blockMakeRef` 工具。 */
export async function runBlockMakeRef(
	ctx: McpToolContext,
	input: BlockMakeRefInput,
): Promise<McpToolTextResult> {
	if (!input.filePath || input.filePath.trim().length === 0) {
		return mcpText(
			t(
				'The filePath parameter is missing. Pass the note path, absolute or relative to the graph root.',
			),
		);
	}
	const expected = typeof input.expectedFirstLine === 'string' ? input.expectedFirstLine.trim() : '';
	if (expected.length === 0) {
		return mcpText(
			t(
				'The expectedFirstLine parameter is missing. Pass the target block first line so the tool can verify it.',
			),
		);
	}
	if (!Number.isFinite(input.line) || input.line < 1) {
		return mcpText(t('The line parameter must be a 1-based line number.'));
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
	const lineIndex = Math.trunc(input.line) - 1;
	if (lineIndex >= parsed.lines.length) {
		return mcpText(
			t('Line {0} is beyond the end of the file ({1} lines).', input.line, parsed.lines.length),
		);
	}

	const blockIndex = findDeepestBlockAtLine(parsed, lineIndex);
	if (blockIndex < 0) {
		return mcpText(
			t('Line {0} is not inside a block. Put the cursor inside the target block and retry.', input.line),
		);
	}
	const block = parsed.blocks[blockIndex];
	if (!block) {
		return mcpText(t('No block was found at line {0}.', input.line));
	}

	const actualFirstLine = parsed.lines[block.startLine] ?? '';
	const actualTitle = getBlockTitle(actualFirstLine).trim();
	if (expected !== actualTitle && expected !== actualFirstLine.trim()) {
		return mcpText(
			t(
				'Target mismatch at line {0}. Expected "{1}", but the block first line is "{2}". Re-read the file and retry with the exact first line.',
				block.startLine + 1,
				expected,
				actualTitle || actualFirstLine,
			),
		);
	}

	const kind = input.kind === 'embed' ? 'embed' : 'inline';
	const taken = collectTakenUuidsAcrossGraphs(ctx.graphs.getGraphs(), [parsed]);
	const plan = buildIdInsertionPlan(parsed, blockIndex, {
		isUuidTaken: (uuid) => taken.has(uuid),
		tabSize: ctx.config.tabSize,
		eol: '\n',
	});

	if (plan.kind === 'reject') {
		return mcpText(
			t('Cannot create a reference for this block.\n{0}', describeIdInsertionReject(plan.reason, plan.detail)),
		);
	}

	if (plan.kind === 'existing') {
		const valid = plan.ids.find((id) => id.validUuid);
		if (!valid) {
			const values = plan.ids.map((id) => id.value).join(', ');
			return mcpText(
				t(
					'This block already has an id::, but it is not a standard UUID: {0}. Fix the ID before referencing it.',
					values,
				),
			);
		}
		const warnings = [...new Set(plan.ids.flatMap((id) => id.warnings))];
		const lines = [
			t('File: {0}', target.displayPath),
			t('Target: line {0}, block "{1}"', block.startLine + 1, actualTitle || actualFirstLine),
			t('Existing ID: {0}', valid.value),
			t('Reference: {0}', formatBlockRef(valid.value, kind)),
		];
		if (warnings.length > 0) {
			lines.push(t('Warnings: {0}', warnings.join(', ')));
		}
		return mcpText(lines.join('\n'));
	}

	const diff = buildInsertionDiff(target.displayPath, parsed.lines, plan.line - 1, plan.propertyLine);
	const lines: string[] = [
		t('File: {0}', target.displayPath),
		t('Target: line {0}, block "{1}"', block.startLine + 1, actualTitle || actualFirstLine),
		t('New ID: {0}', plan.uuid),
		t('Reference: {0}', formatBlockRef(plan.uuid, kind)),
		t('Position: {0}', plan.position),
		t('Logseq compatible: {0}', plan.logseqCompatible ? t('yes') : t('no')),
		'',
		t('Patch (apply it with your own file editing tool; do not change anything else):'),
		'oldText:',
		'```markdown',
		plan.oldText,
		'```',
		'newText:',
		'```markdown',
		plan.newText,
		'```',
		'',
		t('Unified diff (fallback):'),
		'```diff',
		diff,
		'```',
	];

	if (plan.position === 'block-end') {
		lines.push(
			'',
			t(
				'Warning: this block starts with a code fence, so id:: is placed after the closing fence. Tine accepts this, but Logseq may not.',
			),
		);
	}

	return mcpText(lines.join('\n'));
}
