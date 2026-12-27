/**
 * Antigravity Block Reference Interpreter — MCP Server 主入口。
 *
 * 严格遵守施工计划避坑清单：
 * 1. Stdio 模式下 `stdout` 仅用于 JSON-RPC 协议帧，严禁任何 `console.log`，
 *    所有诊断日志一律输出到 `stderr`（`console.error`）。
 * 2. 严禁在 `server.connect(transport)` 前调用 `listRoots()`：
 *    仅在 `oninitialized` 回调中检查 `getClientCapabilities()?.roots`，
 *    支持时才调用 `listRoots()` 并监听 `RootsListChangedNotificationSchema`；
 *    不支持时静默降级至 `TINE_GRAPH_ROOTS` / `process.cwd()` / 绝对路径自动纳管。
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { RootsListChangedNotificationSchema } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';

import { loadMcpConfig } from './config';
import { GraphManager } from './graphManager';
import { initMcpL10n } from './l10n';
import { runBlockBacklinks } from './tools/blockBacklinks';
import { runBlockCheck } from './tools/blockCheck';
import { runBlockFind } from './tools/blockFind';
import { runBlockLink } from './tools/blockLink';
import { runBlockMakeRef } from './tools/blockMakeRef';
import { runBlockNewId } from './tools/blockNewId';
import { runBlockNote } from './tools/blockNote';
import { runBlockRef } from './tools/blockRef';
import type { McpToolContext } from './tools/common';
import { runNoteFind } from './tools/noteFind';
import { runTagList } from './tools/tagList';

/** 创建并注册全部 10 个 MCP 工具的 McpServer 实例（供启动入口与单测共用）。 */
export function createBlockRefMcpServer(ctx: McpToolContext): McpServer {
	const server = new McpServer({
		name: 'tine-block-ref',
		version: '0.6.2',
	});

	server.registerTool(
		'blockRef',
		{
			description:
				'Read Tine/Logseq blocks by UUID (blockIds) or read a line range of a note (filePath + startLine/endLine) with block references expanded.',
			inputSchema: {
				blockIds: z.array(z.string()).optional().describe('Block UUIDs to read (up to 20).'),
				filePath: z.string().optional().describe('Note path for line-range reading.'),
				startLine: z.number().int().positive().optional().describe('1-based start line.'),
				endLine: z.number().int().positive().optional().describe('1-based end line (inclusive).'),
				includeChildren: z.boolean().optional().describe('Include child blocks (default true).'),
				compact: z.boolean().optional().describe('Compact mode: first line only per block.'),
				maxDepth: z.number().int().min(0).max(12).optional().describe('Max nested reference depth.'),
				graphRoot: z.string().optional().describe('Optional graph root to scope the query.'),
			},
		},
		async (args) => runBlockRef(ctx, args),
	);

	server.registerTool(
		'blockNote',
		{
			description:
				'Read an entire Tine/Logseq note with block references expanded or summarized (mode: summary | expand | list | both).',
			inputSchema: {
				filePath: z.string().describe('Absolute or graph-relative path to the note.'),
				mode: z.enum(['summary', 'expand', 'list', 'both']).optional().describe('Output mode.'),
				includeChildren: z.boolean().optional().describe('Include child blocks (default true).'),
				maxDepth: z.number().int().min(0).max(12).optional().describe('Max nested reference depth.'),
				graphRoot: z.string().optional().describe('Optional graph root to scope the query.'),
			},
		},
		async (args) => runBlockNote(ctx, args),
	);

	server.registerTool(
		'blockBacklinks',
		{
			description: 'Find all backlinks referencing a given block UUID across indexed graphs.',
			inputSchema: {
				blockId: z.string().describe('Target block UUID.'),
				limit: z.number().int().min(1).max(200).optional().describe('Max backlinks to return.'),
				graphRoot: z.string().optional().describe('Optional graph root to scope the query.'),
			},
		},
		async (args) => runBlockBacklinks(ctx, args),
	);

	server.registerTool(
		'blockNewId',
		{
			description: 'Generate 1–20 unique UUID v4 block IDs with id:: property lines and reference templates (read-only).',
			inputSchema: {
				count: z.number().int().min(1).max(20).optional().describe('How many IDs to generate.'),
				labels: z.array(z.string()).optional().describe('Optional labels for each generated ID.'),
				graphRoot: z.string().optional().describe('Optional graph root.'),
			},
		},
		async (args) => runBlockNewId(ctx, args),
	);

	server.registerTool(
		'blockFind',
		{
			description:
				'Search blocks by keywords, list headings (headingsOnly), or inspect a note outline with line ranges (outline: true). Use noteFind to discover notes by tag/MOC/relation/topic across the vault; use blockFind for searching specific blocks or inspecting one note\'s outline.',
			inputSchema: {
				query: z.string().optional().describe('Space-separated keywords to match.'),
				filePath: z.string().optional().describe('Scope search to a single note or build its outline.'),
				limit: z.number().int().min(1).max(200).optional().describe('Max results (default 10).'),
				includeContent: z.boolean().optional().describe('Search full block body lines.'),
				headingsOnly: z.boolean().optional().describe('Only return Markdown heading blocks.'),
				headingLevel: z.number().int().min(1).max(6).optional().describe('Exact heading level (1–6).'),
				outline: z.boolean().optional().describe('Return structured note outline with line ranges.'),
				outlineDepth: z.number().int().min(1).max(6).optional().describe('Max heading depth for outline.'),
				graphRoot: z.string().optional().describe('Optional graph root to scope the query.'),
			},
		},
		async (args) => runBlockFind(ctx, args),
	);

	server.registerTool(
		'blockMakeRef',
		{
			description:
				'Plan an id:: insertion patch and reference text for a single block without modifying any file.',
			inputSchema: {
				filePath: z.string().describe('Path to the note containing the target block.'),
				line: z.number().int().positive().describe('1-based line number inside the target block.'),
				expectedFirstLine: z.string().describe('Expected first line of the target block for verification.'),
				kind: z.enum(['inline', 'embed']).optional().describe('Reference style (default inline).'),
				graphRoot: z.string().optional().describe('Optional graph root.'),
			},
		},
		async (args) => runBlockMakeRef(ctx, args),
	);

	server.registerTool(
		'blockLink',
		{
			description:
				'Plan id:: patches for multiple target blocks plus a destination reference patch in one call (read-only; rejects cross-graph links).',
			inputSchema: {
				filePath: z.string().optional().describe('Default note path for targets omitting filePath.'),
				destination: z.object({
					filePath: z.string(),
					line: z.number().int().positive(),
					expectedFirstLine: z.string(),
					position: z.enum(['child', 'sibling']).optional(),
				}),
				targets: z.array(
					z.object({
						filePath: z.string().optional(),
						line: z.number().int().positive(),
						expectedFirstLine: z.string(),
						label: z.string().optional(),
						kind: z.enum(['inline', 'embed']).optional(),
					}),
				),
				graphRoot: z.string().optional().describe('Optional graph root.'),
			},
		},
		async (args) => runBlockLink(ctx, args),
	);

	server.registerTool(
		'blockCheck',
		{
			description:
				'Audit a note for dangling block references, duplicate UUIDs, misplaced id:: lines, malformed references, and missing leading spaces.',
			inputSchema: {
				filePath: z.string().describe('Path to the note to audit.'),
				blockIds: z.array(z.string()).optional().describe('Optional subset of UUIDs to check.'),
				graphRoot: z.string().optional().describe('Optional graph root.'),
			},
		},
		async (args) => runBlockCheck(ctx, args),
	);

	server.registerTool(
		'tagList',
		{
			description:
				'List controlled tag outline (with note counts and topic-page status) and registered MOC outline from outline-assistant/ (degrades gracefully if unconfigured). Set includeIssues: true to audit tag-tree.md and moc-tree.md.',
			inputSchema: {
				graphRoot: z
					.string()
					.optional()
					.describe('Optional graph root path or unique graph folder name.'),
				includeIssues: z
					.boolean()
					.optional()
					.describe('Audit outline-assistant/tag-tree.md and moc-tree.md for issues (default false).'),
				limit: z
					.number()
					.int()
					.min(1)
					.max(200)
					.optional()
					.describe('Max tags to display (default 200).'),
			},
		},
		async (args) => runTagList(ctx, args),
	);

	server.registerTool(
		'noteFind',
		{
			description:
				'Discover notes across the vault using front-matter tags, registered/unregistered MOC trees (inMoc), 6-signal relations & concept bridges (relatedTo), or co-occurrence ranked keywords (query).',
			inputSchema: {
				query: z
					.string()
					.optional()
					.describe('Space-separated short keywords (strict AND, not OR — avoid chaining synonyms).'),
				tags: z
					.union([z.array(z.string()), z.string()])
					.optional()
					.describe('Front-matter tags:: filter (array of tag names, or single tag string).'),
				tagMode: z
					.enum(['all', 'any'])
					.optional()
					.describe('Match all tags or any tag (default all).'),
				includeChildren: z
					.boolean()
					.optional()
					.describe('Expand child tags from outline-assistant/tag-tree.md (default false).'),
				relatedTo: z
					.string()
					.optional()
					.describe('Note name, path, file:// URI, or concept bridge name for relation/backlink discovery.'),
				inMoc: z
					.string()
					.optional()
					.describe('MOC page name, path, or file:// URI to browse skeleton or search inside its tree.'),
				maxMocDepth: z
					.number()
					.int()
					.min(1)
					.max(5)
					.optional()
					.describe('Max MOC recursion depth (default 3).'),
				includeContent: z
					.boolean()
					.optional()
					.describe('Search note body text in addition to titles/tags (default true).'),
				limit: z
					.number()
					.int()
					.min(1)
					.max(50)
					.optional()
					.describe('Max results to return (default 20, max 50).'),
				graphRoot: z
					.string()
					.optional()
					.describe('Optional graph root path or unique graph folder name.'),
			},
		},
		async (args) => runNoteFind(ctx, args),
	);

	return server;
}

