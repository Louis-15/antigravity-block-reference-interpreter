/**
 * MCP Server 纯 Node 国际化初始化。
 *
 * 设计要点（对应施工计划避坑清单 #4）：
 * 1. 静态 `import` 中文翻译包，由 esbuild 直接内联进 `dist/mcp-server.cjs`，
 *    彻底消除运行时相对路径找文件失败的风险。
 * 2. Windows 环境下 `process.env.LANG` 经常为空，因此自动检测必须优先使用
 *    `Intl.DateTimeFormat().resolvedOptions().locale`，再回退 `LC_ALL` / `LANG`。
 * 3. 仅对简体中文启用中文 bundle，排除繁体（`zh-tw`、`zh-hk`、`zh-mo`、`zh-hant`）
 *    以免简繁混用；非简体中文时回退 core 源码中的英文原文。
 */

import zhCnBundle from '../../l10n/bundle.l10n.zh-cn.json';
import { resetTranslator, setLocale, setTranslator } from '../core/i18n';
import type { LangPreference } from './config';

/** 语言检测结果：目前支持简体中文与英文两种输出。 */
export type ResolvedLocale = 'zh-cn' | 'en';

const zhMessages: Record<string, string> = zhCnBundle;

/** 判断一个 BCP 47 / POSIX locale 字符串是否表示简体中文。 */
function isSimplifiedChineseLocale(raw: string | undefined): boolean {
	if (!raw) {
		return false;
	}
	// 去掉 POSIX 编码后缀（如 `zh_CN.UTF-8` → `zh-cn`）。
	const cleaned = raw.trim().split('.')[0]?.toLowerCase().replace(/_/g, '-') ?? '';
	if (!cleaned.startsWith('zh')) {
		return false;
	}
	// 明确排除繁体中文地区与脚本标识。
	if (
		cleaned.includes('hant') ||
		cleaned.includes('-tw') ||
		cleaned.includes('-hk') ||
		cleaned.includes('-mo')
	) {
		return false;
	}
	return true;
}

export interface DetectLocaleOptions {
	/** 显式语言偏好（来自配置或 `TINE_BLOCK_REF_LANG`）。 */
	langPref?: LangPreference | string;
	/** 环境变量对象（单测可注入）。 */
	env?: NodeJS.ProcessEnv;
	/** 系统 Intl locale（单测可注入，默认读取 `Intl.DateTimeFormat().resolvedOptions().locale`）。 */
	intlLocale?: string;
}

/**
 * 按优先级检测最终生效的界面语言：
 * `langPref` / `TINE_BLOCK_REF_LANG` → `Intl` locale → `LC_ALL` → `LANG` → `'en'`。
 */
export function detectLocale(options: DetectLocaleOptions = {}): ResolvedLocale {
	const env = options.env ?? process.env;
	const rawPref = (options.langPref ?? env.TINE_BLOCK_REF_LANG ?? 'auto')
		.trim()
		.toLowerCase()
		.replace(/_/g, '-');

	if (rawPref === 'en' || rawPref.startsWith('en-')) {
		return 'en';
	}
	if (rawPref !== '' && rawPref !== 'auto' && isSimplifiedChineseLocale(rawPref)) {
		return 'zh-cn';
	}

	const intlLocale =
		options.intlLocale ??
		(() => {
			try {
				return Intl.DateTimeFormat().resolvedOptions().locale;
			} catch {
				return '';
			}
		})();

	const candidates = [intlLocale, env.LC_ALL, env.LANG];
	for (const candidate of candidates) {
		if (!candidate) {
			continue;
		}
		if (isSimplifiedChineseLocale(candidate)) {
			return 'zh-cn';
		}
		// 如果首个非空候选明确是英文或其他非中文语言，直接返回英文，不再继续往后猜。
		const normalized = candidate.trim().toLowerCase();
		if (normalized.length > 0 && normalized !== 'c' && normalized !== 'posix') {
			return 'en';
		}
	}

	return 'en';
}

/** 把 `{0}`、`{1}` 占位符替换为实参，与 core/i18n 保持一致。 */
function interpolate(template: string, args: Array<string | number>): string {
	if (args.length === 0) {
		return template;
	}
	return template.replace(/\{(\d+)\}/g, (placeholder, index: string) => {
		const value = args[Number(index)];
		return value === undefined ? placeholder : String(value);
	});
}

/**
 * 初始化 core 层全局翻译器，并返回最终生效的 locale。
 */
export function initMcpL10n(options: DetectLocaleOptions = {}): ResolvedLocale {
	const resolved = detectLocale(options);
	if (resolved === 'zh-cn') {
		setTranslator((message, ...args) => {
			const template = zhMessages[message] ?? message;
			return interpolate(template, args);
		});
		setLocale('zh-cn');
	} else {
		resetTranslator();
	}
	return resolved;
}
