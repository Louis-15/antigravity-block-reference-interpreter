/**
 * FsIndexService 与 GraphManager 单元测试：
 * 覆盖多图谱预索引、同名相对路径冲突、自动纳管与 mtime 增量刷新。
 */

import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { writeSharedWorkspaceRoots } from '../../core/sharedWorkspaceRoots';
import { loadMcpConfig } from '../../mcp/config';
import { FsIndexService } from '../../mcp/fsIndexService';
import { GraphManager } from '../../mcp/graphManager';
import { runBlockFind } from '../../mcp/tools/blockFind';

const tempDirs: string[] = [];
const disposables: Array<{ dispose(): void }> = [];

/** 在 os.tmpdir() 下创建一个最小 Tine/Logseq 图谱目录。 */
async function createTempGraph(
	name: string,
	pages: Record<string, string>,
): Promise<string> {
	const base = await fsp.mkdtemp(path.join(os.tmpdir(), `tine-graph-${name}-`));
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

afterEach(async () => {
	while (disposables.length > 0) {
		disposables.pop()!.dispose();
	}
	while (tempDirs.length > 0) {
		const dir = tempDirs.pop()!;
		await fsp.rm(dir, { recursive: true, force: true });
	}
});

describe('FsIndexService', () => {
	it('refreshStale 能检测修改、新增与删除并增量刷新索引', async () => {
		const uuidA = '11111111-1111-4111-8111-111111111111';
		const uuidB = '22222222-2222-4222-8222-222222222222';
		const root = await createTempGraph('single', {
			'pages/a.md': `- 原始内容\n  id:: ${uuidA}\n`,
		});

		const service = new FsIndexService(root, { enableWatch: false });
		disposables.push(service);
		await service.ensureBuilt();

		expect(service.index.lookupBlocks(uuidA)).toHaveLength(1);
		expect(service.index.lookupBlocks(uuidA)[0]?.parsed.lines[0]).toBe('- 原始内容');

		// 1. 修改文件（改变长度以确保 size 与 mtime 均变化）
		const fileA = path.join(root, 'pages', 'a.md');
		await fsp.writeFile(fileA, `- 修改后的内容更长\n  id:: ${uuidA}\n`, 'utf8');
		// 2. 新增文件
		const fileB = path.join(root, 'pages', 'b.md');
		await fsp.writeFile(fileB, `- 新块\n  id:: ${uuidB}\n`, 'utf8');

		const res1 = await service.refreshStale();
		expect(res1.updated).toBe(2);
		expect(res1.removed).toBe(0);
		expect(service.index.lookupBlocks(uuidA)[0]?.parsed.lines[0]).toBe('- 修改后的内容更长');
		expect(service.index.lookupBlocks(uuidB)).toHaveLength(1);

		// 3. 删除文件
		await fsp.unlink(fileB);
		const res2 = await service.refreshStale();
		expect(res2.removed).toBe(1);
		expect(service.index.lookupBlocks(uuidB)).toHaveLength(0);
	});

	it('readFileFresh 直读磁盘最新内容并同步更新索引', async () => {
		const uuidA = '33333333-3333-4333-8333-333333333333';
		const root = await createTempGraph('fresh', {
			'pages/note.md': `- 第一版\n  id:: ${uuidA}\n`,
		});

		const service = new FsIndexService(root, { enableWatch: false });
		disposables.push(service);
		await service.ensureBuilt();

		const filePath = path.join(root, 'pages', 'note.md');
		await fsp.writeFile(filePath, `- 第二版更长内容\n  id:: ${uuidA}\n`, 'utf8');

		const fresh = await service.readFileFresh(filePath);
		expect(fresh).toContain('第二版更长内容');
		expect(service.index.lookupBlocks(uuidA)[0]?.parsed.lines[0]).toBe('- 第二版更长内容');
	});
});

describe('GraphManager', () => {
	it('支持多图谱预索引、唯一相对路径路由与同名相对路径冲突报错', async () => {
		const theoryRoot = await createTempGraph('theory', {
			'pages/shared.md': '- 理论库共享页\n',
			'pages/only-theory.md': '- 仅理论库\n',
		});
		const novelRoot = await createTempGraph('novel', {
			'pages/shared.md': '- 小说库共享页\n',
			'pages/only-novel.md': '- 仅小说库\n',
		});

		const manager = new GraphManager({
			initialRoots: [theoryRoot, novelRoot],
			enableWatch: false,
			sharedRootsFile: null,
		});
		disposables.push(manager);
		await manager.ensureReady();

		expect(manager.getGraphs()).toHaveLength(2);

		// 唯一命中的相对路径应正确路由，且多图谱下带 [图谱名] 前缀。
		const uniqueHit = await manager.resolveFileTarget('pages/only-theory.md');
		expect('error' in uniqueHit).toBe(false);
		if (!('error' in uniqueHit)) {
			expect(uniqueHit.graph.graphRoot).toBe(path.resolve(theoryRoot));
			expect(uniqueHit.displayPath).toBe('[theory] pages/only-theory.md');
		}

		// 同名相对路径冲突必须报错，并列出全部完整候选路径。
		const conflict = await manager.resolveFileTarget('pages/shared.md');
		expect('error' in conflict).toBe(true);
		if ('error' in conflict) {
			expect(conflict.error).toContain(path.join(path.resolve(theoryRoot), 'pages', 'shared.md'));
			expect(conflict.error).toContain(path.join(path.resolve(novelRoot), 'pages', 'shared.md'));
		}

		// 指定 graphRoot 可消除同名冲突。
		const scoped = await manager.resolveFileTarget('pages/shared.md', novelRoot);
		expect('error' in scoped).toBe(false);
		if (!('error' in scoped)) {
			expect(scoped.graph.graphRoot).toBe(path.resolve(novelRoot));
		}
	});

	it('收到未登记图谱的绝对路径时自动纳管并建索引', async () => {
		const uuidExtra = '44444444-4444-4444-8444-444444444444';
		const extraRoot = await createTempGraph('extra', {
			'pages/extra.md': `- 额外图谱块\n  id:: ${uuidExtra}\n`,
		});

		const manager = new GraphManager({
			initialRoots: [],
			fallbackCwd: os.tmpdir(),
			enableWatch: false,
			sharedRootsFile: null,
		});
		disposables.push(manager);
		await manager.ensureReady();
		expect(manager.getGraphs()).toHaveLength(0);

		const absFile = path.join(extraRoot, 'pages', 'extra.md');
		const resolved = await manager.resolveFileTarget(absFile);
		expect('error' in resolved).toBe(false);
		if (!('error' in resolved)) {
			expect(resolved.graph.index.lookupBlocks(uuidExtra)).toHaveLength(1);
			// 单图谱时不加 [图谱名] 前缀。
			expect(resolved.displayPath).toBe('pages/extra.md');
		}
	});

	it('syncFromRoots 能动态增删图谱', async () => {
		const rootA = await createTempGraph('graph-a', { 'pages/a.md': '- A\n' });
		const rootB = await createTempGraph('graph-b', { 'pages/b.md': '- B\n' });

		const manager = new GraphManager({ enableWatch: false, sharedRootsFile: null });
		disposables.push(manager);

		await manager.syncFromRoots([rootA]);
		expect(manager.getGraphs().map((g) => g.graphRoot)).toEqual([path.resolve(rootA)]);

		await manager.syncFromRoots([rootB]);
		expect(manager.getGraphs().map((g) => g.graphRoot)).toEqual([path.resolve(rootB)]);
	});

	it('传入未登记但合法的 graphRoot 时自动纳管并支持 blockFind 查询', async () => {
		const rootA = await createTempGraph('auto-a', { 'pages/a.md': '- 仅在图谱A\n' });
		const rootB = await createTempGraph('auto-b', { 'pages/b.md': '- 知识库把柄条目\n' });

		const manager = new GraphManager({
			initialRoots: [rootA],
			enableWatch: false,
			sharedRootsFile: null,
		});
		disposables.push(manager);
		await manager.ensureReady();
		expect(manager.getGraphs()).toHaveLength(1);

		const ctx = { config: loadMcpConfig({ argv: [], env: {} }), graphs: manager };
		const res = await runBlockFind(ctx, { query: '把柄', graphRoot: rootB });
		const text = res.content.map((c) => c.text).join('\n');
		expect(text).toContain('知识库把柄条目');
		expect(manager.getGraphs()).toHaveLength(2);
	});

	it('通过共享发现文件自动同步 IDE 扩展发现的多图谱', async () => {
		const rootA = await createTempGraph('shared-a', { 'pages/a.md': '- 图谱A\n' });
		const rootB = await createTempGraph('shared-b', { 'pages/b.md': '- 图谱B\n' });
		const sharedDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'tine-shared-file-'));
		tempDirs.push(sharedDir);
		const sharedFile = path.join(sharedDir, '.workspace-graphs.json');

		writeSharedWorkspaceRoots([rootA, rootB], sharedFile);

		const manager = new GraphManager({
			initialRoots: [rootA],
			enableWatch: false,
			sharedRootsFile: sharedFile,
		});
		disposables.push(manager);
		await manager.ensureReady();
		await manager.refreshStaleAll();

		expect(manager.getGraphs()).toHaveLength(2);
	});
});
