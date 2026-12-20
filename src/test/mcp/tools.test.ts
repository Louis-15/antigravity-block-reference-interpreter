/**
 * 8 个 MCP 工具单元测试与多图谱语义红线测试。
 */

import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { loadMcpConfig } from '../../mcp/config';
import { GraphManager } from '../../mcp/graphManager';
import { runBlockBacklinks } from '../../mcp/tools/blockBacklinks';
import { runBlockCheck } from '../../mcp/tools/blockCheck';
import { runBlockFind } from '../../mcp/tools/blockFind';
import { runBlockLink } from '../../mcp/tools/blockLink';
import { runBlockMakeRef } from '../../mcp/tools/blockMakeRef';
import { runBlockNewId } from '../../mcp/tools/blockNewId';
import { runBlockNote } from '../../mcp/tools/blockNote';
import { runBlockRef } from '../../mcp/tools/blockRef';
import type { McpToolContext } from '../../mcp/tools/common';

const tempDirs: string[] = [];
const disposables: Array<{ dispose(): void }> = [];

async function createTempGraph(
	name: string,
	pages: Record<string, string>,
): Promise<string> {
	const base = await fsp.mkdtemp(path.join(os.tmpdir(), `tine-tools-${name}-`));
	tempDirs.push(base);
	const graphRoot = path.join(base, name);
	await fsp.mkdir(path.join(graphRoot, 'pages'), { recursive: true });
	await fsp.mkdir(path.join(graphRoot, 'logseq'), { recursive: true });
	await fsp.writeFile(path.join(graphRoot, 'logseq', 'config.edn'), '{}', 'utf8');

	for (const [relPath, content] of Object.entries(pages)) {
		const fullPath = path.join(graphRoot, relPath);
		await fsp.mkdir(path.dirname(fullPath), { recursive: true });
		await fsp.writeFile(fullPath, content, 'utf8');
	}
	return graphRoot;
}

function makeCtx(roots: string[]): McpToolContext {
	const config = loadMcpConfig({ argv: [], env: {} });
	const graphs = new GraphManager({
		initialRoots: roots,
		enableWatch: false,
		sharedRootsFile: null,
	});
	disposables.push(graphs);
	return { config, graphs };
}

function getText(res: { content: Array<{ type: 'text'; text: string }> }): string {
	return res.content.map((c) => c.text).join('\n');
}

afterEach(async () => {
	while (disposables.length > 0) {
		disposables.pop()!.dispose();
	}
	while (tempDirs.length > 0) {
		const dir = tempDirs.pop()!;
		await fsp.rm(dir, { recursive: true, force: true });
	}
});

