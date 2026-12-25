import { RedisContainer } from '@testcontainers/redis';
import { randomBytes } from 'node:crypto';

export default async function globalSetup() {
	const password = randomBytes(16).toString('hex');

	const redisContainer = await new RedisContainer('redis:8.12').withPassword(password).start();

	process.env.CACHE_HOST = redisContainer.getHost();
	process.env.CACHE_PORT = redisContainer.getMappedPort(6379).toString();
	process.env.CACHE_PASSWORD = password;

	return async () => {
		await redisContainer.stop();
	};
}
