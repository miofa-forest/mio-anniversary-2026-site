import {
	ContactType,
	InvalidSubmissionId,
	InvalidSubmissionToken,
	SubmissionStatus,
	type Submission,
	type SubmissionData,
	type SubmissionStore
} from '$lib/submissions';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { submissionsTable } from './schema';
import { and, eq, sql } from 'drizzle-orm';
import { getDatabase } from './postgres';
import { isPowerOfTwo } from '$lib/utils';

const TOKEN_CHARSET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
if (!isPowerOfTwo(TOKEN_CHARSET.length)) {
	// The charset length must be a power of 2 to avoid bias from the modulo
	// i.e. every possible character must map to an equal amount of possible generated
	// numbers to keep the probability distribution even
	throw Error('Token charset length is not a power of 2');
}

/**
 * Securely generates a new token.
 *
 * @returns The generated token
 */
function generateToken(): string {
	const randomValues = new Uint8Array(20);
	// Generate random values
	crypto.getRandomValues(randomValues);
	// Map each value to a character
	const characters = randomValues.map((v) => TOKEN_CHARSET.charCodeAt(v % TOKEN_CHARSET.length));
	// Merge into a string
	return String.fromCharCode(...characters);
}

/** Possible results of an update operation. */
type UpdateStatus = 'UPDATED' | 'MISMATCH' | 'NOT_FOUND';

/** Table columns that represent a submission. */
const SUBMISSION_RECORD_COLUMNS = {
	id: submissionsTable.id,
	submittedAt: submissionsTable.submittedAt,
	updatedAt: submissionsTable.updatedAt,
	status: submissionsTable.status,
	message: submissionsTable.message,
	photo: submissionsTable.photo,
	userName: submissionsTable.userName,
	userProfilePic: submissionsTable.userProfilePic,
	userCountry: submissionsTable.userCountry,
	userContactType: submissionsTable.userContactType,
	userContactInfo: submissionsTable.userContactInfo
};

/**
 * Postgres-backed submission store.
 */
export class PostgresSubmissionStore implements SubmissionStore {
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

	async addSubmission(data: SubmissionData): Promise<readonly [id: string, token: string]> {
		const token = generateToken();

		const [result] = await this.#db
			.insert(submissionsTable)
			.values({
				tokenHash: sql`crypt(${token}, gen_salt('bf'))`,
				message: data.message,
				photo: data.photo,
				userName: data.user.name,
				userProfilePic: data.user.profilePic,
				userCountry: data.user.country,
				userContactType: data.user.contact?.type,
				userContactInfo: data.user.contact?.info
			})
			.returning({
				id: submissionsTable.id
			});

		return [result.id, token];
	}

	async editSubmission(id: string, token: string, data: SubmissionData): Promise<void> {
		const target = this.#db.$with('target').as(
			this.#db
				.select({
					id: submissionsTable.id
				})
				.from(submissionsTable)
				.where(eq(submissionsTable.id, id))
				.for('update')
		);

		const updated = this.#db.$with('updated').as(
			this.#db
				.update(submissionsTable)
				.set({
					updatedAt: sql`now()`,
					status: 'PENDING',
					message: data.message,
					photo: data.photo,
					userName: data.user.name,
					userProfilePic: data.user.profilePic,
					userCountry: data.user.country,
					userContactType: data.user.contact?.type,
					userContactInfo: data.user.contact?.info
				})
				.where(
					and(
						eq(submissionsTable.id, id),
						eq(submissionsTable.tokenHash, sql`crypt(${token}, ${submissionsTable.tokenHash})`)
					)
				)
				.returning({ id: submissionsTable.id })
		);

		const [{ result }] = await this.#db
			.with(target, updated)
			.select({
				result: sql<UpdateStatus>`
                    CASE 
                    WHEN EXISTS (SELECT 1 FROM ${updated}) THEN 'UPDATED'
                    WHEN EXISTS (SELECT 1 FROM ${target})  THEN 'MISMATCH'
                    ELSE 'NOT_FOUND'
                    END
                `
			})
			.from(sql`(SELECT 1) AS dummy`);

		if (result == 'NOT_FOUND') {
			throw new InvalidSubmissionId();
		}

		if (result == 'MISMATCH') {
			throw new InvalidSubmissionToken();
		}
	}

	async getSubmission(id: string, token?: string): Promise<Submission | undefined> {
		const [row] = await this.#db
			.select(SUBMISSION_RECORD_COLUMNS)
			.from(submissionsTable)
			.where(
                and(
                    eq(submissionsTable.id, id),
                    token !== undefined
                        ? eq(submissionsTable.tokenHash, sql`crypt(${token}, ${submissionsTable.tokenHash})`)
                        : undefined
                )
            );

		if (!row) {
			return undefined;
		}

		return {
			id: row.id,
			submittedAt: row.submittedAt,
			updatedAt: row.updatedAt,
			status: row.status as SubmissionStatus,
			data: {
				user: {
					name: row.userName ?? undefined,
					profilePic: row.userProfilePic ?? undefined,
					contact:
						row.userContactType && row.userContactInfo
							? {
									type: row.userContactType as ContactType,
									info: row.userContactInfo
								}
							: undefined,
					country: row.userCountry ?? undefined
				},
				message: row.message,
				photo: row.photo
			}
		};
	}

	async getSubmissions(status?: SubmissionStatus): Promise<readonly Submission[]> {
		const rows = await this.#db
			.select(SUBMISSION_RECORD_COLUMNS)
			.from(submissionsTable)
			.where(status ? eq(submissionsTable.status, status) : undefined)
			.orderBy(submissionsTable.id);

		return rows.map((row) => ({
			id: row.id,
			submittedAt: row.submittedAt,
			updatedAt: row.updatedAt,
			status: row.status as SubmissionStatus,
			data: {
				user: {
					name: row.userName ?? undefined,
					profilePic: row.userProfilePic ?? undefined,
					contact:
						row.userContactType && row.userContactInfo
							? {
									type: row.userContactType as ContactType,
									info: row.userContactInfo
								}
							: undefined,
					country: row.userCountry ?? undefined
				},
				message: row.message,
				photo: row.photo
			}
		}));
	}

	async deleteSubmission(id: string): Promise<Submission | undefined> {
		const [row] = await this.#db
			.delete(submissionsTable)
			.where(eq(submissionsTable.id, id))
			.returning(SUBMISSION_RECORD_COLUMNS);

		if (!row) {
			return undefined;
		}

		return {
			id: row.id,
			submittedAt: row.submittedAt,
			updatedAt: row.updatedAt,
			status: row.status as SubmissionStatus,
			data: {
				user: {
					name: row.userName ?? undefined,
					profilePic: row.userProfilePic ?? undefined,
					contact:
						row.userContactType && row.userContactInfo
							? {
									type: row.userContactType as ContactType,
									info: row.userContactInfo
								}
							: undefined,
					country: row.userCountry ?? undefined
				},
				message: row.message,
				photo: row.photo
			}
		};
	}

    async setStatus(id: string, status: SubmissionStatus): Promise<void> {
        const result = await this.#db
            .update(submissionsTable)
            .set({ status: status })
            .where(eq(submissionsTable.id, id));

		if (result.count == 0) {
			throw new InvalidSubmissionId();
		}
    }
}
