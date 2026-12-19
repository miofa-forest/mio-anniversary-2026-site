import { LocalAssetStore } from './localStorage/assetStore';

/**
 * The shape of an image asset.
 */
export interface ImageShape {
	/** The image width */
	width: number;
	/** The image height */
	height: number;
}

/**
 * Metadata of an asset file.
 */
export interface AssetFileMetadata {
	/** The size of the file in bytes */
	size: number;
	/** Base64-encoded SHA-256 digest of the file data */
	digest: string;
	/** When the file was recorded */
	timestamp: Date;
	/** The file's MIME type */
	mediaType: string;
	/** The image shape, if known */
	shape?: ImageShape;
}

/**
 * Metadata of an asset.
 */
export interface AssetMetadata {
	/** The name of the original uploaded file */
	originalFilename: string;
}

/**
 * A stored asset.
 */
export interface Asset {
	/** The asset metadata */
	metadata: AssetMetadata;
	/** Metadata of the original file */
	original: AssetFileMetadata;
}

/**
 * A file within an asset.
 *
 * While the Asset is the logical resource, an AssetFile is a concrete
 * version of the file with a given content encoding and quality/size
 */
export interface AssetFile {
	/** The asset metadata */
	assetMetadata: AssetMetadata;
	/** The file metadata */
	metadata: AssetFileMetadata;
	/** The file data */
	data: Blob;
}

/**
 * Storage for dynamic assets.
 */
export interface AssetStore {
	/**
	 * Writes a new asset to storage.
	 *
	 * @param asset The asset to write
	 */
	writeAsset(data: Blob, metadata: AssetMetadata): Promise<string>;

	/**
	 * Retrieves an asset.
	 *
	 * @param id The asset's ID
	 * @returns THe asset, or undefined if the asset was not found
	 */
	getAsset(id: string): Promise<Asset | undefined>;

	/**
	 * Retrieves an asset file.
	 *
	 * @param id The asset's ID
	 * @returns The asset file, or undefined if the asset was not found or does not have the requested file
	 */
	getAssetFile(id: string): Promise<AssetFile | undefined>;

	/**
	 * Deletes an asset.
	 *
	 * If there is no asset with the given ID, does nothing.
	 *
	 * @param id The asset's ID
	 */
	deleteAsset(id: string): Promise<void>;
}

/** The active store */
let store: AssetStore | null = null;

/**
 * Creates a store instance from environment configuration.
 *
 * @returns The created instance
 */
function createStore(): AssetStore {
	return new LocalAssetStore();
}

/**
 * Retrieves the active asset store, initializing it if needed.
 *
 * @returns The active store
 */
export function getStore(): AssetStore {
	if (!store) {
		// Initialize the store
		store = createStore();
	}

	return store;
}
