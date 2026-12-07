import * as v from 'valibot';
import type { Asset, AssetMetadata, AssetStore } from '$lib/assetStore';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { openAsBlob } from 'node:fs';

const METADATA_FILE = 'metadata.json';
const DATA_FILE = 'data.bin';

const EnvSchema = v.object({
	ASSETS_ROOT: v.optional(
		v.pipe(v.string(), v.trim(), v.nonEmpty('Path cannot be empty')),
		'./.assets'
	)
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
 * Checks if the path exists (file or directory).
 *
 * @param path The path to check
 * @returns If the path exists
 */
async function pathExists(path: string): Promise<boolean> {
	try {
		const stats = await stat(path);
		return stats.isDirectory() || stats.isFile();
	} catch (error) {
		if (error instanceof Error && (error as NodeJS.ErrnoException).code === 'ENOENT') {
			return false; // Folder does not exist
		}
		throw error; // Re-throw unexpected errors (like permission issues)
	}
}

/**
 * Asset store that stores data in the local filesystem.
 */
export class LocalAssetStore implements AssetStore {
	/** Base storage path. */
	#rootPath: string;

	/**
	 * Creates a new instance.
	 *
	 * @param rootPath A storage path to use instead of the environment-configured one
	 */
	constructor(rootPath?: string) {
		this.#rootPath = rootPath ?? getEnvConfig().ASSETS_ROOT;
	}

	/**
	 * Computes the relevant paths for an asset.
	 *
	 * @param id The asset ID
	 * @returns The paths
	 */
	assetPaths(id: string): {
		/** Base storage folder for the asset */
		base: string;
		/** Metadata file */
		metadata: string;
		/** Data file */
		data: string;
	} {
		const folderPath = path.resolve(this.#rootPath, id);
		const metadataPath = path.resolve(folderPath, METADATA_FILE);
		const dataPath = path.resolve(folderPath, DATA_FILE);

		return {
			base: folderPath,
			metadata: metadataPath,
			data: dataPath
		};
	}

	async writeAsset(asset: Asset): Promise<string> {
		const assetId = crypto.randomUUID();
		const { base: folderPath, metadata: metadataPath, data: dataPath } = this.assetPaths(assetId);

		if (await pathExists(folderPath)) {
			// Incredibly unlikely to happen
			throw new Error('Asset UUID collision');
		}

		await mkdir(folderPath, { recursive: true });

		await Promise.all([
			writeFile(metadataPath, JSON.stringify(asset.metadata), 'utf-8'),
			writeFile(dataPath, asset.data.stream())
		]);

		return assetId;
	}

	async getAssetMetadata(id: string): Promise<AssetMetadata | undefined> {
		const { metadata: metadataPath } = this.assetPaths(id);

		if (!(await pathExists(metadataPath))) {
			return undefined;
		}

		return JSON.parse(await readFile(metadataPath, 'utf-8'));
	}

	async getAsset(id: string): Promise<Asset | undefined> {
		const { data: dataPath } = this.assetPaths(id);

		const metadata = await this.getAssetMetadata(id);
		if (!metadata) {
			return undefined;
		}

		return {
			metadata: metadata,
			data: await openAsBlob(dataPath, {
				type: metadata.mediaType
			})
		};
	}

	async deleteAsset(id: string): Promise<void> {
		const { base: folderPath } = this.assetPaths(id);

		await rm(folderPath, { recursive: true, force: true });
	}
}
