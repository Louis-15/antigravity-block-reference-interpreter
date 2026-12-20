/**
 * 工作区全图谱预索引管理器与多图谱联合路由。
 *
 * 设计目标（对应施工计划 3.2 节）：
 * 1. 单图谱零额外开销，多图谱（例如同时打开网文创作理论库 + 当前小说库）零漏查。
 * 2. 启动或 `roots/list` 变更时，对工作区内所有 Tine / Logseq 图谱一次性全量建索引并挂监听。
 * 3. 统一处理路径路由：
 *    - 绝对路径：精准匹配所属图谱；若尚未登记但属于合法图谱，自动纳管并建索引；
 *    - 相对路径：单图谱直接匹配；多图谱唯一命中则路由；多图谱同名相对路径冲突时
 *      明确报错并列出全部完整候选路径，防止误读错库。
 * 4. 展示路径格式：单图谱输出 `pages/foo.md`，多图谱输出 `[图谱文件夹名] pages/foo.md`。
 */

import * as path from 'node:path';

import { detectGraphRoot, isGraphRoot } from '../core/graphLocator';
import {
	getDefaultSharedRootsFilePath,
	readSharedWorkspaceRoots,
} from '../core/sharedWorkspaceRoots';
import { FsIndexService, type FsIndexServiceOptions } from './fsIndexService';
import { isExistingFile, isPathInside, normalizeRootInput, pathKey } from './graphPaths';

export { normalizeRootInput } from './graphPaths';

/** `resolveFileTarget` 的返回类型。 */
export type ResolveFileTargetResult =
	| {
			graph: FsIndexService;
			absolutePath: string;
			displayPath: string;
	  }
	| {
			error: string;
	  };

export interface GraphManagerOptions extends FsIndexServiceOptions {
	/** 初始兜底图谱根目录列表（来自 `TINE_GRAPH_ROOTS` 或 `config.json`）。 */
	initialRoots?: readonly string[];
	/** 当 roots 与 initialRoots 均为空时，用于探测兜底图谱的当前工作目录（默认 `process.cwd()`）。 */
	fallbackCwd?: string;
	/**
	 * IDE 扩展同步写入的共享发现文件路径。
	 * 默认读取 `getDefaultSharedRootsFilePath()`；传 `null` 可在隔离单测中禁用。
	 */
	sharedRootsFile?: string | null;
	/** 可选回调：用于节流刷新 MCP 客户端的 `roots/list`（解决宿主不发 list_changed 通知的问题）。 */
	refreshClientRoots?: () => Promise<string[]>;
}

/**
 * 工作区多图谱管理器。
 */
export class GraphManager {
	/** 规范化 key → 单图谱索引服务。 */
	private readonly graphs = new Map<string, FsIndexService>();
	private readonly serviceOptions: FsIndexServiceOptions;
	private readonly initialRoots: readonly string[];
	private readonly fallbackCwd: string;
	private readonly sharedRootsFile: string | null;
	private readonly refreshClientRoots?: () => Promise<string[]>;

	private initialized = false;
	private initPromise: Promise<void> | null = null;
	private lastSharedMtimeMs = -1;
	private lastClientRootsCheckAt = 0;

	constructor(options: GraphManagerOptions = {}) {
		this.initialRoots = options.initialRoots ?? [];
		this.fallbackCwd = options.fallbackCwd ?? process.cwd();
		this.sharedRootsFile =
			options.sharedRootsFile === undefined
				? getDefaultSharedRootsFilePath()
				: options.sharedRootsFile;
		this.refreshClientRoots = options.refreshClientRoots;
		this.serviceOptions = {
			include: options.include,
			exclude: options.exclude,
			tabSize: options.tabSize,
			watchDebounceMs: options.watchDebounceMs,
			enableWatch: options.enableWatch,
		};
	}

	/**
	 * 确保初始图谱发现与全量索引构建完成。
	 *
	 * 若外部尚未调用 `syncFromRoots`，则按 `initialRoots` → `fallbackCwd` 顺序兜底发现图谱。
	 */
	async ensureReady(): Promise<void> {
		if (this.initialized) {
			return;
		}
		if (!this.initPromise) {
			const seeds =
				this.initialRoots.length > 0 ? [...this.initialRoots] : [this.fallbackCwd];
			this.initPromise = this.syncFromRoots(seeds)
				.then(() => {
					this.initialized = true;
				})
				.finally(() => {
					this.initPromise = null;
				});
		}
		return this.initPromise;
	}

