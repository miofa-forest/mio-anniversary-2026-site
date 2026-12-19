import * as v from 'valibot';
import type {
	Asset,
	AssetFile,
	AssetFileMetadata,
	AssetMetadata,
	AssetStore,
	ImageShape
} from '$lib/assetStore';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createWriteStream, openAsBlob } from 'node:fs';
import { PassThrough } from 'node:stream';
import { createHash } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { JsonEncoder } from './utils';

const METADATA_FILE = 'metadata.json';
const DATA_FILE = 'data.bin';

const ORIGINAL_FILE_DIR = 'original';

const EnvSchema = v.object({
	ASSETS_ROOT: v.optional(
		v.pipe(v.string(), v.trim(), v.nonEmpty('Path cannot be empty')),
		'./.assets'
	)
});

type EnvConfig = v.InferOutput<typeof EnvSchema>;

/**
 * JSON schema for an image shape.
 */
const ImageShapeSchema = v.object({
	width: v.number(),
	height: v.number()
});

/** JSON encoder for ImageShape objects */
export const ImageShapeEncoder = new JsonEncoder<
	ImageShape,
	typeof ImageShapeSchema,
	typeof ImageShapeSchema
>(ImageShapeSchema, ImageShapeSchema);

/**
 * JSON encoding schema for an asset file metadata.
 */
const AssetFileMetadataEncodeSchema = v.object({
	size: v.number(),
	digest: v.string(),
	timestamp: v.pipe(
		v.date(),
		v.transform((date) => date.toISOString())
	),
	mediaType: v.string(),
	shape: v.optional(ImageShapeSchema)
});

/**
 * JSON decoding schema for an asset file metadata.
 */
const AssetFileMetadataDecodeSchema = v.object({
	size: v.number(),
	digest: v.string(),
	timestamp: v.pipe(v.string(), v.isoTimestamp(), v.toDate()),
	mediaType: v.string(),
	shape: v.optional(ImageShapeSchema)
});

/** JSON encoder for AssetFileMetadata objects */
export const AssetFileMetadataEncoder = new JsonEncoder<
	AssetFileMetadata,
	typeof AssetFileMetadataEncodeSchema,
	typeof AssetFileMetadataDecodeSchema
>(AssetFileMetadataEncodeSchema, AssetFileMetadataDecodeSchema);

/**
 * JSON schema for an asset metadata.
 */
const AssetMetadataSchema = v.object({
	originalFilename: v.string()
});

/** JSON encoder for AssetMetadata objects */
export const AssetMetadataEncoder = new JsonEncoder<
	AssetMetadata,
	typeof AssetMetadataSchema,
	typeof AssetMetadataSchema
>(AssetMetadataSchema, AssetMetadataSchema);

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
 * Computes the relevant paths for an asset file.
 *
 * @param base The base path where the file is stored
 * @returns The paths
 */
function assetFilePaths(base: string): {
	metadataPath: string;
	dataPath: string;
} {
	return {
		metadataPath: path.resolve(base, METADATA_FILE),
		dataPath: path.resolve(base, DATA_FILE)
	};
}

/**
 * Writes an asset file.
 *
 * @param data The file data
 * @param base The base path to store in
 */
async function writeAssetFile(data: Blob, base: string): Promise<void> {
	await mkdir(base, { recursive: true });

	const { metadataPath, dataPath } = assetFilePaths(base);

	const hash = createHash('sha256');
	const passThrough = new PassThrough();

	// Calculate hash while writing to disk
	passThrough.on('data', (chunk) => {
		hash.update(chunk);
	});

	await pipeline(data.stream(), passThrough, createWriteStream(dataPath));

	const metadata = {
		size: data.size,
		digest: hash.digest('base64'),
		timestamp: new Date(),
		mediaType: data.type
	} satisfies AssetFileMetadata;

	const encodedMetadata = AssetFileMetadataEncoder.encode(metadata);
	await writeFile(metadataPath, JSON.stringify(encodedMetadata), 'utf-8');
}

/**
 * Retrieves the metadata of an asset file.
 *
 * @param base The base path where the file is stored
 * @returns The metadata, or undefined if there is not an asset file in the given path
 */
async function readAssetFileMetadata(base: string): Promise<AssetFileMetadata | undefined> {
	const { metadataPath } = assetFilePaths(base);

	if (!(await pathExists(metadataPath))) {
		return undefined;
	}

	const encodedMetadata = JSON.parse(await readFile(metadataPath, 'utf-8'));
	return AssetFileMetadataEncoder.decode(encodedMetadata);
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
		folderPath: string;
		/** Metadata file */
		metadataPath: string;
		/** Original file dir */
		originalPath: string;
	} {
		const folderPath = path.resolve(this.#rootPath, id);
		const metadataPath = path.resolve(folderPath, METADATA_FILE);
		const originalPath = path.resolve(folderPath, ORIGINAL_FILE_DIR);

		return {
			folderPath,
			metadataPath,
			originalPath
		};
	}

	async writeAsset(data: Blob, metadata: AssetMetadata): Promise<string> {
		const assetId = crypto.randomUUID();
		const { folderPath, metadataPath, originalPath } = this.assetPaths(assetId);

		if (await pathExists(folderPath)) {
			// Incredibly unlikely to happen
			throw new Error('Asset UUID collision');
		}

		await mkdir(folderPath, { recursive: true });

		const encodedMetadata = AssetMetadataEncoder.encode(metadata);

		await Promise.all([
			writeFile(metadataPath, JSON.stringify(encodedMetadata), 'utf-8'),
			writeAssetFile(data, originalPath)
		]);

		return assetId;
	}

	/**
	 * Retrieves the metadata for an asset.
	 *
	 * @param id The asset ID
	 * @returns The asset's metadata
	 */
	async getAssetMetadata(id: string): Promise<AssetMetadata | undefined> {
		const { metadataPath } = this.assetPaths(id);

		if (!(await pathExists(metadataPath))) {
			return undefined;
		}

		const encodedMetadata = JSON.parse(await readFile(metadataPath, 'utf-8'));
		return AssetMetadataEncoder.decode(encodedMetadata);
	}

	async getAsset(id: string): Promise<Asset | undefined> {
		const assetMetadata = await this.getAssetMetadata(id);
		if (!assetMetadata) {
			return undefined;
		}

		const { originalPath } = this.assetPaths(id);

		const originalFileMetadata = await readAssetFileMetadata(originalPath);
		if (!originalFileMetadata) {
			return undefined;
		}

		return {
			metadata: assetMetadata,
			original: originalFileMetadata
		};
	}

	async getAssetFile(id: string): Promise<AssetFile | undefined> {
		const assetMetadata = await this.getAssetMetadata(id);
		if (!assetMetadata) {
			return undefined;
		}

		const filePath = this.assetPaths(id).originalPath;

		const fileMetadata = await readAssetFileMetadata(filePath);
		if (!fileMetadata) {
			return undefined;
		}

		const { dataPath } = assetFilePaths(filePath);

		return {
			assetMetadata: assetMetadata,
			metadata: fileMetadata,
			data: await openAsBlob(dataPath, {
				type: fileMetadata.mediaType
			})
		};
	}

	async deleteAsset(id: string): Promise<void> {
		const { folderPath } = this.assetPaths(id);

		await rm(folderPath, { recursive: true, force: true });
	}
}