describe('MCP 8 tools', () => {
	it('完整覆盖 8 个工具的单图谱读写规划与只读约束', async () => {
		const uuid1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
		const root = await createTempGraph('main', {
			'pages/source.md': [
				'- # 第一章 设定',
				'  - 核心法则',
				`    id:: ${uuid1}`,
				'    - 子规则 A',
				'  - 无 ID 待引用块',
			].join('\n'),
			'pages/chapter.md': [
				'- # 正文',
				`  - 引用此处 ((${uuid1}))`,
				'  - 锚点块',
			].join('\n'),
		});

		const ctx = makeCtx([root]);

		// 1. blockRef (by UUID)
		const refRes = getText(await runBlockRef(ctx, { blockIds: [uuid1] }));
		expect(refRes).toContain('核心法则');
		expect(refRes).toContain('子规则 A');

		// 1b. blockRef (by line range)
		const rangeRes = getText(
			await runBlockRef(ctx, { filePath: 'pages/chapter.md', startLine: 1, endLine: 2 }),
		);
		expect(rangeRes).toContain('核心法则');

		// 2. blockNote (summary + expand)
		const summaryRes = getText(
			await runBlockNote(ctx, { filePath: 'pages/chapter.md', mode: 'summary' }),
		);
		expect(summaryRes).toContain(uuid1);
		const expandRes = getText(
			await runBlockNote(ctx, { filePath: 'pages/chapter.md', mode: 'expand' }),
		);
		expect(expandRes).toContain('核心法则');

		// 3. blockBacklinks
		const backlinksRes = getText(await runBlockBacklinks(ctx, { blockId: uuid1 }));
		expect(backlinksRes).toContain('chapter');

		// 4. blockNewId
		const newIdRes = getText(await runBlockNewId(ctx, { count: 2, labels: ['甲', '乙'] }));
		expect(newIdRes).toContain('id::');
		expect(newIdRes).toContain('甲');
		expect(newIdRes).toContain('乙');

		// 5. blockFind (query + outline)
		const findRes = getText(await runBlockFind(ctx, { query: '核心法则' }));
		expect(findRes).toContain(uuid1);
		const outlineRes = getText(
			await runBlockFind(ctx, { filePath: 'pages/source.md', outline: true }),
		);
		expect(outlineRes).toContain('第一章 设定');

		// 6. blockMakeRef（只返回补丁，不改盘）
		const beforeSource = await fsp.readFile(path.join(root, 'pages', 'source.md'), 'utf8');
		const makeRefRes = getText(
			await runBlockMakeRef(ctx, {
				filePath: 'pages/source.md',
				line: 5,
				expectedFirstLine: '无 ID 待引用块',
			}),
		);
		expect(makeRefRes).toContain('oldText:');
		expect(makeRefRes).toContain('newText:');
		expect(await fsp.readFile(path.join(root, 'pages', 'source.md'), 'utf8')).toBe(beforeSource);

		// 7. blockLink（一次规划多目标补丁，不改盘）
		const linkRes = getText(
			await runBlockLink(ctx, {
				destination: {
					filePath: 'pages/chapter.md',
					line: 3,
					expectedFirstLine: '锚点块',
				},
				targets: [
					{
						filePath: 'pages/source.md',
						line: 5,
						expectedFirstLine: '无 ID 待引用块',
						label: '参考',
					},
				],
			}),
		);
		expect(linkRes).toContain('oldText:');
		expect(linkRes).toContain('Destination patch:');
		expect(await fsp.readFile(path.join(root, 'pages', 'source.md'), 'utf8')).toBe(beforeSource);

		// 8. blockCheck
		const checkRes = getText(await runBlockCheck(ctx, { filePath: 'pages/chapter.md' }));
		expect(checkRes).toContain('chapter.md');
	});

	it('多图谱红线：blockLink 拒绝跨图谱引用，blockCheck/blockNote 标注跨库提示', async () => {
		const theoryUuid = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
		const theoryRoot = await createTempGraph('theory', {
			'pages/rule.md': `- 理论库法则\n  id:: ${theoryUuid}\n`,
		});
		const novelRoot = await createTempGraph('novel', {
			'pages/draft.md': `- 小说锚点\n- 误引理论库 ((${theoryUuid}))\n`,
		});

		const ctx = makeCtx([theoryRoot, novelRoot]);

		// blockLink 跨图谱必须被明确拒绝
		const linkRes = getText(
			await runBlockLink(ctx, {
				destination: {
					filePath: path.join(novelRoot, 'pages', 'draft.md'),
					line: 1,
					expectedFirstLine: '小说锚点',
				},
				targets: [
					{
						filePath: path.join(theoryRoot, 'pages', 'rule.md'),
						line: 1,
						expectedFirstLine: '理论库法则',
					},
				],
			}),
		);
		expect(linkRes).toContain('拒绝跨图谱建立块引用');
		expect(linkRes).toContain('死链');

		// blockNote 展开小说库时，不能拿理论库的块冒充有效引用，应附带跨库提示
		const noteRes = getText(
			await runBlockNote(ctx, {
				filePath: path.join(novelRoot, 'pages', 'draft.md'),
				mode: 'expand',
			}),
		);
		expect(noteRes).toContain('位于另一图谱');
		expect(noteRes).toContain('theory');

		// blockCheck 审计小说库时，应报悬空引用并附带跨库提示
		const checkRes = getText(
			await runBlockCheck(ctx, {
				filePath: path.join(novelRoot, 'pages', 'draft.md'),
			}),
		);
		expect(checkRes).toContain('dangling-reference');
		expect(checkRes).toContain('位于另一图谱');
	});
});
