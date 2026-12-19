import type { RequestHandler } from './$types';
import { getStore as getAssetStore } from '$lib/assetStore';
import { error } from '@sveltejs/kit';
import mime from 'mime-types';

export const GET: RequestHandler = async ({ params }) => {
	const { assetId } = params;

	const assetFile = await getAssetStore().getAssetFile(assetId);
	if (!assetFile) {
		error(404, 'File not found');
	}

	// Build a virtual filename
	const extension = mime.extension(assetFile.metadata.mediaType);
	const suffix = extension ? `.${extension}` : '';
	const filename = `${assetId}${suffix}`;

	return new Response(assetFile.data, {
		headers: {
			'Content-Type': assetFile.metadata.mediaType || 'application/octet-stream',
			'Content-Disposition': `attachment; filename="${filename}"`,
			'Content-Length': assetFile.metadata.size.toString(),
			'Content-Digest': `sha-256=:${assetFile.metadata.digest}:`,
			ETag: `"${assetFile.metadata.digest}"`,
			'Last-Modified': assetFile.metadata.timestamp.toUTCString()
		}
	});
};
