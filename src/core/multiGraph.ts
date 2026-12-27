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

/** 按目标平台选择对应的 path 实现，便于在任意操作系统下测 Windows / POSIX 行为。 */
function getPathApi(platform: NodeJS.Platform) {
	return platform === 'win32' ? path.win32 : path.posix;
}

/** 去除非根路径末尾的斜杠/反斜杠，保留 `C:\` 或 `/`。 */
function stripTrailingSeparators(target: string, platform: NodeJS.Platform): string {
	const pathApi = getPathApi(platform);
	let normalized = pathApi.normalize(target.trim());
	const parsedRoot = pathApi.parse(normalized).root;
	while (
		normalized.length > parsedRoot.length &&
		(normalized.endsWith('/') || normalized.endsWith('\\'))
	) {
		normalized = normalized.slice(0, -1);
	}
	return normalized;
}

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
	const normalized = stripTrailingSeparators(root, platform);
	return platform === 'win32' ? normalized.toLowerCase() : normalized;
}

/**
 * 判断某个路径是否位于指定根目录之内（含根目录本身）。
 *
 * 严禁用 `startsWith` 判定（否则 `d:\vault2\pages\a.md` 会误匹配 `d:\vault`），
 * 必须使用 `path.relative` 并同时拦截 `..` 越界与跨盘符绝对路径。
 */
export function isPathWithinRoot(
	filePath: string,
	root: string,
	platform: NodeJS.Platform = process.platform,
): boolean {
	const pathApi = getPathApi(platform);
	const rootKey = normalizeGraphKey(root, platform);
	const fileKey = normalizeGraphKey(filePath, platform);
	const rel = pathApi.relative(rootKey, fileKey);
	return rel === '' || (!rel.startsWith('..') && !pathApi.isAbsolute(rel));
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
 * 计算每个已加载图谱的展示名称（归一化 key → 展示名）。
 *
 * 默认使用文件夹名（如 `notes`）；
 * 若多个已加载图谱存在同名文件夹（如 `d:\work\notes` 与 `e:\personal\notes`），
 * 则对冲突的图谱逐级向上附带父目录名消歧（`work/notes`、`personal/notes`），
 * 若所有父目录名都相同（极少数不同盘符同路径场景），则回退到含盘符/根的规范路径。
 */
export function buildGraphDisplayNameMap(
	roots: readonly string[],
	platform: NodeJS.Platform = process.platform,
): Map<string, string> {
	const pathApi = getPathApi(platform);
	const entries = roots.map((root) => {
		const clean = stripTrailingSeparators(root, platform);
		const parsed = pathApi.parse(clean);
		const rest = clean.slice(parsed.root.length);
		const segments = rest.split(/[\\/]+/).filter((part) => part.length > 0);
		return {
			key: normalizeGraphKey(root, platform),
			clean,
			rootPart: parsed.root.replace(/\\/g, '/'),
			segments,
			depth: 1,
		};
	});

	const labelOf = (entry: (typeof entries)[number]): string => {
		if (entry.segments.length === 0) {
			return entry.rootPart || entry.clean.replace(/\\/g, '/');
		}
		const count = Math.min(entry.depth, entry.segments.length);
		const tail = entry.segments.slice(entry.segments.length - count).join('/');
		// 已经取到最顶层目录名但仍与其他图谱冲突时（如 `D:\notes` 与 `E:\notes`），附带盘符前缀。
		if (entry.depth > entry.segments.length) {
			return `${entry.rootPart}${tail}`;
		}
		return tail;
	};

	const compareKey = (label: string): string =>
		platform === 'win32' ? label.toLowerCase() : label;

	// 逐轮检查并仅对发生重名的项增加父目录层级，直到全部唯一或耗尽层级。
	const maxDepth = Math.max(1, ...entries.map((entry) => entry.segments.length + 1));
	for (let round = 0; round <= maxDepth; round++) {
		const groups = new Map<string, typeof entries>();
		for (const entry of entries) {
			const groupKey = compareKey(labelOf(entry));
			const list = groups.get(groupKey);
			if (list) {
				list.push(entry);
			} else {
				groups.set(groupKey, [entry]);
			}
		}

		let widened = false;
		for (const group of groups.values()) {
			if (group.length <= 1) {
				continue;
			}
			for (const entry of group) {
				if (entry.depth <= entry.segments.length) {
					entry.depth += 1;
					widened = true;
				}
			}
		}
		if (!widened) {
			break;
		}
	}

	const result = new Map<string, string>();
	for (const entry of entries) {
		result.set(entry.key, labelOf(entry));
	}
	return result;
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