/** 同步 MCP 客户端下发的 roots 列表（安全捕获异常，绝不中断服务）。 */
async function syncClientRoots(server: McpServer, graphs: GraphManager): Promise<void> {
	try {
		const capabilities = server.server.getClientCapabilities();
		if (!capabilities?.roots) {
			await graphs.ensureReady();
			return;
		}
		const response = await server.server.listRoots();
		const uris = response.roots.map((r) => r.uri);
		if (uris.length > 0) {
			await graphs.syncFromRoots(uris);
		} else {
			await graphs.ensureReady();
		}
	} catch (error) {
		console.error(
			'[tine-block-ref] 读取 MCP roots 失败，已降级到兜底图谱配置:',
			error instanceof Error ? error.message : String(error),
		);
		await graphs.ensureReady();
	}
}

/** 启动 Stdio MCP Server。 */
export async function startStdioServer(): Promise<void> {
	const config = loadMcpConfig();
	initMcpL10n({ langPref: config.lang });

	let serverRef: McpServer | undefined;
	const graphs = new GraphManager({
		initialRoots: config.graphRoots,
		include: config.include,
		exclude: config.exclude,
		tabSize: config.tabSize,
		watchDebounceMs: config.watchDebounceMs,
		refreshClientRoots: async () => {
			if (!serverRef) {
				return [];
			}
			const capabilities = serverRef.server.getClientCapabilities();
			if (!capabilities?.roots) {
				return [];
			}
			const response = await serverRef.server.listRoots();
			return response.roots.map((r) => r.uri);
		},
	});

	const server = createBlockRefMcpServer({ config, graphs });
	serverRef = server;

	// 仅在握手完成后探测 roots，严禁在 connect() 前调用 listRoots()。
	server.server.oninitialized = () => {
		const capabilities = server.server.getClientCapabilities();
		if (capabilities?.roots?.listChanged) {
			server.server.setNotificationHandler(RootsListChangedNotificationSchema, async () => {
				await syncClientRoots(server, graphs);
			});
		}
		void syncClientRoots(server, graphs);
	};

	const transport = new StdioServerTransport();
	await server.connect(transport);

	const cleanup = (): void => {
		graphs.dispose();
	};
	process.once('SIGINT', cleanup);
	process.once('SIGTERM', cleanup);
}

// 作为主入口直接执行时启动 Stdio Server（被测试 import 时不自动启动）。
const isMainModule =
	typeof require !== 'undefined' && typeof module !== 'undefined' && require.main === module;

if (isMainModule) {
	startStdioServer().catch((error) => {
		console.error(
			'[tine-block-ref] MCP Server 启动失败:',
			error instanceof Error ? error.stack ?? error.message : String(error),
		);
		process.exitCode = 1;
	});
}
