/**
 * `core/multiGraph.ts` 纯逻辑单元测试：
 * 覆盖盘符大小写归一化、最深前缀匹配、同名相对路径冲突与单/多图谱展示路径。
 */

import { describe, expect, it } from 'vitest';

import {
	buildGraphDisplayNameMap,
	findOwningGraphRoot,
	formatMultiGraphDisplayPath,
	isPathWithinRoot,
	normalizeGraphKey,
	resolveRelativeFileAcrossGraphs,
} from '../core/multiGraph';

describe('core/multiGraph', () => {
	it('Windows 下盘符与大小写、末尾分隔符归一化为同一 key', () => {
		const a = normalizeGraphKey('D:\\笔记同步\\知识库\\', 'win32');
		const b = normalizeGraphKey('d:\\笔记同步\\知识库', 'win32');
		expect(a).toBe(b);
	});

	it('findOwningGraphRoot 按最深前缀精确匹配所属图谱', () => {
		const outer = 'D:\\vaults';
		const inner = 'D:\\vaults\\novel';
		const other = 'd:\\扁舟听雨工作室\\网文创作理论';

		expect(
			findOwningGraphRoot('d:\\vaults\\novel\\pages\\ch1.md', [outer, inner, other], 'win32'),
		).toBe(inner);
		expect(
			findOwningGraphRoot('D:\\扁舟听雨工作室\\网文创作理论\\pages\\傲娇.md', [outer, inner, other], 'win32'),
		).toBe(other);
		expect(
			findOwningGraphRoot('C:\\unrelated\\a.md', [outer, inner, other], 'win32'),
		).toBeUndefined();
	});

	it('resolveRelativeFileAcrossGraphs 正确区分唯一命中、同名冲突与未找到', () => {
		const roots = ['/graphs/theory', '/graphs/novel'];
		const existing = new Set([
			'/graphs/theory/pages/only-theory.md',
			'/graphs/theory/pages/shared.md',
			'/graphs/novel/pages/shared.md',
		]);

		const unique = resolveRelativeFileAcrossGraphs(
			'pages/only-theory.md',
			roots,
			(p) => existing.has(p),
			'linux',
		);
		expect(unique).toEqual({
			kind: 'unique',
			graphRoot: '/graphs/theory',
			absolutePath: '/graphs/theory/pages/only-theory.md',
		});

		const ambiguous = resolveRelativeFileAcrossGraphs(
			'pages/shared.md',
			roots,
			(p) => existing.has(p),
			'linux',
		);
		expect(ambiguous.kind).toBe('ambiguous');
		if (ambiguous.kind === 'ambiguous') {
			expect(ambiguous.candidates).toHaveLength(2);
		}

		const missing = resolveRelativeFileAcrossGraphs(
			'pages/none.md',
			roots,
			(p) => existing.has(p),
			'linux',
		);
		expect(missing).toEqual({ kind: 'not-found' });
	});

	it('formatMultiGraphDisplayPath 单图谱不加前缀，多图谱加 [图谱名] 前缀', () => {
		expect(
			formatMultiGraphDisplayPath(
				'd:\\笔记同步\\知识库\\pages\\a.md',
				'd:\\笔记同步\\知识库',
				false,
				'win32',
			),
		).toBe('pages/a.md');
		expect(
			formatMultiGraphDisplayPath(
				'd:\\笔记同步\\知识库\\pages\\a.md',
				'd:\\笔记同步\\知识库',
				true,
				'win32',
			),
		).toBe('[知识库] pages/a.md');
	});

	it('isPathWithinRoot 防相似前缀误伤、跨盘符与 POSIX 边界', () => {
		expect(isPathWithinRoot('d:\\vault\\pages\\a.md', 'D:\\Vault\\', 'win32')).toBe(true);
		expect(isPathWithinRoot('d:\\vault', 'D:\\Vault', 'win32')).toBe(true);
		expect(isPathWithinRoot('d:\\vault2\\pages\\a.md', 'd:\\vault', 'win32')).toBe(false);
		expect(isPathWithinRoot('e:\\vault\\pages\\a.md', 'd:\\vault', 'win32')).toBe(false);
		expect(isPathWithinRoot('/home/u/vault/a.md', '/home/u/vault', 'linux')).toBe(true);
		expect(isPathWithinRoot('/home/u/vault-extra/a.md', '/home/u/vault', 'linux')).toBe(false);
	});

	it('buildGraphDisplayNameMap 对同名文件夹逐级附带父目录名及盘符消歧', () => {
		const mapWin = buildGraphDisplayNameMap(
			['d:\\work\\notes', 'e:\\personal\\notes', 'd:\\unique'],
			'win32',
		);
		expect(mapWin.get(normalizeGraphKey('d:\\work\\notes', 'win32'))).toBe('work/notes');
		expect(mapWin.get(normalizeGraphKey('e:\\personal\\notes', 'win32'))).toBe('personal/notes');
		expect(mapWin.get(normalizeGraphKey('d:\\unique', 'win32'))).toBe('unique');

		const mapDrive = buildGraphDisplayNameMap(['D:\\notes', 'E:\\notes'], 'win32');
		expect(mapDrive.get(normalizeGraphKey('D:\\notes', 'win32'))).toBe('D:/notes');
		expect(mapDrive.get(normalizeGraphKey('E:\\notes', 'win32'))).toBe('E:/notes');

		const mapDeep = buildGraphDisplayNameMap(
			['/a/shared/vault', '/b/shared/vault'],
			'linux',
		);
		expect(mapDeep.get(normalizeGraphKey('/a/shared/vault', 'linux'))).toBe('a/shared/vault');
		expect(mapDeep.get(normalizeGraphKey('/b/shared/vault', 'linux'))).toBe('b/shared/vault');
	});
});
