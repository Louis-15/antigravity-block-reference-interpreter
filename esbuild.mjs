import * as esbuild from 'esbuild';

const watch = process.argv.includes('--watch');

/**
 * 1. MCP Server 单文件打包配置：
 * 将 @modelcontextprotocol/sdk、zod 以及静态 import 的中文语言包全部内联进 dist/mcp-server.cjs，
 * 不设 vscode external，支持 GitHub URL 零依赖运行。
 */
const mcpOptions = {
	entryPoints: ['src/mcp/server.ts'],
	bundle: true,
	outfile: 'dist/mcp-server.cjs',
	format: 'cjs',
	platform: 'node',
	target: 'node20',
	sourcemap: false,
	minify: false,
	logLevel: 'info',
};

/**
 * 2. Antigravity IDE 编辑器扩展打包配置：
 * vscode 模块由 IDE 宿主提供，必须保持 external。
 */
const ideOptions = {
	entryPoints: ['src/ide/extension.ts'],
	bundle: true,
	outfile: 'dist/extension.js',
	external: ['vscode'],
	format: 'cjs',
	platform: 'node',
	target: 'node20',
	sourcemap: true,
	minify: false,
	logLevel: 'info',
};

if (watch) {
	const [mcpCtx, ideCtx] = await Promise.all([
		esbuild.context(mcpOptions),
		esbuild.context(ideOptions),
	]);
	await Promise.all([mcpCtx.watch(), ideCtx.watch()]);
	console.error('[esbuild] watching src/mcp/server.ts & src/ide/extension.ts ...');
} else {
	await Promise.all([esbuild.build(mcpOptions), esbuild.build(ideOptions)]);
	console.error('[esbuild] mcp-server & ide extension build done');
}
