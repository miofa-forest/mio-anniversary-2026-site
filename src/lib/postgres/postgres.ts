import * as v from 'valibot';
import { drizzle, PostgresJsDatabase } from 'drizzle-orm/postgres-js';

const EnvSchema = v.object({
	DATABASE_URL: v.optional(v.string(), 'postgresql://localhost'),
	DATABASE_HOST: v.optional(v.string()),
	DATABASE_DBNAME: v.optional(v.string()),
	DATABASE_USERNAME: v.optional(v.string()),
	DATABASE_PASSWORD: v.optional(v.string()),
	DATABASE_SSL_MODE: v.optional(
		v.picklist(['verify-full', 'require', 'prefer', 'allow', 'disable'])
	),
	DATABASE_SSL_NEGOTIATION: v.optional(v.picklist(['postgres', 'direct'])),
	DATABASE_MIN_CONNS: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0)), 0),
	DATABASE_MAX_CONNS: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1)), 10)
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
 * Creates a database instance from environment configuration.
 *
 * @returns The created instance
 */
function createDatabase(): PostgresJsDatabase {
	const config = getEnvConfig();

	return drizzle({
		connection: {
			url: config.DATABASE_URL,
			host: config.DATABASE_HOST,
			database: config.DATABASE_DBNAME,
			user: config.DATABASE_USERNAME,
			password: config.DATABASE_PASSWORD,
			ssl: config.DATABASE_SSL_MODE,
			sslnegotiation: config.DATABASE_SSL_NEGOTIATION,
			min: config.DATABASE_MIN_CONNS ?? 0,
			max: config.DATABASE_MAX_CONNS ?? 10
		}
	});
}

/** The active store */
let database: PostgresJsDatabase | null = null;

/**
 * Retrieves the active database instance, initializing it if needed.
 *
 * @returns The active database
 */
export function getDatabase(): PostgresJsDatabase {
	if (!database) {
		// Initialize the store
		database = createDatabase();
	}

	return database;
}
