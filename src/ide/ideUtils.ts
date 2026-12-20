/**
 * IDE 编辑器 UI 共享工具函数（原 `src/vscode/tools/common.ts` 中被 UI/命令复用的纯辅助函数）。
 */

import * as path from 'node:path';

/** 规范化块 UUID（剥除首尾引号、空白与一层半角/全角双括号，并转小写）。 */
export function normalizeUuid(input: string): string {
	let value = input.trim().replace(/^["'`]+|["'`]+$/g, '');
	if (value.startsWith('((') && value.endsWith('))')) {
		value = value.slice(2, -2);
	} else if (value.startsWith('（（') && value.endsWith('））')) {
		value = value.slice(2, -2);
	}
	return value.trim().toLowerCase();
}

/** 把绝对路径转为相对图谱根的简洁展示路径。 */
export function toDisplayPath(absolutePath: string, graphRoot: string | undefined): string {
	if (!graphRoot) {
		return absolutePath.replace(/\\/g, '/');
	}
	const relative = path.relative(graphRoot, absolutePath).replace(/\\/g, '/');
	return relative.startsWith('..') ? absolutePath.replace(/\\/g, '/') : relative;
}

/** 把命令参数编码为 VS Code / Antigravity command URI 的 query 字符串。 */
export function encodeCommandArgs(args: unknown[]): string {
	return encodeURIComponent(JSON.stringify(args));
}
