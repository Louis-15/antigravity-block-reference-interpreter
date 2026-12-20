/**
 * 单图谱纯 Node 文件系统索引服务。
 *
 * 职责：
 * 1. 冷启动并发建索引：复用 `core/graphFiles.ts` 静态目录枚举 + `GraphIndex.rebuild`
 *    并发读取，并严格按 `relativePath` 字典序提交（防止重复 ID 候选顺序抖动）。
 * 2. 重建期间变更排队：复用 `PendingChangeQueue`，避免重建窗口期内的增量更新导致重复登记。
 * 3. 实时同步双保险：
 *    - 后台通过 `fs.watch` 监听 `pages/` 与 `journals/` 的 `.md` 变更（防抖增量更新）；
 *    - 跨文件查询前可调用 `refreshStale()` 做轻量级全目录 `stat` 校验 `mtimeMs`/`size`，
 *      仅重读变动文件，彻底杜绝 watcher 漏事件与脏读；
 *    - 单文件工具通过 `readFileFresh()` 直读磁盘并在检测到变化时顺手刷新索引。
 *
 * 严禁使用 `console.log`：MCP Stdio 模式下 `stdout` 仅用于 JSON-RPC 协议帧，
 * 所有诊断日志必须走 `console.error`。
 */

import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';

import { matchSimpleGlob } from '../core/globMatch';
import {
	listGraphMarkdownFiles,
	type DirectoryEntry,
	type GraphFileEntry,
	type ReadDirectory,
} from '../core/graphFiles';
import { GraphIndex } from '../core/graphIndex';
import { PendingChangeQueue } from '../core/pendingChanges';
import type { IndexStats } from '../core/types';
import { DEFAULT_EXCLUDE, DEFAULT_INCLUDE } from './config';

/** 记录已索引文件的磁盘快照，用于轻量 mtime/size 校验。 */
interface FileSnapshot {
	mtimeMs: number;
	size: number;
}

export interface FsIndexServiceOptions {
	/** 参与索引的相对路径 glob 列表。 */
	include?: readonly string[];
	/** 排除索引的相对路径 glob 列表。 */
	exclude?: readonly string[];
	/** Tab 宽度（大纲缩进计算）。 */
	tabSize?: number;
	/** `fs.watch` 防抖毫秒数。 */
	watchDebounceMs?: number;
	/** 是否在建索引后自动开启 `fs.watch`（默认 true；单测可按需关闭）。 */
	enableWatch?: boolean;
}

/** `refreshStale()` 的执行结果摘要。 */
export interface RefreshStaleResult {
	/** 重新读取并更新索引的文件数。 */
	updated: number;
	/** 从索引中移除的已删除文件数。 */
	removed: number;
}

/** 轻量 `stat` 并发上限，防止 Windows 下同时打开过多句柄。 */
const STAT_CONCURRENCY = 32;

/** 基于 `node:fs/promises` 的目录读取器。 */
const nodeReadDirectory: ReadDirectory = async (absoluteDirectory): Promise<DirectoryEntry[]> => {
	const dirents = await fsp.readdir(absoluteDirectory, { withFileTypes: true });
	return dirents.map((entry) => ({
		name: entry.name,
		isDirectory: entry.isDirectory(),
		isFile: entry.isFile(),
	}));
};

/**
 * 单个 Tine / Logseq 图谱的索引与文件监听服务。
 */
export class FsIndexService {
	/** 已 `path.resolve` 规范化的图谱根目录绝对路径。 */
	readonly graphRoot: string;
	/** 内存块引用索引。 */
	readonly index: GraphIndex;

	private readonly include: readonly string[];
	private readonly exclude: readonly string[];
	private readonly watchDebounceMs: number;
	private readonly enableWatch: boolean;

	/** 绝对路径 → 最近一次已索引时的磁盘快照。 */
	private readonly fileMeta = new Map<string, FileSnapshot>();
	/** 全量重建期间排队的增量变更。 */
	private readonly pendingChanges = new PendingChangeQueue();

	private rebuilding = false;
	private built = false;
	private buildPromise: Promise<IndexStats> | null = null;
	private watchers: fs.FSWatcher[] = [];
	private readonly debounceTimers = new Map<string, NodeJS.Timeout>();
	private disposed = false;

	constructor(graphRoot: string, options: FsIndexServiceOptions = {}) {
		this.graphRoot = path.resolve(graphRoot);
		this.include = options.include ?? DEFAULT_INCLUDE;
		this.exclude = options.exclude ?? DEFAULT_EXCLUDE;
		this.watchDebounceMs = options.watchDebounceMs ?? 250;
		this.enableWatch = options.enableWatch ?? true;
		this.index = new GraphIndex({ tabSize: options.tabSize ?? 4 });
	}

	/** 确保索引至少完成过一次全量构建；并发调用复用同一次构建 Promise。 */
	async ensureBuilt(): Promise<IndexStats> {
		if (this.built && !this.buildPromise) {
			return this.index.getStats();
		}
		if (!this.buildPromise) {
			this.buildPromise = this.rebuild().finally(() => {
				this.buildPromise = null;
			});
		}
		return this.buildPromise;
	}

