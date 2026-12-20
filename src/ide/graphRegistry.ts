/**
 * 工作区多图谱编排器（Antigravity IDE 扩展侧）。
 *
 * 职责：
 * 1. 管理工作区内所有 Tine / Logseq 图谱的 `IndexService` 实例（并行建索引、增量增删）；
 * 2. 只注册 **1 份** 全局工作区/配置/文档监听器，按文件所属图谱精准分发给对应 `IndexService`；
 * 3. 多图谱全量初始化或重建后统一弹 **1 次** 汇总通知，避免连弹多个弹窗；
 * 4. 向所有编辑器 Provider 与命令提供按文件/按根精确隔离的路由接口。
 */

import * as path from 'node:path';

import * as vscode from 'vscode';

import type { GraphIndex } from '../core/graphIndex';
import { detectGraphRoot, nodePathProbe } from '../core/graphLocator';
import { t } from '../core/i18n';
import { findOwningGraphRoot, normalizeGraphKey } from '../core/multiGraph';
import { writeSharedWorkspaceRoots } from '../core/sharedWorkspaceRoots';
import type { IndexStats } from '../core/types';
import { readConfig } from './config';
import { resolveGraphRoots } from './graphRootResolver';
import { IndexService } from './indexService';

/** 单个已注册图谱的对外句柄。 */
export interface GraphHandle {
	/** 图谱根目录绝对路径。 */
	root: string;
	/** 图谱文件夹名（多图谱展示前缀用）。 */
	name: string;
	/** 该图谱独立的内存索引。 */
	index: GraphIndex;
	/** 该图谱独立的索引服务。 */
	service: IndexService;
}

interface RegisteredEntry {
	handle: GraphHandle;
	changeSub: vscode.Disposable;
}

export class GraphRegistry implements vscode.Disposable {
	/** 归一化 key → 已注册图谱条目。 */
	private readonly entries = new Map<string, RegisteredEntry>();
	private readonly disposables: vscode.Disposable[] = [];
	private readonly changeEmitter = new vscode.EventEmitter<void>();

	private listenersAttached = false;
	private readyPromise: Promise<void> | undefined;
	private disposed = false;

	/** 任意图谱索引发生变化时触发，驱动行内渲染与反链徽章刷新。 */
	readonly onDidChange = this.changeEmitter.event;

	constructor(private readonly log: (message: string) => void) {}

	/** 后台初始化：挂载全局唯一监听器，并并发构建工作区全部图谱索引。 */
	initialize(): void {
		this.attachGlobalListeners();
		this.readyPromise = this.syncGraphs(true).catch((error: unknown) => {
			const message = error instanceof Error ? error.message : String(error);
			this.log(t('[Error] Failed to initialise the index: {0}', message));
		});
	}

	/** 等待当前初始化或图谱同步完成。 */
	async ensureReady(): Promise<void> {
		if (!this.readyPromise) {
			this.initialize();
		}
		await this.readyPromise;
	}

	/** 按最深前缀匹配找出文件所属的已注册图谱。 */
	getForFile(filePath: string): GraphHandle | undefined {
		if (this.entries.size === 0) {
			return undefined;
		}
		const roots = [...this.entries.values()].map((entry) => entry.handle.root);
		const matchedRoot = findOwningGraphRoot(filePath, roots);
		if (!matchedRoot) {
			return undefined;
		}
		return this.entries.get(normalizeGraphKey(matchedRoot))?.handle;
	}

	/** 按图谱根目录精确查找已注册图谱。 */
	getByRoot(graphRoot: string): GraphHandle | undefined {
		return this.entries.get(normalizeGraphKey(graphRoot))?.handle;
	}

	/** 返回全部已注册图谱（按路径字典序稳定排列）。 */
	getAll(): GraphHandle[] {
		return [...this.entries.values()]
			.map((entry) => entry.handle)
			.sort((a, b) => a.root.localeCompare(b.root));
	}

