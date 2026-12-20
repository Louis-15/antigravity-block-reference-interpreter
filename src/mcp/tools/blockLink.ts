/**
 * MCP 工具：`blockLink` — 一次规划多个目标块补 `id::` + 落点引用补丁。
 *
 * 严格遵守两条红线：
 * 1. 只返回补丁，绝不写盘；
 * 2. 严禁跨图谱建立 `((uuid))` 引用（避坑清单 #6）：一旦检测到 `destination` 与任一
 *    `target` 属于不同图谱，立即拒绝并明确解释原因，防止 Tine 中出现死链。
 */

import * as path from 'node:path';

import { findDeepestBlockAtLine, parseMarkdown } from '../../core/blockParser';
import { describeIdInsertionReject } from '../../core/blockRefMessages';
import { t } from '../../core/i18n';
import { buildIdInsertionPlan } from '../../core/idInsertion';
import { buildRefBlockPlan, type RefTargetEntry } from '../../core/refPlan';
import { getBlockTitle } from '../../core/render';
import type { ParsedFile } from '../../core/types';
import {
	collectTakenUuidsAcrossGraphs,
	mcpText,
	type McpToolContext,
	type McpToolTextResult,
} from './common';

export interface BlockLinkTargetInput {
	filePath?: string;
	line: number;
	expectedFirstLine: string;
	label?: string;
	kind?: 'inline' | 'embed';
}

export interface BlockLinkDestinationInput {
	filePath: string;
	line: number;
	expectedFirstLine: string;
	position?: 'child' | 'sibling';
}

export interface BlockLinkInput {
	filePath?: string;
	destination: BlockLinkDestinationInput;
	targets: BlockLinkTargetInput[];
	graphRoot?: string;
}

interface LoadedFile {
	graphRoot: string;
	absolutePath: string;
	displayPath: string;
	parsed: ParsedFile;
}

interface PendingPatch {
	displayPath: string;
	title: string;
	oldText: string;
	newText: string;
}

