/**
 * 图谱根目录探测（Antigravity IDE 侧）。
 *
 * 纯探测算法在 `core/graphLocator`；这里负责决定「工作区里有哪些图谱」：
 * 1. 显式配置（`tineBlockRef.graphRoots` 与向后兼容的 `tineBlockRef.graphRoot`）优先；
 * 2. 未配置时，遍历全部 `vscode.workspace.workspaceFolders` 收集所有合法图谱；
 * 3. 无工作区但直接打开单个 `.md` 文件时，通过 `activeTextEditor` 向上探测兜底。
 */

import * as path from 'node:path';

import * as vscode from 'vscode';

import { detectGraphRoot, nodePathProbe } from '../core/graphLocator';
import { t } from '../core/i18n';
import { normalizeGraphKey } from '../core/multiGraph';

/** 探测所需的日志出口。 */
type Logger = (message: string) => void;

/** 按平台规范化 key 去重，保持首次出现的原始路径。 */
function dedupeRoots(roots: readonly string[]): string[] {
	const seen = new Map<string, string>();
	for (const root of roots) {
		const trimmed = root.trim();
		if (!trimmed) {
			continue;
		}
		const key = normalizeGraphKey(trimmed);
		if (!seen.has(key)) {
			seen.set(key, trimmed);
		}
	}
	return [...seen.values()];
}

/**
 * 解析当前应加载的全部图谱根目录列表。
 *
 * 优先级：显式配置（`graphRoots` + `graphRoot`）→ 全部工作区文件夹 → 单文件兜底。
 */
export function resolveGraphRoots(log: Logger): string[] {
	const vscodeConfig = vscode.workspace.getConfiguration('tineBlockRef');
	const configuredList = vscodeConfig
		.get<string[]>('graphRoots', [])
		.map((item) => item.trim())
		.filter((item) => item.length > 0);
	const configuredSingle = vscodeConfig.get<string>('graphRoot', '').trim();

	const explicit = dedupeRoots([
		...configuredList,
		...(configuredSingle ? [configuredSingle] : []),
	]);

	if (explicit.length > 0) {
		for (const dir of explicit) {
			if (!nodePathProbe.isDirectory(dir)) {
				log(
					t(
						'[Warning] The configured graph directory does not exist: {0}\n' +
							'          Run the "Select Tine Graph Directory" command to set it again.',
						dir,
					),
				);
			}
		}
		return explicit;
	}

	const detected: string[] = [];
	for (const folder of vscode.workspace.workspaceFolders ?? []) {
		const root = detectGraphRoot(folder.uri.fsPath, nodePathProbe);
		if (root) {
			detected.push(root);
		}
	}

	// 单文件无工作区兜底：用户直接打开了图谱内的某个 .md 文件。
	if (detected.length === 0) {
		const active = vscode.window.activeTextEditor?.document.uri;
		if (active && active.scheme === 'file') {
			const fromActive = detectGraphRoot(active.fsPath, nodePathProbe);
			if (fromActive) {
				detected.push(fromActive);
			}
		}
	}

	return dedupeRoots(detected);
}

/** 兼容旧单图谱调用：返回第一个解析到的图谱根目录。 */
export function resolveGraphRoot(log: Logger): string | undefined {
	return resolveGraphRoots(log)[0];
}

/** 兼容旧单图谱调用：从当前工作区自动探测第一个图谱根目录。 */
export function detectGraphRootFromWorkspace(): string | undefined {
	const active = vscode.window.activeTextEditor?.document.uri;
	if (active && active.scheme === 'file') {
		const fromActive = detectGraphRoot(active.fsPath, nodePathProbe);
		if (fromActive) {
			return fromActive;
		}
	}

	for (const folder of vscode.workspace.workspaceFolders ?? []) {
		const detected = detectGraphRoot(folder.uri.fsPath, nodePathProbe);
		if (detected) {
			return detected;
		}
	}

	return undefined;
}

/** 判断某路径是否位于当前任一个工作区文件夹之内。 */
export function isUnderAnyWorkspaceFolder(target: string): boolean {
	for (const folder of vscode.workspace.workspaceFolders ?? []) {
		const relative = path.relative(folder.uri.fsPath, target);
		if (!relative.startsWith('..') && !path.isAbsolute(relative)) {
			return true;
		}
	}
	return false;
}