	/**
	 * 获取当前活动图谱：优先 `preferredFilePath` → 当前活动编辑器 → 第一个已注册图谱。
	 */
	getActive(preferredFilePath?: string): GraphHandle | undefined {
		if (preferredFilePath) {
			const matched = this.getForFile(preferredFilePath);
			if (matched) {
				return matched;
			}
		}
		const activeUri = vscode.window.activeTextEditor?.document.uri;
		if (activeUri && activeUri.scheme === 'file') {
			const matched = this.getForFile(activeUri.fsPath);
			if (matched) {
				return matched;
			}
		}
		return this.getAll()[0];
	}

	/** 当前是否同时加载了多个图谱。 */
	isMultiGraph(): boolean {
		return this.entries.size > 1;
	}

	/** 判断文件是否属于任一已注册图谱的索引范围。 */
	isIndexedFile(filePath: string): boolean {
		const handle = this.getForFile(filePath);
		return handle ? handle.service.isIndexedFile(filePath) : false;
	}

	/** 并发重建全部已注册图谱，完成后统一弹 1 次汇总通知。 */
	async rebuildAll(options: { notify?: boolean } = {}): Promise<void> {
		if (this.entries.size === 0) {
			await this.syncGraphs(options.notify !== false);
			return;
		}

		const startedAt = Date.now();
		const handles = this.getAll();
		const statsList = await Promise.all(
			handles.map((handle) => handle.service.rebuild({ notify: false })),
		);

		if (options.notify !== false) {
			this.notifySummary(handles, statsList, Date.now() - startedAt);
		}
	}

	/** 手动选择图谱根目录（向后兼容原命令：写入 `tineBlockRef.graphRoot`）。 */
	async selectGraphRoot(): Promise<void> {
		const picked = await vscode.window.showOpenDialog({
			canSelectFolders: true,
			canSelectFiles: false,
			canSelectMany: false,
			openLabel: t('Set as Tine graph root'),
			title: t('Select the Tine graph folder that contains pages/ and logseq/'),
		});

		const folder = picked?.[0];
		if (!folder) {
			return;
		}

		await vscode.workspace
			.getConfiguration('tineBlockRef')
			.update('graphRoot', folder.fsPath, vscode.ConfigurationTarget.Global);
		await this.syncGraphs(true);
	}

	/**
	 * 增量同步工作区图谱集合：
	 * - 已有图谱保留不销毁；
	 * - 已移除图谱释放并清理；
	 * - 新增图谱并发建索引；
	 * 全部完成后统一触发变更事件与 1 次汇总通知。
	 */
	private async syncGraphs(notify: boolean): Promise<void> {
		if (this.disposed) {
			return;
		}

		const roots = resolveGraphRoots(this.log);
		const desired = new Map<string, string>();
		for (const root of roots) {
			desired.set(normalizeGraphKey(root), root);
		}

		let removedAny = false;
		for (const [key, entry] of [...this.entries.entries()]) {
			if (!desired.has(key)) {
				entry.changeSub.dispose();
				entry.handle.service.dispose();
				this.entries.delete(key);
				removedAny = true;
			}
		}

		const newlyAdded: GraphHandle[] = [];
		for (const [key, root] of desired.entries()) {
			if (this.entries.has(key)) {
				continue;
			}
			const service = new IndexService(root, this.log);
			const handle: GraphHandle = {
				root,
				name: path.basename(root),
				index: service.getIndex(),
				service,
			};
			const changeSub = service.onDidChange(() => this.changeEmitter.fire());
			this.entries.set(key, { handle, changeSub });
			newlyAdded.push(handle);
		}

		if (this.entries.size === 0) {
			this.log(
				t(
					'[Info] No Tine graph root found.\n' +
						'        Open a note vault folder that contains both pages/ and logseq/ and it will be detected automatically;\n' +
						'        you can also specify it manually with the "Select Tine Graph Directory" command.',
				),
			);
			if (removedAny) {
				this.changeEmitter.fire();
			}
			return;
		}

		if (newlyAdded.length === 0) {
			if (removedAny) {
				this.changeEmitter.fire();
			}
			writeSharedWorkspaceRoots(this.getAll().map((g) => g.root));
			return;
		}

		const startedAt = Date.now();
		const statsList = await Promise.all(
			newlyAdded.map((handle) => handle.service.initialize()),
		);

		// 同步当前工作区已发现的全部图谱根给同仓 MCP Server，消除多根工作区跨进程脱节。
		writeSharedWorkspaceRoots(this.getAll().map((g) => g.root));

		if (notify) {
			this.notifySummary(newlyAdded, statsList, Date.now() - startedAt);
		}
	}

