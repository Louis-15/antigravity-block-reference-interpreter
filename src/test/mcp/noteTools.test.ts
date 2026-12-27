/**
 * MCP 新工具（`tagList` / `noteFind`）专项单元测试。
 *
 * 覆盖清单：
 * - `tagList`：无 `outline-assistant/` 静默降级、双大纲与体检、多图谱分节、`outline-assistant/` 不混入覆盖率分母；
 * - `noteFind`：全空用法提示、`inMoc` 骨架模式与 5 档分层打分、`tags` + `includeChildren` 多父展开、
 *   `relatedTo` 6 信号与三类概念桥梁（未建页 / 空页 / 短页）、`relatedTo + inMoc` 少于 3 条自动附骨架、
 *   跨图谱拒绝与同名冲突报错、多图谱联合搜索按总分重排、单字符串 `tags` 容错、0 命中部分词兜底；
 * - MCP 特有防坑：纯图谱名在 `cwd` 位于另一图谱内时不误路由、`file://` URI 与未登记图谱绝对路径自动纳管、
 *   UTF-8 BOM 配置文件兼容。
 */

import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

import { loadMcpConfig } from '../../mcp/config';
import { GraphManager } from '../../mcp/graphManager';
import type { McpToolContext } from '../../mcp/tools/common';
import { runNoteFind } from '../../mcp/tools/noteFind';
import { runTagList } from '../../mcp/tools/tagList';

const tempDirs: string[] = [];
const disposables: Array<{ dispose(): void }> = [];

async function createTempGraph(
	name: string,
	files: Record<string, string>,
	parentDir?: string,
): Promise<string> {
	const base = parentDir ?? (await fsp.mkdtemp(path.join(os.tmpdir(), `tine-note-tools-${name}-`)));
	if (!parentDir) {
		tempDirs.push(base);
	}
	const graphRoot = path.join(base, name);
	await fsp.mkdir(path.join(graphRoot, 'pages'), { recursive: true });
	await fsp.mkdir(path.join(graphRoot, 'logseq'), { recursive: true });
	await fsp.writeFile(path.join(graphRoot, 'logseq', 'config.edn'), '{}', 'utf8');

	for (const [relPath, content] of Object.entries(files)) {
		const fullPath = path.join(graphRoot, relPath);
		await fsp.mkdir(path.dirname(fullPath), { recursive: true });
		await fsp.writeFile(fullPath, content, 'utf8');
	}
	return graphRoot;
}

