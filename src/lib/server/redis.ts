import * as v from 'valibot';
import { Redis } from 'ioredis';
import { readFileSync } from 'node:fs';

const EnvSchema = v.object({
	CACHE_HOST: v.string(),
	CACHE_PORT: v.optional(
		v.pipe(
			v.string(),
			v.trim(),
			v.nonEmpty('Number is required'),
			v.toNumber('Invalid number format')
		),
		'6379'
	),
	CACHE_PASSWORD: v.string(),
	CACHE_CA_CERT_PATH: v.optional(v.string())
});

type EnvConfig = v.InferOutput<typeof EnvSchema>;

/**
 * Retrieves the environment configuration.
 *
 * @returns The config
 */
function getEnvConfig(): EnvConfig {
	return v.parse(EnvSchema, process.env);
}

/**
 * Creates a Redis client instance from environment configuration.
 *
 * @returns The created instance
 */
function createClient(): Redis {
	const config = getEnvConfig();

	return new Redis({
		host: config.CACHE_HOST,
		port: config.CACHE_PORT,
		password: config.CACHE_PASSWORD,
		tls: config.CACHE_CA_CERT_PATH
			? {
					ca: readFileSync(config.CACHE_CA_CERT_PATH)
				}
			: undefined
	});
}

/** The active client */
let client: Redis | null = null;

/**
 * Retrieves the active Redis client instance, initializing it if needed.
 *
 * @returns The active client
 */
export function getClient(): Redis {
	if (!client) {
		// Initialize the store
		client = createClient();
	}

	return client;
}