/** 执行 `blockLink` 工具。 */
export async function runBlockLink(
	ctx: McpToolContext,
	input: BlockLinkInput,
): Promise<McpToolTextResult> {
	if (!Array.isArray(input.targets) || input.targets.length === 0) {
		return mcpText(
			t('The targets parameter is missing. Pass at least one block to reference.'),
		);
	}
	const destination = input.destination;
	if (!destination?.filePath || !destination.expectedFirstLine || !destination.line) {
		return mcpText(
			t(
				'The destination parameter is incomplete. Pass filePath, line and expectedFirstLine for the block that should hold the references.',
			),
		);
	}

	const cache = new Map<string, LoadedFile>();
	const load = async (rawPath: string): Promise<LoadedFile | string> => {
		const target = await ctx.graphs.resolveFileTarget(rawPath, input.graphRoot);
		if ('error' in target) {
			return target.error;
		}
		const cached = cache.get(target.absolutePath);
		if (cached) {
			return cached;
		}
		const content = await target.graph.readFileFresh(target.absolutePath);
		if (content === null) {
			return t(
				'Cannot read file: {0}\nCheck that the path is correct. The graph root is: {1}',
				target.absolutePath,
				target.graph.graphRoot,
			);
		}
		const loaded: LoadedFile = {
			graphRoot: target.graph.graphRoot,
			absolutePath: target.absolutePath,
			displayPath: target.displayPath,
			parsed: parseMarkdown(target.absolutePath, content, { tabSize: ctx.config.tabSize }),
		};
		cache.set(target.absolutePath, loaded);
		return loaded;
	};

	const destFile = await load(destination.filePath);
	if (typeof destFile === 'string') {
		return mcpText(destFile);
	}

	const destLineIndex = Math.trunc(destination.line) - 1;
	const destBlockIndex = findDeepestBlockAtLine(destFile.parsed, destLineIndex);
	if (destBlockIndex < 0) {
		return mcpText(t('No block was found at destination line {0}.', destination.line));
	}
	const destBlock = destFile.parsed.blocks[destBlockIndex]!;
	const destActualFirst = destFile.parsed.lines[destBlock.startLine] ?? '';
	const destActualTitle = getBlockTitle(destActualFirst).trim();
	const destExpected = destination.expectedFirstLine.trim();
	if (destExpected !== destActualTitle && destExpected !== destActualFirst.trim()) {
		return mcpText(
			t(
				'Destination mismatch at line {0}. Expected "{1}", but found "{2}".',
				destBlock.startLine + 1,
				destExpected,
				destActualTitle || destActualFirst,
			),
		);
	}

	const taken = collectTakenUuidsAcrossGraphs(ctx.graphs.getGraphs(), [destFile.parsed]);
	const idPatches: PendingPatch[] = [];
	const refEntries: RefTargetEntry[] = [];

	for (let i = 0; i < input.targets.length; i++) {
		const item = input.targets[i]!;
		const rawPath = item.filePath ?? input.filePath;
		if (!rawPath || rawPath.trim().length === 0) {
			return mcpText(t('Target #{0} is missing filePath.', i + 1));
		}
		const targetFile = await load(rawPath);
		if (typeof targetFile === 'string') {
			return mcpText(targetFile);
		}

		// 跨图谱写入拦截：Tine/Logseq 的 ((uuid)) 仅在同一图谱内生效。
		if (targetFile.graphRoot !== destFile.graphRoot) {
			return mcpText(
				`拒绝跨图谱建立块引用：落点文件位于图谱 [${path.basename(destFile.graphRoot)}]（${destFile.displayPath}），` +
					`但目标 #${i + 1} 位于另一图谱 [${path.basename(targetFile.graphRoot)}]（${targetFile.displayPath}）。` +
					'Tine / Logseq 的 ((uuid)) 仅在同一图谱内生效，跨库引用会产生死链。请改用同一图谱内的目标块，或直接摘录内容。',
			);
		}

		const lineIndex = Math.trunc(item.line) - 1;
		const blockIndex = findDeepestBlockAtLine(targetFile.parsed, lineIndex);
		if (blockIndex < 0) {
			return mcpText(t('Target #{0}: no block found at line {1}.', i + 1, item.line));
		}
		const block = targetFile.parsed.blocks[blockIndex]!;
		const actualFirst = targetFile.parsed.lines[block.startLine] ?? '';
		const actualTitle = getBlockTitle(actualFirst).trim();
		const expected = item.expectedFirstLine.trim();
		if (expected !== actualTitle && expected !== actualFirst.trim()) {
			return mcpText(
				t(
					'Target #{0} mismatch at line {1}. Expected "{2}", but found "{3}".',
					i + 1,
					block.startLine + 1,
					expected,
					actualTitle || actualFirst,
				),
			);
		}

		const plan = buildIdInsertionPlan(targetFile.parsed, blockIndex, {
			isUuidTaken: (uuid) => taken.has(uuid),
			tabSize: ctx.config.tabSize,
			eol: '\n',
		});
		if (plan.kind === 'reject') {
			return mcpText(
				`Target #${i + 1} (${targetFile.displayPath}:${block.startLine + 1}): ${describeIdInsertionReject(plan.reason, plan.detail)}`,
			);
		}

		let targetUuid: string;
		if (plan.kind === 'existing') {
			const valid = plan.ids.find((id) => id.validUuid);
			if (!valid) {
				return mcpText(
					t(
						'This block already has an id::, but it is not a standard UUID: {0}. Fix the ID before referencing it.',
						plan.ids.map((id) => id.value).join(', '),
					),
				);
			}
			targetUuid = valid.value;
		} else {
			targetUuid = plan.uuid;
			taken.add(plan.uuid);
			idPatches.push({
				displayPath: targetFile.displayPath,
				title: `${targetFile.displayPath}:${block.startLine + 1} (add id:: ${plan.uuid})`,
				oldText: plan.oldText,
				newText: plan.newText,
			});
		}

		refEntries.push({
			uuid: targetUuid,
			label: item.label,
			kind: item.kind === 'embed' ? 'embed' : 'inline',
		});
	}

	const refPlan = buildRefBlockPlan(
		destFile.parsed,
		destBlockIndex,
		refEntries,
		destination.position === 'sibling' ? 'sibling' : 'child',
	);
	if ('reason' in refPlan) {
		return mcpText(`无法在落点生成引用补丁：${refPlan.reason}${refPlan.detail ? ` (${refPlan.detail})` : ''}`);
	}

	const lines: string[] = [
		t(
			'Planned {0} target(s): {1} id:: patch(es) + 1 destination reference patch. No file was modified.',
			refEntries.length,
			idPatches.length,
		),
		'',
	];

	for (const patch of idPatches) {
		lines.push(
			`### Patch: ${patch.title}`,
			'oldText:',
			'```markdown',
			patch.oldText,
			'```',
			'newText:',
			'```markdown',
			patch.newText,
			'```',
			'',
		);
	}

	lines.push(
		`### Destination patch: ${destFile.displayPath}:${destBlock.startLine + 1}`,
		'oldText:',
		'```markdown',
		refPlan.oldText,
		'```',
		'newText:',
		'```markdown',
		refPlan.newText,
		'```',
	);

	return mcpText(lines.join('\n').trimEnd());
}
