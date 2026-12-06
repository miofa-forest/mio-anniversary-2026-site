/// <reference types="node" />
import { defineConfig } from 'drizzle-kit';

/**
 * Retrieves db credentials from the environment if they are defined.
 *
 * @returns The credentials, if present
 */
function getDbCredentials() {
	if (!process.env.DATABASE_URL) {
		return undefined;
	}

	return {
		url: process.env.DATABASE_URL
	};
}

export default defineConfig({
	out: './drizzle',
	schema: './src/lib/postgres/schema.ts',
	dialect: 'postgresql',
	// Add database credentials if present (running migrations)
	dbCredentials: getDbCredentials()
});
