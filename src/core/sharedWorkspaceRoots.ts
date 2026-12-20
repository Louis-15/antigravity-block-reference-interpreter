/**
 * IDE 扩展 ↔ MCP Server 跨进程共享工作区图谱发现文件（纯 Node，零宿主依赖）。
 *
 * 为什么需要这层共享发现：
 * - Antigravity IDE 编辑器扩展（`.vsix`）能通过 `vscode.workspace.workspaceFolders`
 *   完整拿到多根工作区的全部图谱文件夹；
 * - Antigravity MCP Server 运行在独立 Node 子进程中，若宿主 MCP 客户端未通过
 *   `roots/list` 下发全部多根文件夹（或动态添加文件夹时未发 `list_changed`），
 *   MCP Server 就会漏掉第二个图谱。
 * - 通过一份轻量 JSON 文件同步当前工作区已发现的图谱列表，两侧零配置、跨进程实时对齐。
 */

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { normalizeGraphKey } from './multiGraph';

/** 共享发现文件的 JSON 结构。 */
interface SharedWorkspaceRootsPayload {
	version: 1;
	updatedAt: number;
	roots: string[];
}

/** 读取共享发现文件的结果。 */
export interface SharedWorkspaceRootsReadResult {
	roots: string[];
	mtimeMs: number;
}

/**
 * 获取默认的共享发现文件路径。
 * 优先使用环境变量 `TINE_SHARED_GRAPHS_FILE`（便于测试隔离），
 * 默认落在 `~/.gemini/config/plugins/block-reference-interpreter/.workspace-graphs.json`。
 */
export function getDefaultSharedRootsFilePath(): string {
	const override = process.env.TINE_SHARED_GRAPHS_FILE?.trim();
	if (override) {
		return path.resolve(override);
	}
	return path.join(
		os.homedir(),
		'.gemini',
		'config',
		'plugins',
		'block-reference-interpreter',
		'.workspace-graphs.json',
	);
}

/**
 * 将当前工作区发现的全部图谱根目录写入共享发现文件。
 *
 * 采用写临时文件再 rename 的方式避免并发读到半截 JSON；
 * 任何文件系统异常静默降级，绝不影响 IDE 扩展主流程。
 */
export function writeSharedWorkspaceRoots(
	roots: readonly string[],
	filePath: string = getDefaultSharedRootsFilePath(),
): void {
	const deduped = new Map<string, string>();
	for (const root of roots) {
		const trimmed = root.trim();
		if (!trimmed) {
			continue;
		}
		const key = normalizeGraphKey(trimmed);
		if (!deduped.has(key)) {
			deduped.set(key, trimmed);
		}
	}

	const payload: SharedWorkspaceRootsPayload = {
		version: 1,
		updatedAt: Date.now(),
		roots: [...deduped.values()],
	};

	try {
		const dir = path.dirname(filePath);
		fs.mkdirSync(dir, { recursive: true });
		const serialized = JSON.stringify(payload, null, 2) + '\n';
		const tmpPath = `${filePath}.${process.pid}.tmp`;
		fs.writeFileSync(tmpPath, serialized, 'utf8');
		try {
			fs.renameSync(tmpPath, filePath);
		} catch {
			// Windows 下若目标文件被短时占用，退回直接覆写并清理临时文件。
			fs.writeFileSync(filePath, serialized, 'utf8');
			try {
				fs.unlinkSync(tmpPath);
			} catch {
				// 忽略清理异常。
			}
		}
	} catch {
		// 静默降级，绝不阻断 IDE 扩展索引流程。
	}
}

/**
 * 读取共享发现文件中的图谱根目录列表与文件 `mtimeMs`。
 * 文件不存在或内容损坏时安全返回空列表。
 */
export function readSharedWorkspaceRoots(
	filePath: string = getDefaultSharedRootsFilePath(),
): SharedWorkspaceRootsReadResult {
	try {
		const stat = fs.statSync(filePath);
		const raw = fs.readFileSync(filePath, 'utf8');
		const parsed: unknown = JSON.parse(raw);
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
			return { roots: [], mtimeMs: stat.mtimeMs };
		}
		const rawRoots = (parsed as { roots?: unknown }).roots;
		if (!Array.isArray(rawRoots)) {
			return { roots: [], mtimeMs: stat.mtimeMs };
		}
		const deduped = new Map<string, string>();
		for (const item of rawRoots) {
			if (typeof item !== 'string') {
				continue;
			}
			const trimmed = item.trim();
			if (!trimmed) {
				continue;
			}
			const key = normalizeGraphKey(trimmed);
			if (!deduped.has(key)) {
				deduped.set(key, trimmed);
			}
		}
		return { roots: [...deduped.values()], mtimeMs: stat.mtimeMs };
	} catch {
		return { roots: [], mtimeMs: 0 };
	}
}
