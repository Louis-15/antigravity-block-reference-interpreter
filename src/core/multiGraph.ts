/**
 * 多图谱路径归一化与归属路由纯逻辑（零宿主依赖）。
 *
 * 供 Antigravity IDE 扩展（`GraphRegistry`）与测试共用，
 * 全部函数为纯函数，可在 plain Node / Vitest 下直接验证。
 */

import * as path from 'node:path';

/** 多图谱下解析相对路径的返回结果。 */
export type RelativeFileResolveResult =
	| { kind: 'unique'; graphRoot: string; absolutePath: string }
	| { kind: 'ambiguous'; candidates: Array<{ graphRoot: string; absolutePath: string }> }
	| { kind: 'not-found' };

/**
 * 把图谱根目录路径归一化为可稳定比较的 Map key。
 *
 * 为什么要归一化：
 * - VS Code / Antigravity 的 `Uri.file()` 与用户配置可能混用 `D:\vault` 与 `d:\vault`；
 * - 路径末尾可能带 `/` 或 `\`；
 * 不归一化会把同一个图谱当成两个独立图谱重复建索引。
 */
export function normalizeGraphKey(
	root: string,
	platform: NodeJS.Platform = process.platform,
): string {
	const pathApi = platform === 'win32' ? path.win32 : path.posix;
	let normalized = pathApi.normalize(root.trim());
	// 去掉非根路径的末尾分隔符（保留 `C:\` 或 `/`）。
	const parsedRoot = pathApi.parse(normalized).root;
	while (normalized.length > parsedRoot.length && (normalized.endsWith('/') || normalized.endsWith('\\'))) {
		normalized = normalized.slice(0, -1);
	}
	return platform === 'win32' ? normalized.toLowerCase() : normalized;
}

/**
 * 按**最深前缀匹配**找出某个文件路径所属的图谱根目录。
 *
 * 为什么必须按最深前缀而不是首次命中：
 * 当一个图谱目录恰好嵌套在另一个图谱目录下（或工作区父目录本身也被当作图谱）时，
 * 文件应当归属距离它最近的那个图谱，而不是外层图谱。
 */
export function findOwningGraphRoot(
	filePath: string,
	roots: readonly string[],
	platform: NodeJS.Platform = process.platform,
): string | undefined {
	const pathApi = platform === 'win32' ? path.win32 : path.posix;
	const fileKey = normalizeGraphKey(filePath, platform);

	let bestRoot: string | undefined;
	let bestLen = -1;

	for (const root of roots) {
		const rootKey = normalizeGraphKey(root, platform);
		const rel = pathApi.relative(rootKey, fileKey);
		const inside = rel === '' || (!rel.startsWith('..') && !pathApi.isAbsolute(rel));
		if (inside && rootKey.length > bestLen) {
			bestLen = rootKey.length;
			bestRoot = root;
		}
	}

	return bestRoot;
}

/**
 * 在多个图谱中解析一个相对路径（例如 `pages/大纲.md`）。
 *
 * - 仅 1 个图谱存在该文件 → 返回 `unique`；
 * - 多个图谱同时存在同名相对路径 → 返回 `ambiguous` 与全部完整候选路径，绝不猜测；
 * - 全部不存在 → 返回 `not-found`。
 */
export function resolveRelativeFileAcrossGraphs(
	relativePath: string,
	roots: readonly string[],
	exists: (absolutePath: string) => boolean,
	platform: NodeJS.Platform = process.platform,
): RelativeFileResolveResult {
	const pathApi = platform === 'win32' ? path.win32 : path.posix;
	const candidates: Array<{ graphRoot: string; absolutePath: string }> = [];

	for (const graphRoot of roots) {
		const absolutePath = pathApi.resolve(graphRoot, relativePath);
		const rel = pathApi.relative(
			normalizeGraphKey(graphRoot, platform),
			normalizeGraphKey(absolutePath, platform),
		);
		if (rel.startsWith('..') || pathApi.isAbsolute(rel)) {
			continue;
		}
		if (exists(absolutePath)) {
			candidates.push({ graphRoot, absolutePath });
		}
	}

	if (candidates.length === 1) {
		return {
			kind: 'unique',
			graphRoot: candidates[0]!.graphRoot,
			absolutePath: candidates[0]!.absolutePath,
		};
	}
	if (candidates.length > 1) {
		return { kind: 'ambiguous', candidates };
	}
	return { kind: 'not-found' };
}

/**
 * 格式化展示路径：
 * - 单图谱：`pages/foo.md`（与原版 100% 一致）；
 * - 多图谱：`[图谱文件夹名] pages/foo.md`，一眼分辨来源库。
 */
export function formatMultiGraphDisplayPath(
	absolutePath: string,
	graphRoot: string,
	multiGraph: boolean,
	platform: NodeJS.Platform = process.platform,
): string {
	const pathApi = platform === 'win32' ? path.win32 : path.posix;
	const relative = pathApi.relative(graphRoot, absolutePath).replace(/\\/g, '/');
	const displayRel = relative.startsWith('..') ? absolutePath.replace(/\\/g, '/') : relative;
	if (!multiGraph) {
		return displayRel;
	}
	const graphName = pathApi.basename(graphRoot);
	return `[${graphName}] ${displayRel}`;
}
