import { PostgresAssetStore } from './postgres/assetStore';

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
 * Metadata of an asset.
 */
export interface AssetMetadata {
	/** The asset's MIME type */
	mediaType: string;
	/** The size of the asset in bytes */
	size: number;
	/** The image shape, if known */
	shape?: ImageShape;
	/** The name of the original uploaded file */
	originalFilename: string;
}

/**
 * A stored asset.
 */
export interface Asset {
	/** The asset metadata */
	metadata: AssetMetadata;
	/** The asset data */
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
	writeAsset(asset: Asset): Promise<string>;

	/**
	 * Retrieves an asset's metadata.
	 *
	 * @param id The asset's ID
	 * @returns THe asset metadata, or undefined if the asset was not found
	 */
	getAssetMetadata(id: string): Promise<AssetMetadata | undefined>;

	/**
	 * Retrieves an asset.
	 *
	 * @param id The asset's ID
	 * @returns THe asset, or undefined if the asset was not found
	 */
	getAsset(id: string): Promise<Asset | undefined>;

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
	return new PostgresAssetStore();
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
