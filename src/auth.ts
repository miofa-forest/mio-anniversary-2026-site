import * as v from 'valibot';
import { SvelteKitAuth, type DefaultSession, type SvelteKitAuthConfig } from '@auth/sveltekit';
import Discord, { type DiscordProfile } from '@auth/core/providers/discord';
import Credentials, {
	type CredentialInput,
	type CredentialsConfig
} from '@auth/core/providers/credentials';
import { dev } from '$app/env';
import { DiscordAPIError, REST } from '@discordjs/rest';
import {
	Routes,
	RESTJSONErrorCodes,
	type RESTGetCurrentUserGuildMemberResult
} from 'discord-api-types/v10';
import { generateToken } from '$lib/server/tokens';

const PROVIDER_LOCAL = 'local-credentials';
const PROVIDER_DISCORD = 'discord';

/**
 * Application roles that a user may have.
 */
enum Role {
	/** A moderator */
	MODERATOR
}

declare module '@auth/core/jwt' {
	interface JWT {
		username?: string;
		roles?: Role[];
	}
}

declare module '@auth/sveltekit' {
	interface Session {
		user: {
			username?: string;
			isModerator?: boolean;
		} & DefaultSession['user'];
	}
}

const DevelopmentEnvSchema = v.object({
	AUTH_PASSWORD: v.pipe(v.string(), v.trim(), v.nonEmpty('Password cannot be empty')),
	AUTH_USER_ID: v.pipe(v.string(), v.trim(), v.nonEmpty('User ID cannot be empty')),
	AUTH_IS_MODERATOR: v.optional(v.pipe(v.string(), v.parseBoolean()), 'true')
});

const ProductionEnvSchema = v.object({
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
 * Builds an auth config using the Credentials provider.
 *
 * @param config The provider config
 * @param isModerator Function that determines if a given user is a moderator
 * @param options Additional options for the config
 * @returns The provider config
 */
function useCredentials<
	CredentialsInputs extends Record<string, CredentialInput> = Record<string, CredentialInput>
>(
	config: Partial<CredentialsConfig<CredentialsInputs>>,
	isModerator: (username: string) => boolean,
	options?: Partial<SvelteKitAuthConfig>
): SvelteKitAuthConfig {
	return {
		providers: [Credentials(config)],
		callbacks: {
			jwt({ token, account, user }) {
				if (account?.provider === config.id) {
					token.username = user.id;
				}
				return token;
			},
			async session({ session, token }) {
				if (token.username) {
					session.user.username = token.username;
					session.user.isModerator = isModerator(token.username);
				}
				return session;
			}
		},
		...options
	};
}

/**
 * Generates the auth config to use in automated testing.
 *
 * @returns The config
 */
function testConfig(): SvelteKitAuthConfig {
	return useCredentials(
		{
			id: 'mock',
			name: 'Test auto-login',
			credentials: {
				password: {}
			},
			authorize: () => ({
				id: 'test-user'
			})
		},
		() => true,
		{
			trustHost: true,
			secret: generateToken(32) // Use random secret
		}
	);
}

/**
 * Generates the auth config to use in development.
 *
 * @returns The config
 */
function developmentConfig(): SvelteKitAuthConfig {
	const config = v.parse(DevelopmentEnvSchema, process.env);
	return useCredentials(
		{
			id: PROVIDER_LOCAL,
			name: 'Password',
			credentials: {
				password: { label: 'Password', type: 'password' }
			},
			authorize: (credentials) => {
				if (credentials.password === config.AUTH_PASSWORD) {
					return {
						id: config.AUTH_USER_ID
					};
				} else {
					return null;
				}
			}
		},
		() => config.AUTH_IS_MODERATOR
	);
}

/**
 * Generates the auth config to use in production.
 *
 * @returns The config
 */
function productionConfig(): SvelteKitAuthConfig {
	const config = v.parse(ProductionEnvSchema, process.env);

	// Mapping from discord roles to application roles
	const roleMapping = {
		[config.AUTH_DISCORD_MODERATOR_ROLE_ID]: Role.MODERATOR
	};

	return {
		trustHost: true,
		providers: [
			Discord({
				id: PROVIDER_DISCORD,
				issuer: 'https://discord.com', // Default is wrong
				clientId: config.AUTH_DISCORD_CLIENT_ID,
				clientSecret: config.AUTH_DISCORD_CLIENT_SECRET,
				// Setting issuer changes it to OIDC mode so need to adjust scope (openid instead of identify),
				// correct userinfo, and copy the username field
				authorization: {
					params: {
						scope: 'openid guilds.members.read' // Need guilds.members.read to get own roles
					}
				},
				userinfo: 'https://discord.com/api/oauth2/userinfo', // Default is wrong
				profile: (profile: DiscordProfile) => {
					profile.username = profile.preferred_username;
					return profile;
				}
			})
		],
		callbacks: {
			async jwt({ token, account, profile }) {
				if (account?.provider === PROVIDER_DISCORD) {
					const discordProfile = profile as DiscordProfile;
					token.username = discordProfile.username;

					if (account.access_token) {
						try {
							const rest = new REST({ version: '10', authPrefix: 'Bearer' }).setToken(
								account.access_token
							);
							const member = (await rest.get(
								Routes.userGuildMember(config.AUTH_DISCORD_GUILD_ID)
							)) as RESTGetCurrentUserGuildMemberResult;
							token.roles = member.roles.flatMap((roleId) => roleMapping[roleId] ?? []);
						} catch (error: unknown) {
							if (
								error instanceof DiscordAPIError &&
								error.code === RESTJSONErrorCodes.UnknownMember
							) {
								// User is not in the server
								token.roles = [];
							} else {
								throw new Error('Failed to parse API response', { cause: error });
							}
						}
					}
				}
				return token;
			},
			async session({ session, token }) {
				session.user.username = token.username;
				const roles = token.roles ?? [];
				session.user.isModerator = roles.includes(Role.MODERATOR);
				return session;
			}
		}
	};
}

export const { handle, signIn, signOut } = SvelteKitAuth(async () => {
	if (process.env.TEST_TYPE) {
		return testConfig();
	} else if (dev) {
		return developmentConfig();
	} else {
		return productionConfig();
	}
});
