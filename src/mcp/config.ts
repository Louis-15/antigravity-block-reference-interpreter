/**
 * MCP Server 运行时配置加载器。
 *
 * 配置来源优先级（高 → 低）：
 * 1. 环境变量（`TINE_GRAPH_ROOTS`、`TINE_BLOCK_REF_LANG`、`TINE_PLUGIN_DATA`）与 CLI 参数（`--data-dir=...`）
 * 2. `${PLUGIN_DATA}/config.json`（可选的用户持久化配置）
 * 3. 内置默认值
 *
 * 所有解析均采用容错降级：配置缺失或损坏时回退默认值并写 `console.error`，
 * 绝不阻塞 MCP Server 启动，也绝不向 `stdout` 输出任何内容。
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

/** 语言偏好设置。 */
export type LangPreference = 'auto' | 'zh-cn' | 'en';

/** MCP Server 运行时配置。 */
export interface McpConfig {
	/** 插件数据目录（由 `--data-dir=` 或 `TINE_PLUGIN_DATA` 传入，可为空）。 */
	dataDir?: string;
	/** 显式配置的图谱根目录列表（作为 MCP roots 不可用时的兜底或补充）。 */
	graphRoots: string[];
	/** 界面语言偏好。 */
	lang: LangPreference;
	/** 参与索引的相对路径 glob 列表。 */
	include: string[];
	/** 排除索引的相对路径 glob 列表。 */
	exclude: string[];
	/** Tab 宽度（用于大纲缩进计算，默认 4）。 */
	tabSize: number;
	/** 递归展开块引用的默认最大深度。 */
	maxDepth: number;
	/** 新工具（`tagList` / `noteFind`）输出字符预算上限，默认 20000。 */
	maxOutputChars: number;
	/** `fs.watch` 文件变更防抖时长（毫秒）。 */
	watchDebounceMs: number;
}

/** 默认索引包含模式，与原 VS Code 扩展保持一致。 */
export const DEFAULT_INCLUDE: readonly string[] = ['pages/**/*.md', 'journals/**/*.md'];

/** 默认索引排除模式，跳过回收站、备份、大纲助手配置目录与常见无关目录。 */
export const DEFAULT_EXCLUDE: readonly string[] = [
	'**/.tine-trash/**',
	'**/logseq/bak/**',
	'**/outline-assistant/**',
	'**/node_modules/**',
	'**/.git/**',
];

/** 从 CLI 参数中提取 `--data-dir=...` 或 `--data-dir <path>`。 */
function parseDataDirFromArgv(argv: readonly string[]): string | undefined {
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (!arg) {
			continue;
		}
		if (arg.startsWith('--data-dir=')) {
			const value = arg.slice('--data-dir='.length).trim();
			return value.length > 0 ? value : undefined;
		}
		if (arg === '--data-dir' && i + 1 < argv.length) {
			const next = argv[i + 1]?.trim();
			return next && next.length > 0 ? next : undefined;
		}
	}
	return undefined;
}

/**
 * 解析环境变量里的多图谱路径列表。
 *
 * Windows 路径含冒号（`D:\...`），不能用 `:` 分隔；
 * 统一支持 `;` 与 `,` 作为分隔符，并过滤空白项。
 */
export function parseGraphRootsEnv(raw: string | undefined): string[] {
	if (!raw) {
		return [];
	}
	return raw
		.split(/[;,]/)
		.map((item) => item.trim())
		.filter((item) => item.length > 0);
}

/** 规范化语言偏好字符串；无法识别时返回 undefined。 */
function normalizeLangPreference(raw: unknown): LangPreference | undefined {
	if (typeof raw !== 'string') {
		return undefined;
	}
	const lower = raw.trim().toLowerCase().replace(/_/g, '-');
	if (lower === 'auto') {
		return 'auto';
	}
	if (lower === 'en' || lower.startsWith('en-')) {
		return 'en';
	}
	if (
		lower === 'zh' ||
		lower === 'zh-cn' ||
		lower === 'zh-hans' ||
		lower === 'zh-sg'
	) {
		return 'zh-cn';
	}
	return undefined;
}

/** 尝试读取 `${dataDir}/config.json`；不存在或解析失败时静默返回空对象。 */
function readFileConfig(dataDir: string | undefined): Record<string, unknown> {
	if (!dataDir) {
		return {};
	}
	const configPath = path.join(dataDir, 'config.json');
	if (!fs.existsSync(configPath)) {
		return {};
	}
	try {
		const raw = fs.readFileSync(configPath, 'utf8');
		const parsed: unknown = JSON.parse(raw);
		if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
			return parsed as Record<string, unknown>;
		}
		return {};
	} catch (error) {
		console.error(
			`[tine-block-ref] 读取配置文件失败 (${configPath})，将使用默认值:`,
			error instanceof Error ? error.message : String(error),
		);
		return {};
	}
}

/** 提取合法的非空字符串数组。 */
function readStringArray(value: unknown): string[] | undefined {
	if (!Array.isArray(value)) {
		return undefined;
	}
	const items = value
		.filter((item): item is string => typeof item === 'string')
		.map((item) => item.trim())
		.filter((item) => item.length > 0);
	return items.length > 0 ? items : undefined;
}

/** 提取合法的正整数配置。 */
function readPositiveInt(value: unknown, fallback: number, min: number, max: number): number {
	if (typeof value !== 'number' || !Number.isFinite(value)) {
		return fallback;
	}
	const rounded = Math.trunc(value);
	if (rounded < min || rounded > max) {
		return fallback;
	}
	return rounded;
}

export interface LoadMcpConfigOptions {
	argv?: readonly string[];
	env?: NodeJS.ProcessEnv;
}

/**
 * 加载并合并 MCP 运行时配置。
 *
 * 允许在单测中注入自定义 `argv` 与 `env`，避免污染全局 `process`。
 */
export function loadMcpConfig(options: LoadMcpConfigOptions = {}): McpConfig {
	const argv = options.argv ?? process.argv.slice(2);
	const env = options.env ?? process.env;

	const dataDir = parseDataDirFromArgv(argv) ?? (env.TINE_PLUGIN_DATA?.trim() || undefined);
	const fileCfg = readFileConfig(dataDir);

	const envRoots = parseGraphRootsEnv(env.TINE_GRAPH_ROOTS);
	const fileRoots = readStringArray(fileCfg.graphRoots) ?? [];
	// 环境变量优先；若未设置环境变量则回退到 config.json。
	const graphRoots = envRoots.length > 0 ? envRoots : fileRoots;

	const lang =
		normalizeLangPreference(env.TINE_BLOCK_REF_LANG) ??
		normalizeLangPreference(fileCfg.lang) ??
		'auto';

	const include = readStringArray(fileCfg.include) ?? [...DEFAULT_INCLUDE];
	const exclude = readStringArray(fileCfg.exclude) ?? [...DEFAULT_EXCLUDE];
	const tabSize = readPositiveInt(fileCfg.tabSize, 4, 1, 16);
	const maxDepth = readPositiveInt(fileCfg.maxDepth, 4, 1, 12);
	const maxOutputChars = readPositiveInt(fileCfg.maxOutputChars, 20000, 1000, 200000);
	const watchDebounceMs = readPositiveInt(fileCfg.watchDebounceMs, 250, 50, 5000);

	return {
		dataDir,
		graphRoots,
		lang,
		include,
		exclude,
		tabSize,
		maxDepth,
		maxOutputChars,
		watchDebounceMs,
	};
}
