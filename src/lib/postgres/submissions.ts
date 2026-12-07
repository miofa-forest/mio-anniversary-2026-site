import {
	ContactType,
	InvalidStatusTransition,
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
import { submissionsTable } from './schema';
import { and, eq, sql } from 'drizzle-orm';
import { getDatabase } from './postgres';
import { PostgresAssetStore, type PostgresDbExecutor } from './assetStore';
import { generateEditTokenSecret, hashEditToken } from '$lib/server/tokens';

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
	/** Transaction-aware asset storage */
	#assetStore: PostgresAssetStore;

	/**
	 * Creates a new instance.
	 *
	 * @param db A database to use instead of the standard one
	 * @param assetStore Optional asset store instance sharing the same database
	 */
	constructor(db?: PostgresJsDatabase, assetStore?: PostgresAssetStore) {
		this.#db = db ?? getDatabase();
		this.#assetStore = assetStore ?? new PostgresAssetStore(this.#db);
	}

	async addSubmission(data: SubmissionData): Promise<readonly [id: string, token: string]> {
		const token = generateEditTokenSecret();
		const tokenHash = hashEditToken(token);

		const [result] = await this.#db
			.insert(submissionsTable)
			.values({
				tokenHash,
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
		const presentedHash = hashEditToken(token);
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
						eq(submissionsTable.tokenHash, presentedHash),
						sql`${submissionsTable.status} != 'WITHDRAWN'`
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
		tx: PostgresDbExecutor,
		candidateIds: (string | null | undefined)[]
	): Promise<void> {
		await this.#assetStore.deleteUnreferencedAssets(tx, candidateIds);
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
		const token = generateEditTokenSecret();
		const tokenHash = hashEditToken(token);

		return await this.#db.transaction(async (tx) => {
			const photoId = await this.#assetStore.insertAsset(tx, payload.photoAsset);

			let profilePicId: string | undefined;
			if (payload.profilePicAsset) {
				profilePicId = await this.#assetStore.insertAsset(tx, payload.profilePicAsset);
			}

			const [result] = await tx
				.insert(submissionsTable)
				.values({
					tokenHash,
					message: payload.message,
					photo: photoId,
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
		const presentedHash = hashEditToken(token);

		await this.#db.transaction(async (tx) => {
			const [existing] = await tx
				.select({
					id: submissionsTable.id,
					status: submissionsTable.status,
					tokenHash: submissionsTable.tokenHash,
					photo: submissionsTable.photo,
					userProfilePic: submissionsTable.userProfilePic
				})
				.from(submissionsTable)
				.where(eq(submissionsTable.id, id))
				.for('update');

			if (!existing) {
				throw new InvalidSubmissionId();
			}

			if (existing.tokenHash !== presentedHash) {
				throw new InvalidSubmissionToken();
			}

			if (existing.status === SubmissionStatus.WITHDRAWN) {
				throw new InvalidStatusTransition('Withdrawn submissions cannot be edited.');
			}

			let nextPhotoId = existing.photo;
			let oldPhotoId: string | undefined;
			if (payload.photoAsset) {
				oldPhotoId = existing.photo;
				nextPhotoId = await this.#assetStore.insertAsset(tx, payload.photoAsset);
			}

			let nextProfilePicId = existing.userProfilePic;
			let oldProfilePicId: string | undefined;
			if (payload.profilePicAsset) {
				oldProfilePicId = existing.userProfilePic ?? undefined;
				nextProfilePicId = await this.#assetStore.insertAsset(tx, payload.profilePicAsset);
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

	async getSubmissionByToken(id: string, token: string): Promise<Submission | undefined> {
		const presentedHash = hashEditToken(token);
		const [row] = await this.#db
			.select(SUBMISSION_RECORD_COLUMNS)
			.from(submissionsTable)
			.where(and(eq(submissionsTable.id, id), eq(submissionsTable.tokenHash, presentedHash)))
			.limit(1);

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

	async withdrawSubmission(id: string, token: string): Promise<void> {
		const presentedHash = hashEditToken(token);

		await this.#db.transaction(async (tx) => {
			const [existing] = await tx
				.select({
					id: submissionsTable.id,
					status: submissionsTable.status,
					tokenHash: submissionsTable.tokenHash
				})
				.from(submissionsTable)
				.where(eq(submissionsTable.id, id))
				.for('update');

			if (!existing) {
				throw new InvalidSubmissionId();
			}

			if (existing.tokenHash !== presentedHash) {
				throw new InvalidSubmissionToken();
			}

			if (
				existing.status !== SubmissionStatus.PENDING &&
				existing.status !== SubmissionStatus.APPROVED
			) {
				throw new InvalidStatusTransition('Only pending or approved submissions can be withdrawn.');
			}

			await tx
				.update(submissionsTable)
				.set({
					updatedAt: sql`now()`,
					status: 'WITHDRAWN'
				})
				.where(eq(submissionsTable.id, id));
		});
	}

	async updateStatus(id: string, status: SubmissionStatus): Promise<void> {
		await this.#db.transaction(async (tx) => {
			const [existing] = await tx
				.select({ id: submissionsTable.id, status: submissionsTable.status })
				.from(submissionsTable)
				.where(eq(submissionsTable.id, id))
				.for('update');

			if (!existing) {
				throw new InvalidSubmissionId();
			}

			if (existing.status === SubmissionStatus.WITHDRAWN && status !== SubmissionStatus.WITHDRAWN) {
				throw new InvalidStatusTransition('Withdrawn submissions cannot be republished.');
			}

			await tx
				.update(submissionsTable)
				.set({
					updatedAt: sql`now()`,
					status
				})
				.where(eq(submissionsTable.id, id));
		});
	}

	async getPublicAsset(assetId: string): Promise<StoredAsset | undefined> {
		return await this.#assetStore.getPublicAsset(assetId);
	}

	async getAssetForModerator(assetId: string): Promise<StoredAsset | undefined> {
		return await this.#assetStore.getAssetForModerator(assetId);
	}
}
