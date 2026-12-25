import { spawn } from 'node:child_process';
import { RedisContainer } from '@testcontainers/redis';
import { randomBytes } from 'node:crypto';

async function runPlaywrightTests() {
	const redisPassword = randomBytes(16).toString('hex');
	await using redisContainer = await new RedisContainer('redis:8.12')
		.withPassword(redisPassword)
		.start();

	const child = spawn('npx', ['playwright', 'test'], {
		stdio: 'inherit',
		shell: false,
		env: {
			// Forward existing env
			...process.env,
			// Redis config
			CACHE_HOST: redisContainer.getHost(),
			CACHE_PORT: redisContainer.getMappedPort(6379).toString(),
			CACHE_PASSWORD: redisPassword
		}
	});

	return await new Promise<number>((resolve, reject) => {
		child.on('error', reject);
		child.on('close', (code) => resolve(code ?? 1));
	});
}

process.exit(await runPlaywrightTests());
