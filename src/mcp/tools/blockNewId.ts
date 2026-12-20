/**
 * MCP 工具：`blockNewId` — 生成 1~20 个唯一 UUID v4 及 `id::` 行与引用模板。
 *
 * 纯只读，不修改任何文件；校验范围覆盖工作区所有已索引图谱，避免跨库碰撞。
 */

import {
	formatBlockRef,
	formatIdPropertyLine,
	generateBlockUuid,
} from '../../core/blockIdentity';
import { t } from '../../core/i18n';
import {
	collectTakenUuidsAcrossGraphs,
	mcpText,
	type McpToolContext,
	type McpToolTextResult,
} from './common';

export interface BlockNewIdInput {
	count?: number;
	labels?: string[];
	graphRoot?: string;
}

/** 执行 `blockNewId` 工具。 */
export async function runBlockNewId(
	ctx: McpToolContext,
	input: BlockNewIdInput,
): Promise<McpToolTextResult> {
	const rawCount = input.count ?? 1;
	const count = Math.max(1, Math.min(Math.floor(rawCount), 20));
	const labels = Array.isArray(input.labels) ? input.labels : [];

	const graphs = await ctx.graphs.ensureGraphs(input.graphRoot);
	await ctx.graphs.refreshStaleAll();
	const taken = collectTakenUuidsAcrossGraphs(graphs);

	const lines: string[] = [
		t('Fresh Tine/Logseq block IDs (UUID v4). No file was modified.'),
		'',
	];

	for (let index = 0; index < count; index++) {
		const uuid = generateBlockUuid({ isTaken: (value) => taken.has(value) });
		taken.add(uuid);

		const label = labels[index]?.trim();
		lines.push(label ? t('{0}. {1}', index + 1, label) : t('{0}.', index + 1));
		lines.push(t('UUID: {0}', uuid));
		lines.push(
			t(
				'Property line (place it immediately under the block first line, two spaces deeper than the block bullet):',
			),
		);
		lines.push(`  ${formatIdPropertyLine(uuid)}`);
		lines.push(t('Inline reference:'));
		lines.push(`  ${formatBlockRef(uuid)}`);
		lines.push(t('Embed:'));
		lines.push(`  ${formatBlockRef(uuid, 'embed')}`);
		lines.push('');
	}

	lines.push(
		t('Placement rules:'),
		t('- Put id:: on its own line, immediately after the block first line.'),
		t('- Indent it two spaces deeper than the block bullet; keep tabs as tabs.'),
		t('- Put it before body text and child blocks.'),
		t(
			'- If the new block first line is a code fence (for example `- ```js`), put id:: after the closing fence and before child blocks; Logseq may not recognize it there.',
		),
		t(
			'- A reference only works at the start of a line or right after a space. When it follows text, put a space before `((` or `{{embed`; otherwise Tine / Logseq will not render it.',
		),
		t('- Do not make up UUIDs; always use the values returned by this tool.'),
	);

	return mcpText(lines.join('\n'));
}
