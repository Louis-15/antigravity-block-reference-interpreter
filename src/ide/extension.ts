/**
 * Antigravity IDE 编辑器扩展入口：专注编辑器 UI 增强（行内渲染、悬停预览、
 * 回车/Shift+Enter、右键复制引用、命令面板、展开全文 Webview、反链徽章与面板）。
 *
 * 多图谱编排由 `GraphRegistry` 统一负责：工作区同时打开多个 Tine / Logseq 图谱时，
 * 全部图谱并行建索引，且各 UI 与命令按当前文档所属图谱精确隔离、绝不串库。
 */

import * as vscode from 'vscode';

import { t } from '../core/i18n';
import { OPEN_BACKLINK_AT_COMMAND, SHOW_BACKLINKS_PANEL_COMMAND } from './backlinkCommands';
import { BacklinkInlayProvider } from './backlinkInlay';
import { BacklinkLensProvider } from './backlinkLens';
import type { BlockRefDeps } from './blockIdService';
import { openBacklinkAt } from './commands/backlinkJump';
import { showBacklinksPanel } from './commands/backlinkPanel';
import { copyBlockEmbedCommand, copyBlockReferenceCommand } from './commands/blockRefCommands';
import {
	expandBlockAtCursor,
	expandBlockById,
	expandCurrentNote,
	showBacklinks,
	showBacklinksAtCursor,
	type CommandDeps,
} from './commands/expandCommands';
import { registerEnterBehavior } from './enterBehavior';
import { GraphRegistry } from './graphRegistry';
import { BlockReferenceHoverProvider } from './hoverProvider';
import { readConfig } from './indexService';
import { BlockReferenceInlineRenderer, describeInlineRenderer } from './inlineRenderer';
import { installTranslator } from './l10nSetup';
import { ReadOnlyContentProvider, VIRTUAL_SCHEME } from './readOnlyContent';
import { VirtualDocumentLinkProvider } from './virtualDocumentLinks';

export function activate(context: vscode.ExtensionContext): void {
	// 必须最先安装：core 层后续所有 t() 调用都依赖它取到当前语言的 bundle。
	installTranslator(context);

	const output = vscode.window.createOutputChannel(t('Block Reference Interpreter'));
	const log = (message: string): void => {
		output.appendLine(message);
	};

	const registry = new GraphRegistry(log);
	context.subscriptions.push(output, registry);

	// 只读虚拟文档：展开内容用它显示，关标签页时不会问「是否保存」。
	const contentProvider = new ReadOnlyContentProvider();
	context.subscriptions.push(contentProvider);
	context.subscriptions.push(
		vscode.workspace.registerFileSystemProvider(VIRTUAL_SCHEME, contentProvider, { isReadonly: true }),
	);

	// 只读文档上的可点击链接（反链面板的块名）。
	context.subscriptions.push(
		vscode.languages.registerDocumentLinkProvider(
			{ scheme: VIRTUAL_SCHEME },
			new VirtualDocumentLinkProvider(contentProvider),
		),
	);
	context.subscriptions.push(
		vscode.workspace.onDidCloseTextDocument((document) => {
			if (document.uri.scheme === VIRTUAL_SCHEME) {
				contentProvider.release(document.uri);
			}
		}),
	);

	const deps: CommandDeps = {
		getGraphForFile: (filePath) => registry.getForFile(filePath),
		getGraphByRoot: (graphRoot) => registry.getByRoot(graphRoot),
		getAllGraphs: () => registry.getAll(),
		getActiveGraph: (preferredFilePath) => registry.getActive(preferredFilePath),
		isMultiGraph: () => registry.isMultiGraph(),
		ensureReady: () => registry.ensureReady(),
		log,
		contentProvider,
	};

	registerCommands(context, registry, deps, output);
	registerHover(context, registry, log);
	registerInlineRenderer(context, registry, log);
	registerBacklinkMarkers(context, registry, log);

	// 回车拆块 + Shift+Enter 块内换行：覆盖工作区所有已注册图谱。
	context.subscriptions.push(
		registerEnterBehavior({
			isIndexedFile: (filePath) => registry.isIndexedFile(filePath),
			log,
		}),
	);

	context.subscriptions.push(
		vscode.workspace.onDidChangeConfiguration((event) => {
			if (!event.affectsConfiguration('tineBlockRef.language')) {
				return;
			}
			installTranslator(context);
			void vscode.window
				.showInformationMessage(
					t('Language changed. Reload the window to apply it to everything already on screen.'),
					t('Reload'),
				)
				.then((picked) => {
					if (picked) {
						void vscode.commands.executeCommand('workbench.action.reloadWindow');
					}
				});
		}),
	);

	// 后台并行初始化工作区全部图谱：不阻塞激活。
	registry.initialize();
}