function makeCtx(roots: string[], fallbackCwd?: string): McpToolContext {
	const config = loadMcpConfig({ argv: [], env: {} });
	const graphs = new GraphManager({
		initialRoots: roots,
		fallbackCwd,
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

describe('MCP tagList / noteFind', () => {
	it('tagList：无配置静默降级；有双配置树（含 UTF-8 BOM）时正确输出大纲与体检，且不混入覆盖率分母', async () => {
		const plainRoot = await createTempGraph('plain', {
			'pages/笔记甲.md': 'tags:: #角色\n\n- 正文内容超过足够长度用来被视为有效笔记。\n',
		});
		const plainCtx = makeCtx([plainRoot]);
		const plainText = getText(await runTagList(plainCtx, { includeIssues: true }));
		expect(plainText).toContain('角色');
		expect(plainText).toContain('尚未配置 outline-assistant/moc-tree.md');

		const configuredRoot = await createTempGraph('configured', {
			'outline-assistant/tag-tree.md': '\uFEFF- #写作\n  - #人物\n  - #悬空标签\n',
			'outline-assistant/moc-tree.md': '\uFEFF- index:: [[总入口]]\n  - [[谍战目录]]\n  - [[不存在的目录]]\n',
			'pages/总入口.md': '- [[谍战目录]]\n',
			'pages/谍战目录.md': 'tags:: 写作，人物\n\n- [[审讯技巧]]\n',
			'pages/审讯技巧.md': 'tags:: 人物\n\n- 通过心理施压和信息差逼迫对手露出破绽。\n',
			'pages/未登记笔记.md': 'tags:: 临时标签\n\n- 这里有一些有效正文内容。\n',
		});
		const cfgCtx = makeCtx([configuredRoot]);
		const cfgText = getText(await runTagList(cfgCtx, { includeIssues: true }));

		// outline-assistant/ 下的两个 md 文件不应计入有效笔记分母（应为 4 篇）
		expect(cfgText).toContain('有效笔记：4 篇');
		expect(cfgText).toContain('写作');
		expect(cfgText).toContain('总入口');
		expect(cfgText).toContain('未登记标签');
		expect(cfgText).toContain('临时标签');
		expect(cfgText).toContain('悬空标签');
		expect(cfgText).toContain('只带子不带父');
		expect(cfgText).toContain('不存在的目录');
	});

	it('noteFind：全空用法提示、inMoc 骨架与 5 档穿透、tags 多父展开与单字符串容错', async () => {
		const root = await createTempGraph('vault', {
			'outline-assistant/tag-tree.md': '- 冲突\n  - 审讯\n  - 潜伏\n- 情感\n  - 审讯\n',
			'outline-assistant/moc-tree.md': '- index:: [[创作总入口]]\n  - [[谍战目录]]\n',
			'pages/创作总入口.md': '- [[谍战目录]]\n',
			'pages/谍战目录.md': '- ## 情报特务机构职能\n  - [[审讯技巧]]\n- [[潜伏法则]]\n',
			'pages/审讯技巧.md': 'tags:: 审讯\n\n- 审讯时利用沉默与心理博弈。\n',
			'pages/潜伏法则.md': 'tags:: 潜伏\n\n- 在敌营中保持低存在感并传递情报。\n',
			'pages/情感博弈.md': 'tags:: 情感\n\n- 通过信息差制造情感张力。\n',
		});
		const ctx = makeCtx([root]);

		// 全空提示
		const usageText = getText(await runNoteFind(ctx, {}));
		expect(usageText).toContain('请至少向 #noteFind 传入一个筛选条件');

		// inMoc 骨架模式（按小节展示条目数，保持精简不倾倒全部叶子页）
		const skelText = getText(await runNoteFind(ctx, { inMoc: '谍战目录' }));
		expect(skelText).toContain('骨架');
		expect(skelText).toContain('情报特务机构职能');
		expect(skelText).toContain('(1 篇)');

		// inMoc + query 穿透搜索
		const mocSearchText = getText(await runNoteFind(ctx, { inMoc: '谍战目录', query: '审讯' }));
		expect(mocSearchText).toContain('审讯技巧');

		// tags 单字符串容错 + 多父展开（审讯 同时挂在 冲突 与 情感 下）
		const tagConflict = getText(
			await runNoteFind(ctx, { tags: '冲突', includeChildren: true }),
		);
		expect(tagConflict).toContain('审讯技巧');
		expect(tagConflict).toContain('潜伏法则');

		const tagEmotion = getText(
			await runNoteFind(ctx, { tags: ['情感'], includeChildren: true }),
		);
		expect(tagEmotion).toContain('审讯技巧');
		expect(tagEmotion).toContain('情感博弈');
	});

	it('noteFind：relatedTo 6 信号、三类概念桥梁、少于 3 条附骨架与 0 命中部分词兜底', async () => {
		const root = await createTempGraph('bridges', {
			'outline-assistant/moc-tree.md': '- index:: [[总纲]]\n  - [[关系目录]]\n',
			'pages/总纲.md': '- [[关系目录]]\n',
			'pages/关系目录.md': '- [[甲笔记]]\n- [[乙笔记]]\n- [[丙笔记]]\n- [[丁笔记]]\n',
			'pages/甲笔记.md': 'tags:: 张力\n\n- 引用 [[未建页概念]] 和 [[空占位页]] 以及 [[短概念页]]，还有专属词甲。\n',
			'pages/乙笔记.md': 'tags:: 张力\n\n- 同样引用 [[未建页概念]] 和 [[空占位页]] 以及 [[短概念页]]，还有专属词乙。\n',
			'pages/丙笔记.md': 'tags:: 互动\n\n- 第三篇引用 [[短概念页]] 的笔记。\n',
			'pages/丁笔记.md': 'tags:: 互动\n\n- 独立说明文字。\n',
			'pages/空占位页.md': 'tags:: 概念\n',
			'pages/短概念页.md': '- 一句简短的定义。\n',
		});
		const ctx = makeCtx([root]);

		// 未建页概念桥梁
		const missingBridge = getText(await runNoteFind(ctx, { relatedTo: '未建页概念' }));
		expect(missingBridge).toContain('未建页');
		expect(missingBridge).toContain('甲笔记');
		expect(missingBridge).toContain('乙笔记');

		// 空占位页概念桥梁
		const emptyBridge = getText(await runNoteFind(ctx, { relatedTo: '空占位页' }));
		expect(emptyBridge).toContain('甲笔记');
		expect(emptyBridge).toContain('乙笔记');

		// 短页概念桥梁
		const shortBridge = getText(await runNoteFind(ctx, { relatedTo: '短概念页' }));
		expect(shortBridge).toContain('短页');
		expect(shortBridge).toContain('甲笔记');
		expect(shortBridge).toContain('丙笔记');

		// relatedTo + inMoc 少于 3 条直接关联时附骨架
		const sparseRoot = await createTempGraph('sparse', {
			'outline-assistant/moc-tree.md': '- index:: [[总入口]]\n  - [[单页目录]]\n',
			'pages/总入口.md': '- [[单页目录]]\n',
			'pages/单页目录.md': '- [[孤立页]]\n- [[另一页]]\n',
			'pages/孤立页.md': '- 与其他页没有强关联。\n',
			'pages/另一页.md': '- 也没有直接链接。\n',
		});
		const sparseCtx = makeCtx([sparseRoot]);
		const sparseRes = getText(
			await runNoteFind(sparseCtx, { relatedTo: '孤立页', inMoc: '单页目录' }),
		);
		expect(sparseRes).toContain('直接关联不足 3 篇');
		expect(sparseRes).toContain('骨架');

		// 多词 AND 0 命中时部分词兜底
		const partialRes = getText(
			await runNoteFind(ctx, { query: '专属词甲 不存在的神秘词' }),
		);
		expect(partialRes).toContain('仅命中部分词');
		expect(partialRes).toContain('甲笔记');
	});

	it('多图谱隔离：跨图谱拒绝、同名冲突报错、tagList 分节、联合搜索按总分重排', async () => {
		const rootA = await createTempGraph('VaultA', {
			'pages/共享页.md': 'tags:: 共通\n\n- Alpha 核心理论 理论 理论。\n',
			'pages/独有A.md': 'tags:: A标签\n\n- 只属于 VaultA 的目录页。\n',
			'pages/伪装技巧详解.md': 'tags:: 伪装技巧\n\n- 伪装技巧的核心原理与伪装技巧实战。\n',
		});
		const rootB = await createTempGraph('VaultB', {
			'pages/共享页.md': 'tags:: 共通\n\n- Beta 案例。\n',
			'pages/独有B.md': 'tags:: B标签\n\n- 只属于 VaultB 的目录页。\n',
			'pages/低分案例.md': 'tags:: 杂项\n\n- 顺手提到一次伪装技巧。\n',
		});

		const ctx = makeCtx([rootA, rootB]);

		// tagList 多图谱分节
		const tagsText = getText(await runTagList(ctx, {}));
		expect(tagsText).toContain('VaultA');
		expect(tagsText).toContain('VaultB');

		// 同名页冲突报错并列出两个 graphRoot
		const conflictText = getText(await runNoteFind(ctx, { relatedTo: '共享页' }));
		expect(conflictText).toContain('同时命中了多个图谱');
		expect(conflictText).toContain(rootA);
		expect(conflictText).toContain(rootB);

		// relatedTo 与 inMoc 跨图谱拒绝
		const crossText = getText(await runNoteFind(ctx, { relatedTo: '独有A', inMoc: '独有B' }));
		expect(crossText).toContain('已拒绝跨图谱查询');

		// 多图谱联合搜索按总分重排（VaultA 标题+标签+正文多次命中应排在 VaultB 之前）
		const mergedText = getText(await runNoteFind(ctx, { query: '伪装技巧' }));
		const idxA = mergedText.indexOf('伪装技巧详解');
		const idxB = mergedText.indexOf('低分案例');
		expect(idxA).toBeGreaterThanOrEqual(0);
		expect(idxB).toBeGreaterThanOrEqual(0);
		expect(idxA).toBeLessThan(idxB);
	});

	it('MCP 防坑：纯图谱名在 cwd 位于另一图谱内时不误路由，且支持 file:// URI 自动纳管', async () => {
		const vaultA = await createTempGraph('AlphaVault', {
			'pages/alpha.md': 'tags:: Alpha\n\n- Alpha 专属笔记内容。\n',
		});
		const vaultB = await createTempGraph('BetaVault', {
			'pages/beta.md': 'tags:: Beta\n\n- Beta 专属笔记内容。\n',
		});
		const unregisteredVault = await createTempGraph('UnregVault', {
			'pages/unreg.md': 'tags:: 外部\n\n- [[被引用笔记]] 来自未登记图谱。\n',
			'pages/被引用笔记.md': 'tags:: 外部\n\n- 未登记图谱的目标笔记。\n',
		});

		// 模拟 process.cwd() 恰好落在 AlphaVault 内部
		const originalCwd = process.cwd();
		const ctx = makeCtx([vaultA, vaultB], vaultA);
		try {
			process.chdir(vaultA);

			// 传纯图谱名 BetaVault 绝不能被向上爬到 AlphaVault
			const betaTags = getText(await runTagList(ctx, { graphRoot: 'BetaVault' }));
			expect(betaTags).toContain('Beta');
			expect(betaTags).not.toContain('Alpha');

			const betaFind = getText(await runNoteFind(ctx, { graphRoot: 'BetaVault', query: 'Beta' }));
			expect(betaFind).toContain('beta');
			expect(betaFind).not.toContain('alpha');

			// file:// URI 指向未登记图谱中的文件 → 自动纳管并正确返回关联
			const unregFileUri = pathToFileURL(
				path.join(unregisteredVault, 'pages', 'unreg.md'),
			).href;
			const autoRes = getText(await runNoteFind(ctx, { relatedTo: unregFileUri }));
			expect(autoRes).toContain('被引用笔记');
		} finally {
			process.chdir(originalCwd);
		}
	});
});
