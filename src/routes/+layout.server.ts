import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async (event) => {
	// Make user data available to pages
	const session = event.locals.session;
	return {
		user: session?.user
	};
};
