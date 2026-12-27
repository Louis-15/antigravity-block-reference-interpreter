/**
 * MCP 工具：`noteFind`。
 *
 * 跨笔记检索（目录骨架、MOC 穿透搜索、标签树展开、6 信号相关笔记、三类概念桥梁）：
 * - 仅当 `relatedTo` / `inMoc` 为 `file://` URI 或绝对路径时，才转本地路径并替换原参数；
 *   普通页面短名绝不走 `normalizeRootInput`（防止被拼成 `<cwd>/短名`）；
 * - 未显式传 `graphRoot` 且绝对路径属于未登记合法图谱时，自动纳管；
 * - 同时传 `relatedTo` 与 `inMoc` 必须归属同一图谱，显式跨图谱直接拒绝；
 * - 同名实体页 / 目录页在多图谱冲突时显式报错并列出 `graphRoot` 候选，绝不静默挑第一个；
 * - 不传 `common.ts` 里仅 3 项的旧 `DEFAULT_HIDE_PROPERTIES`，省略该字段让 core 使用 30+ 项默认值；
 * - 所有业务提示/错误统一走 `mcpText(...)`，输出预算使用 `ctx.config.maxOutputChars`（默认 20000）。
 */

import * as path from 'node:path';

import { detectGraphRoot, isGraphRoot } from '../../core/graphLocator';
import { t } from '../../core/i18n';
import { buildGraphDisplayNameMap, normalizeGraphKey } from '../../core/multiGraph';
import {
	buildGraphLinkSnapshot,
	resolvePageSelector,
	type GraphLinkSnapshot,
} from '../../core/noteLinks';
import { findNotes, type NoteFindHit, type NoteFindResult } from '../../core/noteSearch';
import { renderNoteFind } from '../../core/noteSearchRender';
import type { OutlineListTree } from '../../core/outlineListTree';
import { loadAssistantTrees } from '../assistantFiles';
import type { FsIndexService } from '../fsIndexService';
import { normalizeRootInput } from '../graphManager';
import {
	mcpText,
	resolveScopedGraphsForMcp,
	truncateText,
	type McpToolContext,
	type McpToolTextResult,
} from './common';

export interface NoteFindInput {
	query?: string;
	tags?: string[] | string;
	tagMode?: 'all' | 'any';
	includeChildren?: boolean;
	relatedTo?: string;
	inMoc?: string;
	maxMocDepth?: number;
	includeContent?: boolean;
	limit?: number;
	graphRoot?: string;
}

interface LoadedGraphContext {
	graph: FsIndexService;
	snapshot: GraphLinkSnapshot;
	tagTree?: OutlineListTree;
	mocTree?: OutlineListTree;
}

type RouteResult =
	| { kind: 'single'; context: LoadedGraphContext }
	| { kind: 'concept-multi'; contexts: LoadedGraphContext[] }
	| { error: string };

/** 归一化 `tags` 入参（容错兼容模型误传单字符串）。 */
function normalizeTagsInput(raw: string[] | string | undefined): string[] {
	if (typeof raw === 'string') {
		return raw.trim() ? [raw.trim()] : [];
	}
	if (!Array.isArray(raw)) {
		return [];
	}
	return raw
		.filter((item): item is string => typeof item === 'string')
		.map((item) => item.trim())
		.filter((item) => item.length > 0);
}

/**
 * 仅对 `file://` URI 或绝对路径做本地化转换，普通短名保持原样。
 *
 * 原因：`resolvePageSelector` 不剥离 `file://` 前缀，而 `normalizeRootInput`
 * 会把普通相对短名错误拼接成 `<cwd>/<短名>`。
 */
function normalizeSelectorIfPath(raw: string | undefined): {
	value?: string;
	isAbsolutePath: boolean;
} {
	if (typeof raw !== 'string') {
		return { value: undefined, isAbsolutePath: false };
	}
	const trimmed = raw.trim();
	if (!trimmed) {
		return { value: undefined, isAbsolutePath: false };
	}
	if (trimmed.startsWith('file://') || path.isAbsolute(trimmed)) {
		const converted = normalizeRootInput(trimmed);
		return {
			value: converted ?? trimmed,
			isAbsolutePath: converted !== undefined,
		};
	}
	return { value: trimmed, isAbsolutePath: false };
}

/** 若未显式传 `graphRoot` 且选择器是绝对路径，尝试自动纳管所属的合法图谱。 */
async function tryAutoRegisterForAbsoluteSelector(
	ctx: McpToolContext,
	localPath: string,
): Promise<void> {
	const detected = detectGraphRoot(localPath);
	if (detected && isGraphRoot(detected)) {
		await ctx.graphs.registerGraphRoot(detected);
	}
}

/** 生成多图谱同名冲突错误提示，列出全部 `graphRoot` 候选路径。 */
function formatAmbiguousError(selector: string, matches: readonly LoadedGraphContext[]): string {
	const list = matches.map((m) => `  - ${m.graph.graphRoot}`).join('\n');
	return t(
		'"{0}" matches notes in multiple graphs. Please pass `graphRoot` to disambiguate:\n{1}',
		selector,
		list,
	);
}

