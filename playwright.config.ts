import { defineConfig } from '@playwright/test';

export default defineConfig({
	globalSetup: './e2e/global-setup',
	webServer: {
		command: 'npm run build && npm run preview',
		port: 4173,
		env: {
			TEST_TYPE: 'e2e',
			// Mock auth params
			AUTH_DISCORD_CLIENT_ID: 'aaa',
			AUTH_DISCORD_CLIENT_SECRET: 'aaa',
			AUTH_DISCORD_GUILD_ID: 'aaa',
			AUTH_DISCORD_MODERATOR_ROLE_ID: 'aaa'
		},
		gracefulShutdown: {
			signal: 'SIGTERM',
			timeout: 5 * 1000
		}
	},
	testMatch: '**/*.e2e.{ts,js}'
});