	/** 单图谱/多图谱统一汇总通知（只弹 1 次）。 */
	private notifySummary(
		handles: readonly GraphHandle[],
		statsList: readonly IndexStats[],
		wallElapsedMs: number,
	): void {
		if (!readConfig().showIndexNotification || handles.length === 0) {
			return;
		}

		const totalFiles = statsList.reduce((sum, s) => sum + s.fileCount, 0);
		const totalIds = statsList.reduce((sum, s) => sum + s.idBlockCount, 0);
		const totalRefs = statsList.reduce((sum, s) => sum + s.referenceCount, 0);

		if (totalFiles === 0 && handles.length === 1) {
			void vscode.window.showWarningMessage(
				t(
					'Block Reference Interpreter: no notes found in the graph directory ({0}). Please check the graph directory setting.',
					handles[0]!.root,
				),
			);
			return;
		}

		const seconds = (wallElapsedMs / 1000).toFixed(1);
		if (handles.length === 1) {
			void vscode.window.showInformationMessage(
				t(
					'Block reference index built: {0} files / {1} blocks with ID / {2} references ({3}s)',
					totalFiles,
					totalIds,
					totalRefs,
					seconds,
				),
			);
			return;
		}

		void vscode.window.showInformationMessage(
			t(
				'Block reference index built across {0} graphs: {1} files / {2} blocks with ID / {3} references ({4}s)',
				handles.length,
				totalFiles,
				totalIds,
				totalRefs,
				seconds,
			),
		);
	}

	/** 只挂载 1 份全局工作区、配置与文档监听器。 */
	private attachGlobalListeners(): void {
		if (this.listenersAttached) {
			return;
		}
		this.listenersAttached = true;

		this.disposables.push(
			vscode.workspace.onDidChangeWorkspaceFolders(() => {
				this.readyPromise = this.syncGraphs(true);
			}),
			vscode.workspace.onDidChangeConfiguration((event) => {
				const rootsChanged =
					event.affectsConfiguration('tineBlockRef.graphRoot') ||
					event.affectsConfiguration('tineBlockRef.graphRoots');
				const scopeChanged =
					event.affectsConfiguration('tineBlockRef.include') ||
					event.affectsConfiguration('tineBlockRef.exclude');

				if (rootsChanged) {
					this.readyPromise = this.syncGraphs(true);
				} else if (scopeChanged) {
					this.readyPromise = this.rebuildAll({ notify: true });
				}
			}),
			vscode.workspace.onDidChangeTextDocument((event) => {
				if (event.contentChanges.length === 0) {
					return;
				}
				const handle = this.getForFile(event.document.uri.fsPath);
				handle?.service.handleDocumentChanged(event.document);
			}),
			vscode.workspace.onDidCloseTextDocument((document) => {
				if (document.uri.scheme !== 'file') {
					return;
				}
				const handle = this.getForFile(document.uri.fsPath);
				handle?.service.handleDocumentClosed(document);
			}),
			// 单文件无工作区场景：用户打开了一个图谱内 .md 文件且当前无已注册图谱时自动纳管。
			vscode.window.onDidChangeActiveTextEditor((editor) => {
				if (this.entries.size > 0 || !editor || editor.document.uri.scheme !== 'file') {
					return;
				}
				if (detectGraphRoot(editor.document.uri.fsPath, nodePathProbe)) {
					this.readyPromise = this.syncGraphs(true);
				}
			}),
		);
	}

	dispose(): void {
		this.disposed = true;
		for (const entry of this.entries.values()) {
			entry.changeSub.dispose();
			entry.handle.service.dispose();
		}
		this.entries.clear();
		this.changeEmitter.dispose();
		for (const disposable of this.disposables) {
			disposable.dispose();
		}
		this.disposables.length = 0;
	}
}