/** 路由 `relatedTo` / `inMoc` 的归属图谱，防止跨图谱静默混查或同名误选。 */
function routeScopedTarget(
	contexts: readonly LoadedGraphContext[],
	relatedTo?: string,
	inMoc?: string,
): RouteResult {
	if (relatedTo) {
		const relMatches = contexts.filter(
			(item) => resolvePageSelector(item.snapshot, relatedTo) !== undefined,
		);
		if (relMatches.length > 1) {
			return { error: formatAmbiguousError(relatedTo, relMatches) };
		}
		if (relMatches.length === 1) {
			const targetCtx = relMatches[0]!;
			if (inMoc) {
				const mocInSame = resolvePageSelector(targetCtx.snapshot, inMoc);
				if (!mocInSame) {
					const mocInOther = contexts.filter(
						(item) => item !== targetCtx && resolvePageSelector(item.snapshot, inMoc) !== undefined,
					);
					if (mocInOther.length > 0) {
						return {
							error: t(
								'Refused cross-graph query: relatedTo "{0}" belongs to graph "{1}", while inMoc "{2}" is in another graph ({3}).',
								relatedTo,
								targetCtx.graph.graphRoot,
								inMoc,
								mocInOther.map((c) => c.graph.graphRoot).join(', '),
							),
						};
					}
				}
			}
			return { kind: 'single', context: targetCtx };
		}

		// 无实体页命中：若未传 `inMoc`，回退检查是否命中了未建页概念桥梁。
		if (!inMoc) {
			const cKey = relatedTo.replace(/^\[\[|\]\]$/g, '').replace(/___/g, '/').toLowerCase();
			const conceptMatches = contexts.filter((item) => item.snapshot.ghostConceptInLinks.has(cKey));
			if (conceptMatches.length === 1) {
				return { kind: 'single', context: conceptMatches[0]! };
			}
			if (conceptMatches.length > 1) {
				return { kind: 'concept-multi', contexts: conceptMatches };
			}
		}
		return {
			error: t('Note or concept bridge "{0}" was not found in any scoped graph.', relatedTo),
		};
	}

	// 仅传 `inMoc`
	const mocMatches = contexts.filter(
		(item) => resolvePageSelector(item.snapshot, inMoc!) !== undefined,
	);
	if (mocMatches.length > 1) {
		return { error: formatAmbiguousError(inMoc!, mocMatches) };
	}
	if (mocMatches.length === 1) {
		return { kind: 'single', context: mocMatches[0]! };
	}
	return {
		error: t('MOC page "{0}" was not found in any scoped graph.', inMoc!),
	};
}

/**
 * 执行 `noteFind` 工具。
 */
