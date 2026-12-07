import postgres from 'postgres';
import { env } from '$env/dynamic/private';
import {
	ContactType,
	InvalidSubmissionId,
	InvalidSubmissionToken,
	SubmissionStatus
} from '$lib/submissions';
import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';

export interface StoredImage {
	mimeType: string;
	data: Buffer;
}

export interface LegacyUser {
	readonly name?: string;
	readonly profilePic?: string;
	readonly contact?: { readonly type: ContactType; readonly info: string };
	readonly country?: string;
	readonly username?: string;
	readonly passwordHash?: string;
}

export interface SubmissionData {
	readonly user: LegacyUser;
	readonly message: string;
	readonly photo: string;
}

export interface Submission {
	readonly id: string;
	readonly submittedAt: Date;
	readonly updatedAt: Date;
	readonly data: SubmissionData;
	readonly status: SubmissionStatus;
	readonly moderatedBy?: string;
}

export interface StoredSubmission extends Submission {
	token: string;
}

export function hashPassword(password: string): string {
	const salt = randomBytes(16).toString('hex');
	const hash = scryptSync(password, salt, 32).toString('hex');
	return `${salt}:${hash}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
	const [salt, key] = storedHash.split(':');
	if (!salt || !key) return false;
	const hashedBuffer = scryptSync(password, salt, 32);
	const keyBuffer = Buffer.from(key, 'hex');
	return timingSafeEqual(hashedBuffer, keyBuffer);
}

interface DbRow {
	id: string;
	token: string;
	submitted_at: Date;
	updated_at: Date;
	status: string;
	moderated_by: string | null;
	display_name: string | null;
	profile_pic: string | null;
	country: string;
	username: string | null;
	password_hash: string | null;
	contact_type: string | null;
	contact_info: string | null;
	message: string | null;
	photo: string;
}

export class LegacyPostgresSubmissionStore {
	private sql: postgres.Sql;
	private initPromise: Promise<void> | null = null;

	constructor(connectionString?: string) {
		const conn = connectionString || env.DATABASE_URL;
		if (conn) {
			this.sql = postgres(conn, { max: 10, idle_timeout: 20 });
		} else {
			this.sql = postgres({
				host: env.DATABASE_HOST || 'localhost',
				port: parseInt(env.DATABASE_PORT || '5432', 10),
				database: env.DATABASE_DBNAME || 'site',
				username: env.DATABASE_USERNAME || 'server',
				password: env.DATABASE_PASSWORD || 'SamplePassword',
				max: 10,
				idle_timeout: 20
			});
		}
	}

	private async ensureInit(): Promise<void> {
		if (!this.initPromise) {
			this.initPromise = this.runInit().catch((err) => {
				this.initPromise = null;
				throw err;
			});
		}
		return this.initPromise;
	}

	private async runInit(): Promise<void> {
		await this.sql`
			CREATE TABLE IF NOT EXISTS submissions (
				id VARCHAR(64) PRIMARY KEY,
				token VARCHAR(64) NOT NULL,
				submitted_at TIMESTAMPTZ NOT NULL,
				updated_at TIMESTAMPTZ NOT NULL,
				status VARCHAR(20) NOT NULL,
				moderated_by VARCHAR(64),
				display_name TEXT,
				profile_pic TEXT,
				country TEXT NOT NULL,
				username TEXT,
				password_hash TEXT,
				contact_type VARCHAR(20),
				contact_info TEXT,
				message TEXT,
				photo TEXT NOT NULL
			);
		`;

		await this.sql`
			CREATE INDEX IF NOT EXISTS idx_submissions_status ON submissions(status);
		`;
		await this.sql`
			CREATE INDEX IF NOT EXISTS idx_submissions_username ON submissions(username);
		`;

		await this.sql`
			CREATE TABLE IF NOT EXISTS uploaded_images (
				id VARCHAR(128) PRIMARY KEY,
				mime_type VARCHAR(64) NOT NULL,
				data BYTEA NOT NULL,
				created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
			);
		`;
	}

	private mapRow(row: DbRow): StoredSubmission {
		let contactType: ContactType | undefined;
		if (row.contact_type === 'TWITTER') contactType = ContactType.TWITTER;
		else if (row.contact_type === 'DISCORD') contactType = ContactType.DISCORD;
		else if (row.contact_type === 'EMAIL') contactType = ContactType.EMAIL;

		let status = SubmissionStatus.PENDING;
		if (row.status === 'APPROVED') status = SubmissionStatus.APPROVED;
		else if (row.status === 'DENIED') status = SubmissionStatus.DENIED;

		return {
			id: row.id,
			token: row.token,
			submittedAt: new Date(row.submitted_at),
			updatedAt: new Date(row.updated_at),
			status,
			moderatedBy: row.moderated_by || undefined,
			data: {
				user: {
					name: row.display_name || undefined,
					country: row.country,
					profilePic: row.profile_pic || undefined,
					username: row.username || undefined,
					passwordHash: row.password_hash || undefined,
					contact:
						contactType && row.contact_info
							? {
									type: contactType,
									info: row.contact_info
								}
							: undefined
				},
				message: row.message || '',
				photo: row.photo
			}
		};
	}

	async addSubmission(data: SubmissionData): Promise<readonly [id: string, token: string]> {
		await this.ensureInit();
		const id = randomUUID();
		const token = randomUUID();
		const now = new Date();

		await this.sql`
			INSERT INTO submissions (
				id, token, submitted_at, updated_at, status, display_name,
				profile_pic, country, username, password_hash, contact_type,
				contact_info, message, photo
			) VALUES (
				${id},
				${token},
				${now},
				${now},
				${SubmissionStatus.PENDING},
				${data.user.name || null},
				${data.user.profilePic || null},
				${data.user.country || 'Global'},
				${data.user.username?.toLowerCase() || null},
				${data.user.passwordHash || null},
				${data.user.contact?.type || null},
				${data.user.contact?.info || null},
				${data.message},
				${data.photo}
			);
		`;

		return [id, token];
	}

	async editSubmission(id: string, token: string, data: SubmissionData): Promise<void> {
		await this.ensureInit();
		const [existing] = await this.sql<DbRow[]>`
			SELECT id, token, password_hash FROM submissions WHERE id = ${id} LIMIT 1;
		`;

		if (!existing) {
			throw new InvalidSubmissionId();
		}
		if (existing.token !== token) {
			throw new InvalidSubmissionToken();
		}

		const now = new Date();
		await this.sql`
			UPDATE submissions SET
				updated_at = ${now},
				display_name = ${data.user.name || null},
				country = ${data.user.country || 'Global'},
				message = ${data.message},
				photo = ${data.photo}
			WHERE id = ${id};
		`;
	}

	async updateSubmission(
		id: string,
		data: SubmissionData,
		newStatus?: SubmissionStatus
	): Promise<void> {
		await this.ensureInit();
		const [existing] = await this.sql<DbRow[]>`
			SELECT id, status FROM submissions WHERE id = ${id} LIMIT 1;
		`;

		if (!existing) {
			throw new InvalidSubmissionId();
		}

		const now = new Date();
		const statusToSet = newStatus !== undefined ? newStatus : existing.status;

		await this.sql`
			UPDATE submissions SET
				updated_at = ${now},
				status = ${statusToSet},
				display_name = ${data.user.name || null},
				country = ${data.user.country || 'Global'},
				message = ${data.message},
				photo = ${data.photo}
			WHERE id = ${id};
		`;
	}

	async getSubmissions(): Promise<readonly Submission[]> {
		await this.ensureInit();
		const rows = await this.sql<DbRow[]>`
			SELECT * FROM submissions ORDER BY submitted_at DESC;
		`;
		return rows.map((r) => this.mapRow(r));
	}

	async getSubmission(id: string): Promise<Submission | null> {
		await this.ensureInit();
		const [row] = await this.sql<DbRow[]>`
			SELECT * FROM submissions WHERE id = ${id} LIMIT 1;
		`;
		return row ? this.mapRow(row) : null;
	}

	async findSubmissionByUsername(username: string): Promise<StoredSubmission | null> {
		await this.ensureInit();
		const cleanUser = username.trim().toLowerCase();
		const [row] = await this.sql<DbRow[]>`
			SELECT * FROM submissions WHERE LOWER(username) = ${cleanUser} LIMIT 1;
		`;
		return row ? this.mapRow(row) : null;
	}

	async updateStatus(id: string, status: SubmissionStatus, moderatedBy?: string): Promise<void> {
		await this.ensureInit();
		const now = new Date();
		const result = await this.sql`
			UPDATE submissions SET
				status = ${status},
				moderated_by = COALESCE(${moderatedBy || null}, moderated_by),
				updated_at = ${now}
			WHERE id = ${id};
		`;

		if (result.count === 0) {
			throw new InvalidSubmissionId();
		}
	}

	async deleteSubmission(id: string): Promise<Submission | null> {
		await this.ensureInit();
		const [row] = await this.sql<DbRow[]>`
			DELETE FROM submissions WHERE id = ${id} RETURNING *;
		`;
		return row ? this.mapRow(row) : null;
	}

	async saveImage(filename: string, mimeType: string, data: Buffer): Promise<void> {
		await this.ensureInit();
		await this.sql`
			INSERT INTO uploaded_images (id, mime_type, data)
			VALUES (${filename}, ${mimeType}, ${data})
			ON CONFLICT (id) DO UPDATE SET
				mime_type = EXCLUDED.mime_type,
				data = EXCLUDED.data;
		`;
	}

	async getImage(filename: string): Promise<StoredImage | null> {
		await this.ensureInit();
		const [row] = await this.sql<{ mime_type: string; data: Uint8Array }[]>`
			SELECT mime_type, data FROM uploaded_images WHERE id = ${filename} LIMIT 1;
		`;
		if (!row) return null;
		return {
			mimeType: row.mime_type,
			data: Buffer.from(row.data)
		};
	}

	async deleteImage(filename: string): Promise<void> {
		await this.ensureInit();
		await this.sql`
			DELETE FROM uploaded_images WHERE id = ${filename};
		`;
	}
}

let legacyStore: LegacyPostgresSubmissionStore | null = null;

export function getLegacyStore(): LegacyPostgresSubmissionStore {
	if (!legacyStore) {
		legacyStore = new LegacyPostgresSubmissionStore();
	}
	return legacyStore;
}
