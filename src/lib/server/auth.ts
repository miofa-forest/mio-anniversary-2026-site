import * as v from 'valibot';
import { betterAuth, type BetterAuthOptions, type BetterAuthPlugin } from 'better-auth';
import { customSession } from 'better-auth/plugins';
import { getCache } from './cache';
import { getClient as getDiscordClient } from '$lib/server/discord';
import { sveltekitCookies } from 'better-auth/svelte-kit';
import { getRequestEvent } from '$app/server';
import { Role } from '$lib/auth';
import { error } from '@sveltejs/kit';
import { redisStorage } from '@better-auth/redis-storage';
import { getClient as getRedisClient } from './redis';
import { createAuthEndpoint } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { generateToken } from './tokens';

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

/**
 * Creates the auth configuration from the environment.
 *
 * @returns The configuration
 */
function createAuthConfig() {
	const config = v.parse(EnvSchema, process.env);

	// Mapping from discord roles to application roles
	const roleMapping = {
		[config.AUTH_DISCORD_MODERATOR_ROLE_ID]: Role.MODERATOR
	};

	const discordCache = getCache('discord');

	return {
		socialProviders: {
			discord: {
				clientId: config.AUTH_DISCORD_CLIENT_ID,
				clientSecret: config.AUTH_DISCORD_CLIENT_SECRET,
				scope: ['guilds.members.read']
			}
		},
		session: {
			expiresIn: 60 * 60 * 24 * 7, // 7 days
			updateAge: 60 * 60 * 24, // 1 day
			cookieCache: {
				enabled: true,
				maxAge: 60 * 5, // 5 minutes
				refreshCache: false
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
		secondaryStorage: redisStorage({
			client: getRedisClient(),
			keyPrefix: 'better-auth:'
		}),
		plugins: [
			customSession(async ({ user, session }, ctx) => {
				const { username, roles } = await discordCache.getOrSet({
					key: user.id,
					ttl: '15m',
					factory: async () => {
						const { accessToken } = await getAuth().api.getAccessToken({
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
	} satisfies BetterAuthOptions;
}

/**
 * Creates the auth instance from the environment.
 *
 * @returns The instance
 */
function createAuth() {
	return betterAuth(createAuthConfig());
}

type ProdAuth = ReturnType<typeof createAuth>;
type AuthOptions = Omit<ProdAuth['options'], 'socialProviders' | 'plugins'>;
type AuthContext = Omit<ProdAuth['$context'], 'then' | 'finally'>;

/** Auth instance type */
export type Auth = Omit<ProdAuth, 'options' | '$context'> & {
	options: AuthOptions;
	$context: AuthContext;
};

/** Aggregate session data */
export type AuthSession = Auth['$Infer']['Session'];
/** Logged in user data */
export type User = AuthSession['user'];
/** Login session */
export type Session = AuthSession['session'];

/** Plugin that does static authentication */
const staticAuthPlugin = () =>
	({
		id: 'static-login',
		endpoints: {
			staticSignIn: createAuthEndpoint(
				'/sign-in/static',
				{
					method: 'POST',
					body: v.object({
						userId: v.string()
					})
				},
				async (ctx) => {
					const { userId } = ctx.body;

					let user = await ctx.context.internalAdapter.findUserById(userId);
					if (!user) {
						user = await ctx.context.internalAdapter.createUser(
							{
								id: userId,
								email: `${userId}@test.invalid`,
								name: `Static User ${userId}`,
								emailVerified: true,
								createdAt: new Date(),
								updatedAt: new Date()
							},
							ctx
						);
					}

					const session = await ctx.context.internalAdapter.createSession(user.id);
					await setSessionCookie(ctx, { session, user });

					return ctx.json({ user, session });
				}
			)
		}
	}) satisfies BetterAuthPlugin;

/**
 * Creates the test auth instance from the environment.
 *
 * @returns The instance
 */
function createTestAuth(): Auth {
	const config = createAuthConfig();
	return betterAuth({
		...config,
		secret: generateToken(32),
		socialProviders: {},
		plugins: [
			staticAuthPlugin(),
			customSession(async ({ user, session }) => ({
				user: {
					...user,
					username: user.id,
					roles: [user.id].flatMap((id) => {
						switch (id) {
							case 'moderator':
								return [Role.MODERATOR];
							default:
								return [];
						}
					})
				},
				session
			})),
			sveltekitCookies(getRequestEvent)
		]
	} satisfies BetterAuthOptions);
}

/** Active auth instance */
let auth: Auth | null = null;

/**
 * Retrives the auth instance, initializing it if needed.
 *
 * @returns The active instance
 */
export function getAuth(): Auth {
	if (!auth) {
		// Initialize the store
		auth = process.env.TEST_TYPE === 'e2e' ? createTestAuth() : createAuth();
	}

	return auth;
}

/**
 * Validates that the user is currently logged in and is a moderator.
 *
 * Otherwise, fails the request with the appropriate error.
 *
 * @returns The user data
 */
export async function requireModerator() {
	const {
		locals: { session }
	} = getRequestEvent();

	if (!session) {
		error(401, 'Unauthorized');
	}

	if (!session.user.roles.includes(Role.MODERATOR)) {
		error(403, 'Forbidden');
	}

	return session.user;
}
