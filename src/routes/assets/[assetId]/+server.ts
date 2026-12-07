import type { RequestHandler } from './$types';
import { getStore as getAssetStore } from '$lib/assetStore';
import { error } from '@sveltejs/kit';
import mime from 'mime-types';

export const GET: RequestHandler = async ({ params }) => {
	const { assetId } = params;

	const asset = await getAssetStore().getAsset(assetId);
	if (!asset) {
		error(404, 'File not found');
	}

	// Build a virtual filename
	const extension = mime.extension(asset.metadata.mediaType);
	const suffix = extension ? `.${extension}` : '';
	const filename = `${assetId}${suffix}`;

	return new Response(asset.data, {
		headers: {
			'Content-Type': asset.metadata.mediaType,
			'Content-Disposition': `attachment; filename="${filename}"`,
			'Content-Length': asset.metadata.size.toString()
		}
	});
};