	/**
	 * 全量重建本图谱索引。
	 *
	 * 严格按 `relativePath` 字典序提交，确保重复 ID 候选与文件列表顺序稳定。
	 */
	async rebuild(): Promise<IndexStats> {
		const listStartedAt = performance.now();
		const entries = await this.enumerateFiles();
		const listMs = performance.now() - listStartedAt;

		// 严格按 relativePath 字典序排列，消除不同文件系统目录遍历顺序差异。
		entries.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
		const filePaths = entries.map((entry) => entry.absolutePath);

		this.rebuilding = true;
		this.fileMeta.clear();

		let stats: IndexStats;
		try {
			stats = await this.index.rebuild(
				filePaths,
				async (absolutePath) => {
					const [content, stat] = await Promise.all([
						fsp.readFile(absolutePath, 'utf8'),
						fsp.stat(absolutePath),
					]);
					this.fileMeta.set(absolutePath, {
						mtimeMs: stat.mtimeMs,
						size: stat.size,
					});
					return content;
				},
				{ listMs },
			);
		} finally {
			this.rebuilding = false;
		}

		this.built = true;

		// 重放重建窗口期内排队的变更。
		await this.drainPendingChanges();

		if (this.enableWatch && !this.disposed && this.watchers.length === 0) {
			this.startWatching();
		}

		return stats;
	}

	/**
	 * 轻量级全目录 `stat` 校验 `mtimeMs` 与 `size`，增量刷新变动文件。
	 *
	 * 用于跨文件查询前消除 `fs.watch` 漏事件导致的脏读。
	 */
	async refreshStale(): Promise<RefreshStaleResult> {
		if (!this.built) {
			await this.ensureBuilt();
			return { updated: 0, removed: 0 };
		}
		if (this.rebuilding) {
			return { updated: 0, removed: 0 };
		}

		const entries = await this.enumerateFiles();
		const currentPaths = new Set<string>();
		for (const entry of entries) {
			currentPaths.add(entry.absolutePath);
		}

		// 1. 移除磁盘上已不存在的文件。
		let removed = 0;
		for (const trackedPath of [...this.fileMeta.keys()]) {
			if (!currentPaths.has(trackedPath)) {
				this.fileMeta.delete(trackedPath);
				this.index.removeFile(trackedPath);
				removed++;
			}
		}

		// 2. 并发 stat 检测新增或 mtime/size 变动的文件。
		const stalePaths: Array<{ absolutePath: string; snapshot: FileSnapshot }> = [];
		let cursor = 0;
		const worker = async (): Promise<void> => {
			for (;;) {
				const idx = cursor++;
				if (idx >= entries.length) {
					return;
				}
				const entry = entries[idx];
				if (!entry) {
					continue;
				}
				try {
					const stat = await fsp.stat(entry.absolutePath);
					const prev = this.fileMeta.get(entry.absolutePath);
					if (!prev || prev.mtimeMs !== stat.mtimeMs || prev.size !== stat.size) {
						stalePaths.push({
							absolutePath: entry.absolutePath,
							snapshot: { mtimeMs: stat.mtimeMs, size: stat.size },
						});
					}
				} catch {
					// 文件在 stat 瞬间被删除：从索引移除。
					if (this.fileMeta.has(entry.absolutePath)) {
						this.fileMeta.delete(entry.absolutePath);
						this.index.removeFile(entry.absolutePath);
						removed++;
					}
				}
			}
		};

		const workerCount = Math.min(STAT_CONCURRENCY, entries.length);
		await Promise.all(Array.from({ length: workerCount }, worker));

		// 按路径字典序稳定更新，避免并发乱序影响重复 ID 顺序。
		stalePaths.sort((a, b) => a.absolutePath.localeCompare(b.absolutePath));

		let updated = 0;
		for (const item of stalePaths) {
			try {
				const content = await fsp.readFile(item.absolutePath, 'utf8');
				this.fileMeta.set(item.absolutePath, item.snapshot);
				this.index.updateFile(item.absolutePath, content);
				updated++;
			} catch {
				// 读取失败（可能刚被删除），跳过。
			}
		}

		return { updated, removed };
	}

	/**
	 * 单文件直读磁盘最新内容，若磁盘快照相对索引已变化则同步刷新索引。
	 *
	 * @returns 文件 UTF-8 文本；若文件不存在则返回 null。
	 */
	async readFileFresh(absolutePath: string): Promise<string | null> {
		const resolved = path.resolve(absolutePath);
		try {
			const [content, stat] = await Promise.all([
				fsp.readFile(resolved, 'utf8'),
				fsp.stat(resolved),
			]);
			const prev = this.fileMeta.get(resolved);
			const changed = !prev || prev.mtimeMs !== stat.mtimeMs || prev.size !== stat.size;
			if (changed && this.isTrackedPath(resolved)) {
				this.fileMeta.set(resolved, { mtimeMs: stat.mtimeMs, size: stat.size });
				if (this.rebuilding) {
					this.pendingChanges.set(resolved, { kind: 'update', content });
				} else {
					this.index.updateFile(resolved, content);
				}
			}
			return content;
		} catch (error) {
			const code = (error as NodeJS.ErrnoException).code;
			if (code === 'ENOENT') {
				if (this.fileMeta.has(resolved)) {
					this.fileMeta.delete(resolved);
					if (this.rebuilding) {
						this.pendingChanges.set(resolved, { kind: 'delete' });
					} else {
						this.index.removeFile(resolved);
					}
				}
				return null;
			}
			throw error;
		}
	}

