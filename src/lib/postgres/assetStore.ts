import { and, eq, or, sql } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type { Asset, AssetMetadata, AssetStore } from '$lib/assetStore';
import type { AssetUploadInput, StoredAsset } from '$lib/submissions';
import { getDatabase } from './postgres';
import { assetsTable, submissionsTable } from './schema';

export type PostgresDbExecutor =
	PostgresJsDatabase | Parameters<Parameters<PostgresJsDatabase['transaction']>[0]>[0];

/**
 * Transaction-aware asset storage contract used by submission workflows.
 */
export interface TransactionalAssetStore {
	insertAsset(tx: PostgresDbExecutor, asset: AssetUploadInput): Promise<string>;
	deleteUnreferencedAssets(
		tx: PostgresDbExecutor,
		candidateIds: (string | null | undefined)[]
	): Promise<void>;
	getPublicAsset(assetId: string): Promise<StoredAsset | undefined>;
	getAssetForModerator(assetId: string): Promise<StoredAsset | undefined>;
}

/**
 * PostgreSQL-backed asset store (`assets` table).
 */
export class PostgresAssetStore implements AssetStore, TransactionalAssetStore {
	#db: PostgresJsDatabase;

	constructor(db?: PostgresJsDatabase) {
		this.#db = db ?? getDatabase();
	}

	async insertAsset(tx: PostgresDbExecutor, asset: AssetUploadInput): Promise<string> {
		const [row] = await tx
			.insert(assetsTable)
			.values({
				mimeType: asset.mimeType,
				data: asset.data
			})
			.returning({ id: assetsTable.id });

		return row.id;
	}

	async deleteUnreferencedAssets(
		tx: PostgresDbExecutor,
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
			.where(
				and(
					eq(assetsTable.id, assetId),
					sql`EXISTS (
						SELECT 1 FROM ${submissionsTable} s
						WHERE s.photo = ${assetId} OR s."userProfilePic" = ${assetId}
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

	async writeAsset(asset: Asset): Promise<string> {
		const data = Buffer.from(await asset.data.arrayBuffer());
		return await this.insertAsset(this.#db, {
			mimeType: asset.metadata.mediaType,
			data
		});
	}

	async getAssetMetadata(id: string): Promise<AssetMetadata | undefined> {
		const [row] = await this.#db
			.select({
				id: assetsTable.id,
				mimeType: assetsTable.mimeType,
				size: sql<number>`octet_length(${assetsTable.data})::int`
			})
			.from(assetsTable)
			.where(eq(assetsTable.id, id))
			.limit(1);

		if (!row) return undefined;
		return {
			mediaType: row.mimeType,
			size: row.size,
			originalFilename: row.id
		};
	}

	async getAsset(id: string): Promise<Asset | undefined> {
		const [row] = await this.#db
			.select({
				id: assetsTable.id,
				mimeType: assetsTable.mimeType,
				data: assetsTable.data
			})
			.from(assetsTable)
			.where(eq(assetsTable.id, id))
			.limit(1);

		if (!row) return undefined;
		const bytes = Buffer.from(row.data);
		return {
			metadata: {
				mediaType: row.mimeType,
				size: bytes.byteLength,
				originalFilename: row.id
			},
			data: new Blob([new Uint8Array(bytes)], { type: row.mimeType })
		};
	}

	async deleteAsset(id: string): Promise<void> {
		await this.#db.delete(assetsTable).where(eq(assetsTable.id, id));
	}
}
