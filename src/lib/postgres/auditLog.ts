import type { AuditLog, AuditLogEntry, AuditLogEvent } from '$lib/auditLog';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { eq, gt } from 'drizzle-orm';
import { NIL } from 'uuid';
import { getDatabase } from './postgres';
import { auditLogTable } from './schema';

/**
 * Postgres-backed audit log.
 */
export class PostgresAuditLog implements AuditLog {
	/** Backing database */
	#db: PostgresJsDatabase;

	/**
	 * Creates a new instance.
	 *
	 * @param db A database to use instead of the standard one
	 */
	constructor(db?: PostgresJsDatabase) {
		this.#db = db ?? getDatabase();
	}

	async addEntry({ actor, eventType, eventData }: AuditLogEvent): Promise<string> {
		const [row] = await this.#db
			.insert(auditLogTable)
			.values({
				actor: actor,
				eventType: eventType,
				eventData: eventData
			})
			.returning({
				id: auditLogTable.logId
			});

		return row.id;
	}

	async getEntry(logId: string): Promise<AuditLogEntry | undefined> {
		const [row] = await this.#db
			.select()
			.from(auditLogTable)
			.where(eq(auditLogTable.logId, logId))
			.orderBy(auditLogTable.logId);

		if (!row) {
			return undefined;
		}

		return {
			logId: row.logId,
			timestamp: row.timestamp,
			actor: row.actor,
			eventType: row.eventType,
			eventData: row.eventData as object
		};
	}

	async *getEntries(): AsyncGenerator<AuditLogEntry> {
		let lastId: string = NIL;
		let rowCount: number;
		do {
			const rows = await this.#db
				.select()
				.from(auditLogTable)
				.where(gt(auditLogTable.logId, lastId))
				.orderBy(auditLogTable.logId)
				.limit(20); // Batch size

			rowCount = rows.length;
			if (rowCount > 0) {
				for (const row of rows) {
					yield {
						logId: row.logId,
						timestamp: row.timestamp,
						actor: row.actor,
						eventType: row.eventType,
						eventData: row.eventData as object
					};
					lastId = row.logId;
				}
			}
		} while (rowCount > 0);
	}

	async getEntryPage({
		page,
		pageSize
	}: {
		page: number;
		pageSize: number;
	}): Promise<readonly [page: AuditLogEntry[], entryCount: number]> {
		// Use a transaction so the page data and entry count are consistent
		const { rows, entryCount } = await this.#db.transaction(
			async (tx) => {
				const rows = await tx
					.select()
					.from(auditLogTable)
					.orderBy(auditLogTable.logId)
					.offset(pageSize * page)
					.limit(pageSize);
				const entryCount = await tx.$count(auditLogTable);
				return { rows, entryCount };
			},
			{ isolationLevel: 'repeatable read', accessMode: 'read only' }
		);

		return [
			rows.map((row) => ({
				logId: row.logId,
				timestamp: row.timestamp,
				actor: row.actor,
				eventType: row.eventType,
				eventData: row.eventData as object
			})),
			entryCount
		];
	}
}
