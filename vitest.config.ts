import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		// core 与 mcp 层均在纯 Node 环境下运行，不依赖 VS Code / Antigravity 宿主进程。
		include: ['src/test/**/*.test.ts'],
		environment: 'node',
		reporters: ['default'],
		// 全局注入中文 bundle，让既有的中文断言在源码英文化之后继续有效。
		setupFiles: ['./vitest.setup.ts'],
	},
});