	/**
	 * 按最新工作区根目录列表增删图谱索引（移除已关闭的，新增刚打开的）。
	 *
	 * 对每个输入路径：先用 `detectGraphRoot` 向上探测；若本身不是图谱但包含直接子图谱，
	 * 也会跳过非图谱目录，只为真正的 Tine / Logseq 图谱建立索引。
	 */
	async syncFromRoots(roots: readonly string[]): Promise<void> {
		const desiredRoots = new Map<string, string>();
		for (const raw of roots) {
			const normalized = normalizeRootInput(raw);
			if (!normalized) {
				continue;
			}
			const detected = detectGraphRoot(normalized);
			if (detected) {
				desiredRoots.set(pathKey(detected), path.resolve(detected));
			}
		}

		// 移除已从工作区关闭的图谱，并释放其 watcher。
		for (const [key, service] of [...this.graphs.entries()]) {
			if (!desiredRoots.has(key)) {
				service.dispose();
				this.graphs.delete(key);
			}
		}

		// 新增刚打开的图谱并并发构建索引。
		const newlyAdded: FsIndexService[] = [];
		for (const [key, rootPath] of desiredRoots.entries()) {
			if (!this.graphs.has(key)) {
				const service = new FsIndexService(rootPath, this.serviceOptions);
				this.graphs.set(key, service);
				newlyAdded.push(service);
			}
		}

		this.initialized = true;

		if (newlyAdded.length > 0) {
			await Promise.all(newlyAdded.map((service) => service.ensureBuilt()));
		}
	}

	/**
	 * 动态纳管单个图谱根（用于收到指向未登记图谱的绝对路径时自动兜底）。
	 */
	async registerGraphRoot(graphRoot: string): Promise<FsIndexService> {
		const resolved = path.resolve(graphRoot);
		const key = pathKey(resolved);
		const existing = this.graphs.get(key);
		if (existing) {
			await existing.ensureBuilt();
			return existing;
		}
		const service = new FsIndexService(resolved, this.serviceOptions);
		this.graphs.set(key, service);
		await service.ensureBuilt();
		return service;
	}

	/**
	 * 从外部发现渠道增量纳管图谱：
	 * 1. 读取 IDE 扩展写入的共享发现文件（按 `mtimeMs` 缓存，未变几乎 0 开销）；
	 * 2. 若注入了 `refreshClientRoots`，每 2 秒最多节流重查一次 MCP `roots/list`。
	 */
	async syncExternalDiscoveries(): Promise<void> {
		const candidates: string[] = [];

		if (this.sharedRootsFile !== null) {
			const shared = readSharedWorkspaceRoots(this.sharedRootsFile);
			if (shared.mtimeMs > 0 && shared.mtimeMs !== this.lastSharedMtimeMs) {
				this.lastSharedMtimeMs = shared.mtimeMs;
				candidates.push(...shared.roots);
			}
		}

		const now = Date.now();
		if (this.refreshClientRoots && now - this.lastClientRootsCheckAt >= 2000) {
			this.lastClientRootsCheckAt = now;
			try {
				const uris = await this.refreshClientRoots();
				candidates.push(...uris);
			} catch {
				// 静默忽略，已有图谱不受影响。
			}
		}

		if (candidates.length === 0) {
			return;
		}

		const toRegister: string[] = [];
		for (const raw of candidates) {
			const normalized = normalizeRootInput(raw);
			if (!normalized) {
				continue;
			}
			const detected = detectGraphRoot(normalized);
			if (detected && !this.graphs.has(pathKey(detected))) {
				toRegister.push(detected);
			}
		}

		if (toRegister.length > 0) {
			await Promise.all(toRegister.map((root) => this.registerGraphRoot(root)));
		}
	}

	/**
	 * 异步获取目标图谱列表：
	 * - 自动合并外部发现（共享发现文件 + 节流 MCP roots）；
	 * - 若显式传入了尚未登记但合法的 `graphRoot`，自动纳管并建索引，绝不误报未索引。
	 */
	async ensureGraphs(graphRoot?: string): Promise<FsIndexService[]> {
		await this.ensureReady();
		await this.syncExternalDiscoveries();

		if (graphRoot && graphRoot.trim().length > 0) {
			const existing = this.getGraphs(graphRoot);
			if (existing.length > 0) {
				return existing;
			}
			const normalized = normalizeRootInput(graphRoot);
			if (normalized) {
				const detected = detectGraphRoot(normalized);
				if (detected && isGraphRoot(detected)) {
					const service = await this.registerGraphRoot(detected);
					return [service];
				}
			}
			return [];
		}

		return this.getGraphs();
	}

	/** 对所有已索引图谱执行轻量 `mtime` 校验并增量刷新变动文件。 */
	async refreshStaleAll(): Promise<void> {
		await this.syncExternalDiscoveries();
		await Promise.all([...this.graphs.values()].map((service) => service.refreshStale()));
	}

	/**
	 * 获取目标图谱列表。
	 *
	 * - 传了 `graphRoot`：只返回匹配的单库（支持传入图谱根或其内部路径）；找不到返回空数组。
	 * - 未传 `graphRoot`：返回全部已索引图谱（按 graphRoot 字典序稳定排列）。
	 */
	getGraphs(graphRoot?: string): FsIndexService[] {
		if (graphRoot && graphRoot.trim().length > 0) {
			const normalized = normalizeRootInput(graphRoot);
			if (!normalized) {
				return [];
			}
			const direct = this.graphs.get(pathKey(normalized));
			if (direct) {
				return [direct];
			}
			// 兼容用户传入图谱子目录或图谱文件夹名。
			const detected = detectGraphRoot(normalized);
			if (detected) {
				const matched = this.graphs.get(pathKey(detected));
				if (matched) {
					return [matched];
				}
			}
			return [];
		}
		return [...this.graphs.values()].sort((a, b) => a.graphRoot.localeCompare(b.graphRoot));
	}

