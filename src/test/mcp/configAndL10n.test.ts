/**
 * MCP 配置加载与纯 Node 国际化检测单测。
 */

import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { t } from '../../core/i18n';
import { DEFAULT_EXCLUDE, loadMcpConfig, parseGraphRootsEnv } from '../../mcp/config';
import { detectLocale, initMcpL10n } from '../../mcp/l10n';
import { installChineseTranslator } from '../i18nStub';

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
	const dir = await fsp.mkdtemp(path.join(os.tmpdir(), prefix));
	tempDirs.push(dir);
	return dir;
}

afterEach(async () => {
	// 恢复全局测试前置注入的中文翻译器，避免影响其他测试文件。
	installChineseTranslator();
	while (tempDirs.length > 0) {
		const dir = tempDirs.pop()!;
		await fsp.rm(dir, { recursive: true, force: true });
	}
});

describe('MCP config', () => {
	it('支持分号与逗号分隔的 TINE_GRAPH_ROOTS', () => {
		expect(parseGraphRootsEnv('D:\\GraphA; D:\\GraphB , /tmp/graph-c')).toEqual([
			'D:\\GraphA',
			'D:\\GraphB',
			'/tmp/graph-c',
		]);
		expect(parseGraphRootsEnv('')).toEqual([]);
		expect(parseGraphRootsEnv(undefined)).toEqual([]);
	});

	it('从 --data-dir 的 config.json 读取配置，且环境变量优先级更高', async () => {
		const dataDir = await makeTempDir('tine-mcp-cfg-');
		await fsp.writeFile(
			path.join(dataDir, 'config.json'),
			JSON.stringify({
				graphRoots: ['D:\\FromFile'],
				lang: 'en',
				tabSize: 2,
				maxDepth: 6,
				watchDebounceMs: 400,
			}),
			'utf8',
		);

		const cfgFromFile = loadMcpConfig({
			argv: [`--data-dir=${dataDir}`],
			env: {},
		});
		expect(cfgFromFile.dataDir).toBe(dataDir);
		expect(cfgFromFile.graphRoots).toEqual(['D:\\FromFile']);
		expect(cfgFromFile.lang).toBe('en');
		expect(cfgFromFile.tabSize).toBe(2);
		expect(cfgFromFile.maxDepth).toBe(6);
		expect(cfgFromFile.watchDebounceMs).toBe(400);

		// 环境变量应覆盖 config.json。
		const cfgOverridden = loadMcpConfig({
			argv: [`--data-dir=${dataDir}`],
			env: {
				TINE_GRAPH_ROOTS: 'D:\\FromEnvA;D:\\FromEnvB',
				TINE_BLOCK_REF_LANG: 'zh-cn',
			},
		});
		expect(cfgOverridden.graphRoots).toEqual(['D:\\FromEnvA', 'D:\\FromEnvB']);
		expect(cfgOverridden.lang).toBe('zh-cn');
	});

	it('config.json 损坏时平滑降级为默认值而不抛错', async () => {
		const dataDir = await makeTempDir('tine-mcp-badcfg-');
		await fsp.writeFile(path.join(dataDir, 'config.json'), '{not valid json', 'utf8');

		const cfg = loadMcpConfig({ argv: ['--data-dir', dataDir], env: {} });
		expect(cfg.lang).toBe('auto');
		expect(cfg.tabSize).toBe(4);
		expect(cfg.maxOutputChars).toBe(20000);
		expect(cfg.graphRoots).toEqual([]);
		expect(DEFAULT_EXCLUDE).toContain('**/outline-assistant/**');
	});

	it('maxOutputChars 支持默认值 20000、config.json 覆写与越界回退', async () => {
		const dataDir = await makeTempDir('tine-mcp-maxchars-');
		await fsp.writeFile(
			path.join(dataDir, 'config.json'),
			JSON.stringify({ maxOutputChars: 35000 }),
			'utf8',
		);
		expect(loadMcpConfig({ argv: [`--data-dir=${dataDir}`], env: {} }).maxOutputChars).toBe(35000);

		await fsp.writeFile(
			path.join(dataDir, 'config.json'),
			JSON.stringify({ maxOutputChars: 500 }),
			'utf8',
		);
		expect(loadMcpConfig({ argv: [`--data-dir=${dataDir}`], env: {} }).maxOutputChars).toBe(20000);

		await fsp.writeFile(
			path.join(dataDir, 'config.json'),
			JSON.stringify({ maxOutputChars: 999999 }),
			'utf8',
		);
		expect(loadMcpConfig({ argv: [`--data-dir=${dataDir}`], env: {} }).maxOutputChars).toBe(20000);
	});
});

describe('MCP l10n', () => {
	it('Windows 下 LANG 为空时通过 Intl locale 识别简体中文', () => {
		expect(detectLocale({ env: {}, intlLocale: 'zh-CN' })).toBe('zh-cn');
		expect(detectLocale({ env: {}, intlLocale: 'zh-Hans-CN' })).toBe('zh-cn');
		expect(detectLocale({ env: {}, intlLocale: 'en-US' })).toBe('en');
	});

	it('排除繁体中文地区，避免简繁混用', () => {
		expect(detectLocale({ env: {}, intlLocale: 'zh-TW' })).toBe('en');
		expect(detectLocale({ env: {}, intlLocale: 'zh-HK' })).toBe('en');
		expect(detectLocale({ env: {}, intlLocale: 'zh-Hant' })).toBe('en');
	});

	it('TINE_BLOCK_REF_LANG 优先于 Intl locale', () => {
		expect(
			detectLocale({
				env: { TINE_BLOCK_REF_LANG: 'en' },
				intlLocale: 'zh-CN',
			}),
		).toBe('en');
		expect(
			detectLocale({
				env: { TINE_BLOCK_REF_LANG: 'zh-cn' },
				intlLocale: 'en-US',
			}),
		).toBe('zh-cn');
	});

	it('initMcpL10n 能正确切换中英文翻译器', () => {
		expect(initMcpL10n({ langPref: 'en' })).toBe('en');
		expect(t('No block was found at the requested location.')).toBe(
			'No block was found at the requested location.',
		);

		expect(initMcpL10n({ langPref: 'zh-cn' })).toBe('zh-cn');
		expect(t('No block was found at the requested location.')).not.toBe(
			'No block was found at the requested location.',
		);
	});
});
