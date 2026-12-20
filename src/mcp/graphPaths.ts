/**
 * MCP 图谱路径规范化与存在性判断辅助函数（纯 Node，零宿主依赖）。
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * 把 `file://` URI 或普通路径转为本地绝对路径；无法解析时返回 null。
 */
export function normalizeRootInput(raw: string): string | null {
	const trimmed = raw.trim();
	if (!trimmed) {
		return null;
	}
	if (trimmed.startsWith('file://')) {
		try {
			return path.resolve(fileURLToPath(trimmed));
		} catch {
			return null;
		}
	}
	return path.resolve(trimmed);
}

/**
 * 生成跨平台路径比较键（Windows 下统一转小写，防止同一图谱被重复索引两次）。
 */
export function pathKey(target: string): string {
	const resolved = path.resolve(target);
	return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/** 判断 `candidate` 是否位于 `root` 目录内（含等于 `root`）。 */
export function isPathInside(candidate: string, root: string): boolean {
	const rel = path.relative(root, candidate);
	return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** 判断路径是否已存在且为普通文件。 */
export function isExistingFile(filePath: string): boolean {
	try {
		return fs.statSync(filePath).isFile();
	} catch {
		return false;
	}
}