/** 注册全部命令（与 package.json 的 contributes.commands 一一对应）。 */
function registerCommands(
	context: vscode.ExtensionContext,
	registry: GraphRegistry,
	deps: CommandDeps,
	output: vscode.OutputChannel,
): void {
	const register = (id: string, handler: (...args: unknown[]) => unknown): void => {
		context.subscriptions.push(vscode.commands.registerCommand(id, handler));
	};

	register('blockReferenceInterpreter.expandCurrentNote', () => expandCurrentNote(deps));
	register('blockReferenceInterpreter.expandBlockAtCursor', () => expandBlockAtCursor(deps));
	register('blockReferenceInterpreter.expandBlockById', (uuid, graphRoot) =>
		expandBlockById(
			deps,
			typeof uuid === 'string' ? uuid : undefined,
			typeof graphRoot === 'string' ? graphRoot : undefined,
		),
	);
	register('blockReferenceInterpreter.showBacklinks', (uuid, graphRoot) =>
		showBacklinks(
			deps,
			typeof uuid === 'string' ? uuid : undefined,
			typeof graphRoot === 'string' ? graphRoot : undefined,
		),
	);
	register('blockReferenceInterpreter.showBacklinksAtCursor', () => showBacklinksAtCursor(deps));

	register(SHOW_BACKLINKS_PANEL_COMMAND, (uuid, graphRoot) =>
		showBacklinksPanel(
			deps,
			typeof uuid === 'string' ? uuid : undefined,
			typeof graphRoot === 'string' ? graphRoot : undefined,
		),
	);
	register(OPEN_BACKLINK_AT_COMMAND, (targetPath, line) =>
		openBacklinkAt(
			typeof targetPath === 'string' ? targetPath : '',
			typeof line === 'number' ? line : 0,
		),
	);

	register('blockReferenceInterpreter.rebuildIndex', async () => {
		await vscode.window.withProgress(
			{
				location: vscode.ProgressLocation.Window,
				title: t('Block Reference Interpreter: rebuilding the index'),
			},
			() => registry.rebuildAll({ notify: true }),
		);
	});

	const refDeps: BlockRefDeps = {
		getAllIndices: () => registry.getAll().map((g) => g.index),
		isIndexedFile: (filePath) => registry.isIndexedFile(filePath),
		ensureReady: () => registry.ensureReady(),
		log: (message) => output.appendLine(message),
	};
	register('blockReferenceInterpreter.copyBlockReference', () => copyBlockReferenceCommand(refDeps));
	register('blockReferenceInterpreter.copyBlockEmbed', () => copyBlockEmbedCommand(refDeps));

	register('blockReferenceInterpreter.selectGraphRoot', async () => {
		await registry.selectGraphRoot();
	});

	register('blockReferenceInterpreter.showLog', () => output.show(true));
}

/** 注册悬停预览（按文档所属图谱独立解析）。 */
function registerHover(
	context: vscode.ExtensionContext,
	registry: GraphRegistry,
	log: (message: string) => void,
): void {
	const provider = new BlockReferenceHoverProvider(
		(filePath) => registry.getForFile(filePath),
		() => registry.ensureReady(),
		() => registry.isMultiGraph(),
		log,
	);
	context.subscriptions.push(
		vscode.languages.registerHoverProvider([{ language: 'markdown' }], provider),
	);
	log(t('[Hover] Markdown hover preview provider registered'));
	context.subscriptions.push(
		vscode.workspace.onDidCloseTextDocument((document) => provider.forget(document)),
	);
}

