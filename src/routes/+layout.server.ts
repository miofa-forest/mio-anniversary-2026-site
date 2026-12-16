import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async (event) => {
	// Make session available to pages
	const session = await event.locals.auth();
	return {
		session: session
	};
};
