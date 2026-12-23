import * as v from 'valibot';
import { betterAuth } from 'better-auth';
import { customSession } from 'better-auth/plugins';
import { getCache } from './cache';
import { getClient as getDiscordClient } from '$lib/server/discord';
import { sveltekitCookies } from 'better-auth/svelte-kit';
import { getRequestEvent } from '$app/server';
import { Role } from '$lib/auth';
import { error } from '@sveltejs/kit';

const EnvSchema = v.object({
	AUTH_DISCORD_CLIENT_ID: v.pipe(v.string(), v.trim(), v.nonEmpty('Client ID cannot be empty')),
	AUTH_DISCORD_CLIENT_SECRET: v.pipe(
		v.string(),
		v.trim(),
		v.nonEmpty('Client secret cannot be empty')
	),
	AUTH_DISCORD_GUILD_ID: v.pipe(v.string(), v.trim(), v.nonEmpty('Guild ID cannot be empty')),
	AUTH_DISCORD_MODERATOR_ROLE_ID: v.pipe(
		v.string(),
		v.trim(),
		v.nonEmpty('Guild ID cannot be empty')
	)
});

const config = v.parse(EnvSchema, process.env);

// Mapping from discord roles to application roles
const roleMapping = {
	[config.AUTH_DISCORD_MODERATOR_ROLE_ID]: Role.MODERATOR
};

function createState() {
	return {
		discord: {
			cache: getCache('discord')
		}
	};
}

type State = ReturnType<typeof createState>;

let state: State | null = null;

/**
 * Retrives the auth state, initializing it if needed.
 *
 * @returns The active state
 */
function getState(): State {
	if (!state) {
		// Initialize the store
		state = createState();
	}

	return state;
}

export const auth = betterAuth({
	socialProviders: {
		discord: {
			clientId: config.AUTH_DISCORD_CLIENT_ID,
			clientSecret: config.AUTH_DISCORD_CLIENT_SECRET
		}
	},
	advanced: {
		cookies: {
			account_data: {
				attributes: {
					maxAge: 60 * 60 * 24 * 7 // 7 days
				}
			}
		}
	},
	plugins: [
		customSession(async ({ user, session }, ctx) => {
			const state = getState();

			const { username, roles } = await state.discord.cache.getOrSet({
				key: user.id,
				ttl: '15m',
				factory: async () => {
					const { accessToken } = await auth.api.getAccessToken({
						body: {
							useAccountCookie: true
						},
						headers: ctx.headers
					});

					const client = getDiscordClient(accessToken);
					const discordUser = await client.getUser();
					const discordRoles = await client.getRoles(config.AUTH_DISCORD_GUILD_ID);

					return {
						username: discordUser.username,
						roles: discordRoles.flatMap((roleId) => roleMapping[roleId] ?? [])
					};
				}
			});

			return {
				user: {
					...user,
					username: username,
					roles: roles
				},
				session
			};
		}),
		sveltekitCookies(getRequestEvent)
	]
});

/**
 * Validates that the user is currently logged in and is a moderator.
 *
 * Otherwise, fails the request with the appropriate error.
 *
 * @returns The user data
 */
export async function requireModerator() {
	const { locals } = getRequestEvent();
	const session = await locals.session;

	if (!session) {
		error(401, 'Unauthorized');
	}

	if (!session.user.roles.includes(Role.MODERATOR)) {
		error(403, 'Forbidden');
	}

	return session.user;
}
