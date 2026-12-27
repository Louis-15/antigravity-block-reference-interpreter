/**
 * MCP Server Stdio 端到端测试：
 * 真正启动打包产物 `dist/mcp-server.cjs` 子进程，通过官方 StdioClientTransport
 * 验证握手、10 工具注册列表以及真实工具调用（同时确保 stdout 零杂音）。
 */

import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterEach, describe, expect, it } from 'vitest';

const tempDirs: string[] = [];

afterEach(async () => {
	while (tempDirs.length > 0) {
		const dir = tempDirs.pop()!;
		await fsp.rm(dir, { recursive: true, force: true });
	}
});

describe('MCP Stdio E2E', () => {
	it('启动 dist/mcp-server.cjs 完成握手并列出/调用 10 个工具', async () => {
		const bundlePath = path.resolve(__dirname, '../../../dist/mcp-server.cjs');
		expect(fs.existsSync(bundlePath)).toBe(true);

		const uuid = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
		const base = await fsp.mkdtemp(path.join(os.tmpdir(), 'tine-e2e-'));
		tempDirs.push(base);
		const graphRoot = path.join(base, 'demo-graph');
		await fsp.mkdir(path.join(graphRoot, 'pages'), { recursive: true });
		await fsp.mkdir(path.join(graphRoot, 'logseq'), { recursive: true });
		await fsp.writeFile(path.join(graphRoot, 'logseq', 'config.edn'), '{}', 'utf8');
		await fsp.writeFile(
			path.join(graphRoot, 'pages', 'hello.md'),
			`tags:: 端到端标签\n\n- 端到端测试块\n  id:: ${uuid}\n  - 子节点内容\n`,
			'utf8',
		);

		const transport = new StdioClientTransport({
			command: process.execPath,
			args: [bundlePath],
			env: {
				...process.env,
				TINE_GRAPH_ROOTS: graphRoot,
				TINE_BLOCK_REF_LANG: 'zh-cn',
			},
		});

		const client = new Client({
			name: 'tine-e2e-test-client',
			version: '0.1.0',
		});

		try {
			await client.connect(transport);

			const listed = await client.listTools();
			const names = listed.tools.map((tool) => tool.name).sort();
			expect(names).toEqual([
				'blockBacklinks',
				'blockCheck',
				'blockFind',
				'blockLink',
				'blockMakeRef',
				'blockNewId',
				'blockNote',
				'blockRef',
				'noteFind',
				'tagList',
			]);

			const callRes = await client.callTool({
				name: 'blockRef',
				arguments: { blockIds: [uuid] },
			});
			const content = callRes.content as Array<{ type: string; text?: string }>;
			const text = content.map((item) => item.text ?? '').join('\n');
			expect(text).toContain('端到端测试块');
			expect(text).toContain('子节点内容');

			// 端到端调用新增的 tagList 与 noteFind
			const tagRes = await client.callTool({
				name: 'tagList',
				arguments: {},
			});
			const tagText = (tagRes.content as Array<{ type: string; text?: string }>)
				.map((item) => item.text ?? '')
				.join('\n');
			expect(tagText).toContain('端到端标签');

			const findRes = await client.callTool({
				name: 'noteFind',
				arguments: { query: '端到端测试块' },
			});
			const findText = (findRes.content as Array<{ type: string; text?: string }>)
				.map((item) => item.text ?? '')
				.join('\n');
			expect(findText).toContain('hello');
		} finally {
			await client.close();
		}
	});
});
