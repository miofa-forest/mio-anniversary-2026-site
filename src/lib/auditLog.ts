import { PostgresAuditLog } from './postgres/auditLog';

/**
 * An action that was performed.
 */
export interface AuditLogEvent {
	/** Who performed the action */
	actor: string;
	/** What action was taken */
	eventType: string;
	/**
	 * Details of the action.
	 *
	 * The shape of the object is type-specific.
	 */
	eventData: object;
}

/**
 * An entry in the audit log.
 */
export interface AuditLogEntry extends AuditLogEvent {
	/** The ID of the entry */
	logId: string;
	/** When the entry was recorded */
	timestamp: Date;
}

/**
 * Record log of actions taken.
 */
export interface AuditLog {
	/**
	 * Records an event.
	 *
	 * @param event The event to record
	 * @returns The recorded event ID
	 */
	addEntry(event: AuditLogEvent): Promise<string>;

	/**
	 * Retrieves a recorded event.
	 *
	 * @param logId The ID of the event
	 * @returns The entry, or undefined if not found
	 */
	getEntry(logId: string): Promise<AuditLogEntry | undefined>;

	/**
	 * Retrieves recorded events.
	 *
	 * @returns The recorded events
	 */
	getEntries(): AsyncIterableIterator<AuditLogEntry>;

	/**
	 * Retrieves a page of the audit log.
	 *
	 * @returns The entries in the page and the total number of entries in the log
	 */
	getEntryPage({
		page,
		pageSize
	}: {
		/** The page to retrieve */
		page: number;
		/** The page size to use */
		pageSize: number;
	}): Promise<readonly [page: AuditLogEntry[], entryCount: number]>;
}

/** The active log */
let log: AuditLog | null = null;

/**
 * Creates a log instance from environment configuration.
 *
 * @returns The created instance
 */
function createLog(): AuditLog {
	return new PostgresAuditLog();
}

/**
 * Retrieves the active audit log, initializing it if needed.
 *
 * @returns The active log
 */
export function getLog(): AuditLog {
	if (!log) {
		// Initialize the log
		log = createLog();
	}

	return log;
}