export async function runNoteFind(
	ctx: McpToolContext,
	input: NoteFindInput,
): Promise<McpToolTextResult> {
	const tags = normalizeTagsInput(input.tags);
	const query = typeof input.query === 'string' ? input.query.trim() || undefined : undefined;
	const relNorm = normalizeSelectorIfPath(input.relatedTo);
	const mocNorm = normalizeSelectorIfPath(input.inMoc);
	const relatedTo = relNorm.value;
	const inMoc = mocNorm.value;

	// 全空检查：直接返回用法提示，绝不倾倒全库。
	if (!query && tags.length === 0 && !relatedTo && !inMoc) {
		return mcpText(renderNoteFind({ mode: 'usage', hits: [] }));
	}

	// 未显式传 graphRoot 时，对绝对路径 / file:// 选择器尝试自动纳管所属图谱。
	const hasExplicitRoot = typeof input.graphRoot === 'string' && input.graphRoot.trim().length > 0;
	if (!hasExplicitRoot) {
		if (relNorm.isAbsolutePath && relatedTo) {
			await tryAutoRegisterForAbsoluteSelector(ctx, relatedTo);
		}
		if (mocNorm.isAbsolutePath && inMoc) {
			await tryAutoRegisterForAbsoluteSelector(ctx, inMoc);
		}
	}

	const scoped = await resolveScopedGraphsForMcp(ctx.graphs, input.graphRoot);
	if ('error' in scoped) {
		return mcpText(scoped.error);
	}
	if (scoped.graphs.length === 0) {
		return mcpText(t('No Tine graph is currently indexed.'));
	}

	await ctx.graphs.refreshStaleAll();

	const limit = Math.max(1, Math.min(Math.trunc(input.limit ?? 20), 50));
	const maxMocDepth = Math.max(1, Math.min(Math.trunc(input.maxMocDepth ?? 3), 5));

	const contexts: LoadedGraphContext[] = scoped.graphs.map((graph) => {
		const { tagTree, mocTree } = loadAssistantTrees(graph.graphRoot);
		const snapshot = buildGraphLinkSnapshot(graph.graphRoot, graph.index);
		return { graph, snapshot, tagTree, mocTree };
	});

	// 刻意省略 hideProperties，使 noteSearch.ts 使用 core/hiddenProperties.ts 的 30+ 项默认集合。
	const baseQuery = {
		query,
		tags,
		tagMode: input.tagMode === 'any' ? ('any' as const) : ('all' as const),
		includeChildren: input.includeChildren === true,
		maxMocDepth,
		includeContent: input.includeContent !== false,
		limit,
	};

	const maxChars = ctx.config.maxOutputChars;

	// 有 `relatedTo` 或 `inMoc` 时先执行严格的单图谱归属与冲突判定。
	if (relatedTo || inMoc) {
		const routed = routeScopedTarget(contexts, relatedTo, inMoc);
		if ('error' in routed) {
			return mcpText(routed.error);
		}
		if (routed.kind === 'concept-multi') {
			const displayNames = buildGraphDisplayNameMap(
				routed.contexts.map((item) => item.graph.graphRoot),
			);
			const perGraphChars = Math.max(1000, Math.floor(maxChars / routed.contexts.length));
			const parts: string[] = [];
			for (const item of routed.contexts) {
				const res = findNotes(item.snapshot, { ...baseQuery, relatedTo }, item.tagTree, item.mocTree);
				const label =
					displayNames.get(normalizeGraphKey(item.graph.graphRoot)) ??
					path.basename(item.graph.graphRoot);
				parts.push(
					`## [${label}]\n${renderNoteFind(res, {
						maxChars: perGraphChars,
						formatPath: (p) => ctx.graphs.formatDisplayPath(p, item.graph.graphRoot),
					})}`,
				);
			}
			return mcpText(truncateText(parts.join('\n\n'), maxChars));
		}

		const item = routed.context;
		const result = findNotes(
			item.snapshot,
			{ ...baseQuery, relatedTo, inMoc },
			item.tagTree,
			item.mocTree,
		);
		const rendered = renderNoteFind(result, {
			maxChars,
			formatPath: (p) => ctx.graphs.formatDisplayPath(p, item.graph.graphRoot),
		});
		return mcpText(truncateText(rendered, maxChars));
	}

	// 单图谱：直接查询并渲染。
	if (contexts.length === 1) {
		const item = contexts[0]!;
		const result = findNotes(item.snapshot, baseQuery, item.tagTree, item.mocTree);
		const rendered = renderNoteFind(result, {
			maxChars,
			formatPath: (p) => ctx.graphs.formatDisplayPath(p, item.graph.graphRoot),
		});
		return mcpText(truncateText(rendered, maxChars));
	}

	// 多图谱联合搜索：按各自 tag-tree.md 展开后代，按 score 降序合并重排后再按 limit 截取。
	const mergedHits: Array<{ hit: NoteFindHit; root: string }> = [];
	const mergedPartial: Array<{ hit: NoteFindHit; root: string }> = [];
	const conceptHints: NonNullable<NoteFindResult['conceptHints']> = [];
	const suggestedTags = new Set<string>();
	let totalHitCount = 0;

	for (const item of contexts) {
		const res = findNotes(item.snapshot, { ...baseQuery, limit: 50 }, item.tagTree, item.mocTree);
		totalHitCount += res.totalHitCount ?? res.hits.length;
		for (const hit of res.hits) {
			mergedHits.push({ hit, root: item.graph.graphRoot });
		}
		for (const pHit of res.fallbackPartialHits ?? []) {
			mergedPartial.push({ hit: pHit, root: item.graph.graphRoot });
		}
		conceptHints.push(...(res.conceptHints ?? []));
		for (const st of res.suggestedTags ?? []) {
			suggestedTags.add(st);
		}
	}

	mergedHits.sort(
		(a, b) => b.hit.score - a.hit.score || a.hit.pageName.localeCompare(b.hit.pageName, 'zh-CN'),
	);
	mergedPartial.sort(
		(a, b) => b.hit.score - a.hit.score || a.hit.pageName.localeCompare(b.hit.pageName, 'zh-CN'),
	);

	const pathOwner = new Map<string, string>();
	for (const entry of [...mergedHits, ...mergedPartial]) {
		if (entry.hit.path) {
			pathOwner.set(entry.hit.path, entry.root);
		}
	}

	const combined: NoteFindResult = {
		mode: 'search',
		totalHitCount,
		hits: mergedHits.slice(0, limit).map((x) => x.hit),
		fallbackPartialHits:
			mergedHits.length === 0 && mergedPartial.length > 0
				? mergedPartial.slice(0, 5).map((x) => x.hit)
				: undefined,
		conceptHints:
			conceptHints.length > 0
				? conceptHints.sort((a, b) => b.refCount - a.refCount).slice(0, 5)
				: undefined,
		suggestedTags: suggestedTags.size > 0 ? [...suggestedTags].slice(0, 6) : undefined,
	};

	const rendered = renderNoteFind(combined, {
		maxChars,
		formatPath: (p) => {
			const owner = pathOwner.get(p);
			return owner ? ctx.graphs.formatDisplayPath(p, owner) : p;
		},
	});
	return mcpText(truncateText(rendered, maxChars));
}