	/**
	 * 格式化对外展示路径：
	 * - 单图谱：`pages/foo.md`
	 * - 多图谱：`[图谱文件夹名] pages/foo.md`
	 */
	formatDisplayPath(absolutePath: string, graphRoot: string): string {
		const relative = path.relative(graphRoot, absolutePath).replace(/\\/g, '/');
		if (this.graphs.size <= 1) {
			return relative;
		}
		const graphName = path.basename(graphRoot);
		return `[${graphName}] ${relative}`;
	}

	/**
	 * 统一解析工具入参的 `filePath`（支持绝对路径、相对路径、`file://` URI 与可选 `graphRoot`）。
	 */
	async resolveFileTarget(
		filePath: string,
		graphRoot?: string,
	): Promise<ResolveFileTargetResult> {
		await this.ensureReady();
		await this.syncExternalDiscoveries();
		if (graphRoot && graphRoot.trim().length > 0) {
			await this.ensureGraphs(graphRoot);
		}

		const trimmed = filePath.trim();
		if (!trimmed) {
			return { error: '文件路径不能为空。' };
		}

		// 情况 1：绝对路径（或 file:// URI）。
		const isFileUri = trimmed.startsWith('file://');
		if (isFileUri || path.isAbsolute(trimmed)) {
			const absPath = normalizeRootInput(trimmed);
			if (!absPath) {
				return { error: `无法解析文件路径：${filePath}` };
			}
			// 优先匹配已登记图谱。
			for (const graph of this.getGraphs(graphRoot)) {
				if (isPathInside(absPath, graph.graphRoot)) {
					return {
						graph,
						absolutePath: absPath,
						displayPath: this.formatDisplayPath(absPath, graph.graphRoot),
					};
				}
			}
			// 未登记但属于合法 Tine/Logseq 图谱：自动纳管并建索引。
			if (!graphRoot) {
				const detected = detectGraphRoot(absPath);
				if (detected && isGraphRoot(detected)) {
					const graph = await this.registerGraphRoot(detected);
					return {
						graph,
						absolutePath: absPath,
						displayPath: this.formatDisplayPath(absPath, graph.graphRoot),
					};
				}
			}
			return {
				error: `文件不在任何已识别的 Tine / Logseq 图谱中：${absPath}`,
			};
		}

		// 情况 2：相对路径。
		const candidateGraphs = this.getGraphs(graphRoot);
		if (candidateGraphs.length === 0) {
			return {
				error: graphRoot
					? `未找到指定的图谱根目录：${graphRoot}`
					: '当前工作区未发现任何 Tine / Logseq 图谱。请传入绝对路径或通过 TINE_GRAPH_ROOTS 指定图谱根目录。',
			};
		}

		// 单图谱（或已通过 graphRoot 限定为单图谱）：直接解析。
		if (candidateGraphs.length === 1) {
			const graph = candidateGraphs[0]!;
			const absPath = path.resolve(graph.graphRoot, trimmed);
			if (!isPathInside(absPath, graph.graphRoot)) {
				return { error: `相对路径越界，超出图谱根目录：${filePath}` };
			}
			return {
				graph,
				absolutePath: absPath,
				displayPath: this.formatDisplayPath(absPath, graph.graphRoot),
			};
		}

		// 多图谱相对路径：逐库探测存在性，唯一命中才路由，多库同名冲突时明确报错。
		const matches: Array<{ graph: FsIndexService; absolutePath: string }> = [];
		for (const graph of candidateGraphs) {
			const absPath = path.resolve(graph.graphRoot, trimmed);
			if (isPathInside(absPath, graph.graphRoot) && isExistingFile(absPath)) {
				matches.push({ graph, absolutePath: absPath });
			}
		}

		if (matches.length === 1) {
			const hit = matches[0]!;
			return {
				graph: hit.graph,
				absolutePath: hit.absolutePath,
				displayPath: this.formatDisplayPath(hit.absolutePath, hit.graph.graphRoot),
			};
		}

		if (matches.length > 1) {
			const candidatesText = matches.map((m) => `- ${m.absolutePath}`).join('\n');
			return {
				error: `相对路径 "${filePath}" 在多个图谱中同时存在，请改传完整绝对路径或指定 graphRoot：\n${candidatesText}`,
			};
		}

		const rootsText = candidateGraphs.map((g) => `- ${g.graphRoot}`).join('\n');
		return {
			error: `在当前已索引的图谱中未找到相对路径 "${filePath}"：\n${rootsText}`,
		};
	}

	/** 释放所有图谱索引服务与文件监听。 */
	dispose(): void {
		for (const service of this.graphs.values()) {
			service.dispose();
		}
		this.graphs.clear();
		this.initialized = false;
	}
}
