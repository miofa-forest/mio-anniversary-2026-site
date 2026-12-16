import { defineConfig } from '@playwright/test';

export default defineConfig({
	webServer: {
		command: 'npm run build && npm run preview',
		port: 4173,
		env: {
			TEST_TYPE: 'e2e'
		},
		gracefulShutdown: {
			signal: 'SIGTERM',
			timeout: 5 * 1000
		}
	},
	testMatch: '**/*.e2e.{ts,js}'
});