/** 注册行内渲染（按文档所属图谱独立渲染）。 */
function registerInlineRenderer(
	context: vscode.ExtensionContext,
	registry: GraphRegistry,
	log: (message: string) => void,
): void {
	const renderer = new BlockReferenceInlineRenderer(
		(filePath) => registry.getForFile(filePath),
		() => registry.ensureReady(),
		log,
		registry.onDidChange,
	);
	context.subscriptions.push(renderer);

	void registry
		.ensureReady()
		.then(() => renderer.renderAllVisible())
		.catch((error: unknown) => {
			const message = error instanceof Error ? error.message : String(error);
			log(t('[Error] The first inline rendering pass failed: {0}', message));
		});

	log(t('[Render] {0}', describeInlineRenderer()));
}

/**
 * 注册反链标记（右侧行尾徽章或块上方 CodeLens），覆盖工作区全部已注册图谱。
 *
 * 反链常显通过 `package.json` 的 `contributes.configurationDefaults["[markdown]"]`
 * 声明式覆盖 Antigravity IDE 默认的 `offUnlessPressed`；此处仅记录运行期诊断日志。
 */
function registerBacklinkMarkers(
	context: vscode.ExtensionContext,
	registry: GraphRegistry,
	log: (message: string) => void,
): void {
	const anchorDeps = {
		getGraphForFile: (filePath: string) => registry.getForFile(filePath),
		ensureReady: () => registry.ensureReady(),
		isIndexedFile: (filePath: string) => registry.isIndexedFile(filePath),
		log,
	};

	const inlay = new BacklinkInlayProvider(anchorDeps, () => readConfig().backlinkStyle === 'inline');
	const lens = new BacklinkLensProvider(anchorDeps, () => readConfig().backlinkStyle === 'lens');
	context.subscriptions.push(inlay, lens);

	context.subscriptions.push(
		vscode.languages.registerInlayHintsProvider({ language: 'markdown', scheme: 'file' }, inlay),
		vscode.languages.registerCodeLensProvider({ language: 'markdown', scheme: 'file' }, lens),
	);

	const effectiveInlayEnabled = vscode.workspace
		.getConfiguration('editor.inlayHints', { languageId: 'markdown' })
		.get<string>('enabled');
	if (effectiveInlayEnabled && effectiveInlayEnabled !== 'on') {
		log(
			`[Backlinks] 注意：当前 Markdown 的 editor.inlayHints.enabled 为 "${effectiveInlayEnabled}"，` +
				'行尾 🔗 反链徽章可能会被隐藏（按住 Ctrl+Alt 临时显示，或在设置中设为 "on" 恢复常显）。',
		);
	}

	const refreshAll = (): void => {
		inlay.refresh();
		lens.refresh();
	};

	context.subscriptions.push(registry.onDidChange(refreshAll));
	context.subscriptions.push(
		vscode.workspace.onDidChangeConfiguration((event) => {
			if (event.affectsConfiguration('tineBlockRef.backlinks')) {
				refreshAll();
			}
		}),
	);
	context.subscriptions.push(
		vscode.workspace.onDidCloseTextDocument((document) => {
			inlay.forgetDocument(document.uri);
			lens.forgetDocument(document.uri);
		}),
	);

	void registry
		.ensureReady()
		.then(refreshAll)
		.catch((error: unknown) => {
			const message = error instanceof Error ? error.message : String(error);
			log(t('[Error] The first backlink marker refresh failed: {0}', message));
		});

	log(
		t(
			'[Backlinks] Backlink markers registered (badge at the end of the block line; click to open the backlinks panel)',
		),
	);
}

export function deactivate(): void {
	// 资源都在 context.subscriptions 里统一释放，这里无需额外处理。
}
