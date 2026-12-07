import {
	ContactType,
	InvalidSubmissionId,
	InvalidSubmissionToken,
	SubmissionStatus,
	type AssetUploadInput,
	type StoredAsset,
	type Submission,
	type SubmissionAssetPayload,
	type SubmissionData,
	type SubmissionStore
} from '$lib/submissions';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { assetsTable, submissionsTable } from './schema';
import { and, eq, or, sql } from 'drizzle-orm';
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

	async getSubmission(id: string): Promise<Submission | undefined> {
		const [row] = await this.#db
			.select(SUBMISSION_RECORD_COLUMNS)
			.from(submissionsTable)
			.where(eq(submissionsTable.id, id));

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

	/**
	 * Deletes candidate asset UUIDs only if no remaining submission references them
	 * via `photo` or `userProfilePic`.
	 */
	async #deleteUnreferencedAssets(
		tx: Parameters<Parameters<PostgresJsDatabase['transaction']>[0]>[0],
		candidateIds: (string | null | undefined)[]
	): Promise<void> {
		for (const assetId of candidateIds) {
			if (!assetId) continue;
			const [stillReferenced] = await tx
				.select({ id: submissionsTable.id })
				.from(submissionsTable)
				.where(
					or(eq(submissionsTable.photo, assetId), eq(submissionsTable.userProfilePic, assetId))
				)
				.limit(1);

			if (!stillReferenced) {
				await tx.delete(assetsTable).where(eq(assetsTable.id, assetId));
			}
		}
	}

	async deleteSubmission(id: string): Promise<Submission | undefined> {
		return await this.#db.transaction(async (tx) => {
			const [row] = await tx
				.delete(submissionsTable)
				.where(eq(submissionsTable.id, id))
				.returning(SUBMISSION_RECORD_COLUMNS);

			if (!row) {
				return undefined;
			}

			await this.#deleteUnreferencedAssets(tx, [row.photo, row.userProfilePic]);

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
		});
	}

	async addSubmissionWithAssets(
		payload: SubmissionAssetPayload & { readonly photoAsset: AssetUploadInput }
	): Promise<readonly [id: string, token: string]> {
		const token = generateToken();

		return await this.#db.transaction(async (tx) => {
			const [photoRow] = await tx
				.insert(assetsTable)
				.values({
					mimeType: payload.photoAsset.mimeType,
					data: payload.photoAsset.data
				})
				.returning({ id: assetsTable.id });

			let profilePicId: string | undefined;
			if (payload.profilePicAsset) {
				const [avatarRow] = await tx
					.insert(assetsTable)
					.values({
						mimeType: payload.profilePicAsset.mimeType,
						data: payload.profilePicAsset.data
					})
					.returning({ id: assetsTable.id });
				profilePicId = avatarRow.id;
			}

			const [result] = await tx
				.insert(submissionsTable)
				.values({
					tokenHash: sql`crypt(${token}, gen_salt('bf'))`,
					message: payload.message,
					photo: photoRow.id,
					userName: payload.user.name,
					userProfilePic: profilePicId,
					userCountry: payload.user.country,
					userContactType: payload.user.contact?.type,
					userContactInfo: payload.user.contact?.info
				})
				.returning({ id: submissionsTable.id });

			return [result.id, token] as const;
		});
	}

	async editSubmissionWithAssets(
		id: string,
		token: string,
		payload: SubmissionAssetPayload
	): Promise<void> {
		await this.#db.transaction(async (tx) => {
			const [existing] = await tx
				.select({
					id: submissionsTable.id,
					tokenHash: submissionsTable.tokenHash,
					photo: submissionsTable.photo,
					userProfilePic: submissionsTable.userProfilePic,
					matched: sql<boolean>`${submissionsTable.tokenHash} = crypt(${token}, ${submissionsTable.tokenHash})`
				})
				.from(submissionsTable)
				.where(eq(submissionsTable.id, id))
				.for('update');

			if (!existing) {
				throw new InvalidSubmissionId();
			}

			if (!existing.matched) {
				throw new InvalidSubmissionToken();
			}

			let nextPhotoId = existing.photo;
			let oldPhotoId: string | undefined;
			if (payload.photoAsset) {
				const [newPhoto] = await tx
					.insert(assetsTable)
					.values({
						mimeType: payload.photoAsset.mimeType,
						data: payload.photoAsset.data
					})
					.returning({ id: assetsTable.id });
				oldPhotoId = existing.photo;
				nextPhotoId = newPhoto.id;
			}

			let nextProfilePicId = existing.userProfilePic;
			let oldProfilePicId: string | undefined;
			if (payload.profilePicAsset) {
				const [newAvatar] = await tx
					.insert(assetsTable)
					.values({
						mimeType: payload.profilePicAsset.mimeType,
						data: payload.profilePicAsset.data
					})
					.returning({ id: assetsTable.id });
				oldProfilePicId = existing.userProfilePic ?? undefined;
				nextProfilePicId = newAvatar.id;
			}

			await tx
				.update(submissionsTable)
				.set({
					updatedAt: sql`now()`,
					status: 'PENDING',
					message: payload.message,
					photo: nextPhotoId,
					userName: payload.user.name ?? null,
					userProfilePic: nextProfilePicId,
					userCountry: payload.user.country ?? null,
					userContactType: payload.user.contact?.type ?? null,
					userContactInfo: payload.user.contact?.info ?? null
				})
				.where(eq(submissionsTable.id, id));

			await this.#deleteUnreferencedAssets(tx, [oldPhotoId, oldProfilePicId]);
		});
	}

	async withdrawSubmission(id: string, token: string): Promise<void> {
		const target = this.#db
			.$with('target')
			.as(
				this.#db
					.select({ id: submissionsTable.id })
					.from(submissionsTable)
					.where(eq(submissionsTable.id, id))
					.for('update')
			);

		const updated = this.#db.$with('updated').as(
			this.#db
				.update(submissionsTable)
				.set({
					updatedAt: sql`now()`,
					status: 'WITHDRAWN'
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

		if (result === 'NOT_FOUND') {
			throw new InvalidSubmissionId();
		}
		if (result === 'MISMATCH') {
			throw new InvalidSubmissionToken();
		}
	}

	async updateStatus(id: string, status: SubmissionStatus): Promise<void> {
		const [updated] = await this.#db
			.update(submissionsTable)
			.set({
				updatedAt: sql`now()`,
				status
			})
			.where(eq(submissionsTable.id, id))
			.returning({ id: submissionsTable.id });

		if (!updated) {
			throw new InvalidSubmissionId();
		}
	}

	async getPublicAsset(assetId: string): Promise<StoredAsset | undefined> {
		const [row] = await this.#db
			.select({
				id: assetsTable.id,
				mimeType: assetsTable.mimeType,
				data: assetsTable.data
			})
			.from(assetsTable)
			.where(
				and(
					eq(assetsTable.id, assetId),
					sql`EXISTS (
						SELECT 1 FROM ${submissionsTable} s
						WHERE s.status = 'APPROVED'
						AND (s.photo = ${assetId} OR s."userProfilePic" = ${assetId})
					)`
				)
			)
			.limit(1);

		if (!row) return undefined;
		return {
			id: row.id,
			mimeType: row.mimeType,
			data: Buffer.from(row.data)
		};
	}

	async getAssetForModerator(assetId: string): Promise<StoredAsset | undefined> {
		const [row] = await this.#db
			.select({
				id: assetsTable.id,
				mimeType: assetsTable.mimeType,
				data: assetsTable.data
			})
			.from(assetsTable)
			.where(eq(assetsTable.id, assetId))
			.limit(1);

		if (!row) return undefined;
		return {
			id: row.id,
			mimeType: row.mimeType,
			data: Buffer.from(row.data)
		};
	}
}