	/** 判断一个绝对路径是否符合本图谱的 include/exclude 索引规则。 */
	isTrackedPath(absolutePath: string): boolean {
		const relative = path.relative(this.graphRoot, absolutePath).replace(/\\/g, '/');
		if (relative.startsWith('..') || path.isAbsolute(relative)) {
			return false;
		}
		if (!this.include.some((pattern) => matchSimpleGlob(relative, pattern))) {
			return false;
		}
		return !this.exclude.some((pattern) => matchSimpleGlob(relative, pattern));
	}

	/** 释放文件监听器与防抖定时器。 */
	dispose(): void {
		this.disposed = true;
		for (const timer of this.debounceTimers.values()) {
			clearTimeout(timer);
		}
		this.debounceTimers.clear();
		for (const watcher of this.watchers) {
			try {
				watcher.close();
			} catch {
				// 忽略关闭异常。
			}
		}
		this.watchers = [];
		this.pendingChanges.clear();
	}

	/** 枚举图谱下所有符合 include/exclude 规则的 Markdown 文件。 */
	private async enumerateFiles(): Promise<GraphFileEntry[]> {
		return listGraphMarkdownFiles(
			{
				root: this.graphRoot,
				include: this.include,
				exclude: this.exclude,
			},
			nodeReadDirectory,
		);
	}

	/** 对 `pages/` 与 `journals/` 挂载 `fs.watch` 实时监听。 */
	private startWatching(): void {
		const watchDirs = ['pages', 'journals']
			.map((sub) => path.join(this.graphRoot, sub))
			.filter((dir) => {
				try {
					return fs.statSync(dir).isDirectory();
				} catch {
					return false;
				}
			});

		for (const dir of watchDirs) {
			try {
				const watcher = fs.watch(dir, { recursive: true }, (_eventType, filename) => {
					if (this.disposed || !filename) {
						return;
					}
					const fullPath = path.resolve(dir, filename.toString());
					if (!this.isTrackedPath(fullPath)) {
						return;
					}
					this.scheduleFileSync(fullPath);
				});
				watcher.on('error', (err) => {
					console.error(
						`[tine-block-ref] fs.watch 异常 (${dir})，将由 mtime 校验兜底:`,
						err.message,
					);
				});
				this.watchers.push(watcher);
			} catch (err) {
				console.error(
					`[tine-block-ref] 无法挂载 fs.watch (${dir})，将由 mtime 校验兜底:`,
					err instanceof Error ? err.message : String(err),
				);
			}
		}
	}

	/** 防抖调度单个文件的增量同步。 */
	private scheduleFileSync(absolutePath: string): void {
		const existing = this.debounceTimers.get(absolutePath);
		if (existing) {
			clearTimeout(existing);
		}
		const timer = setTimeout(() => {
			this.debounceTimers.delete(absolutePath);
			void this.syncSingleFileFromDisk(absolutePath);
		}, this.watchDebounceMs);
		this.debounceTimers.set(absolutePath, timer);
	}

	/** 从磁盘读取或移除单个文件并更新索引（重建期间自动入队）。 */
	private async syncSingleFileFromDisk(absolutePath: string): Promise<void> {
		if (this.disposed) {
			return;
		}
		try {
			const [content, stat] = await Promise.all([
				fsp.readFile(absolutePath, 'utf8'),
				fsp.stat(absolutePath),
			]);
			this.fileMeta.set(absolutePath, { mtimeMs: stat.mtimeMs, size: stat.size });
			if (this.rebuilding) {
				this.pendingChanges.set(absolutePath, { kind: 'update', content });
			} else {
				this.index.updateFile(absolutePath, content);
			}
		} catch (error) {
			const code = (error as NodeJS.ErrnoException).code;
			if (code === 'ENOENT') {
				this.fileMeta.delete(absolutePath);
				if (this.rebuilding) {
					this.pendingChanges.set(absolutePath, { kind: 'delete' });
				} else {
					this.index.removeFile(absolutePath);
				}
			}
		}
	}

	/** 重放全量重建期间累积的变更。 */
	private async drainPendingChanges(): Promise<void> {
		const items = this.pendingChanges.drain();
		for (const [filePath, change] of items) {
			if (change.kind === 'delete') {
				this.fileMeta.delete(filePath);
				this.index.removeFile(filePath);
				continue;
			}
			if (change.content !== undefined) {
				this.index.updateFile(filePath, change.content);
			} else {
				await this.syncSingleFileFromDisk(filePath);
			}
		}
	}
}
