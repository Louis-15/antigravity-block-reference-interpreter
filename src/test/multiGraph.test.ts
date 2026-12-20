/**
 * `core/multiGraph.ts` 纯逻辑单元测试：
 * 覆盖盘符大小写归一化、最深前缀匹配、同名相对路径冲突与单/多图谱展示路径。
 */

import { describe, expect, it } from 'vitest';

import {
	findOwningGraphRoot,
	formatMultiGraphDisplayPath,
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
});
