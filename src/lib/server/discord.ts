import { DiscordAPIError, REST } from '@discordjs/rest';
import {
	Routes,
	RESTJSONErrorCodes,
	type RESTGetCurrentUserGuildMemberResult,
	type RESTGetAPICurrentUserResult
} from 'discord-api-types/v10';

/**
 * Global information of a Discord user.
 */
export interface DiscordUser {
	/** The snowflake ID */
	id: string;
	/** The username */
	username: string;
	/** The global display name, if set */
	displayName: string | null;
}

/**
 * A client for interacting with Discord as a user.
 */
class DiscordClient {
	/** The underlying REST client */
	#rest: REST;

	/**
	 * Creates a new instance
	 *
	 * @param token The access token to authenticate with
	 */
	constructor(token: string) {
		this.#rest = new REST({ version: '10', authPrefix: 'Bearer' }).setToken(token);
	}

	/**
	 * Retrieves the user's global information.
	 *
	 * @returns The user
	 */
	async getUser(): Promise<DiscordUser> {
		try {
			const user = (await this.#rest.get(Routes.user())) as RESTGetAPICurrentUserResult;
			return {
				id: user.id,
				username: user.username,
				displayName: user.global_name
			};
		} catch (error: unknown) {
			throw new Error('Failed fetch Discord user information', { cause: error });
		}
	}

	/**
	 * Retrieves the user's role in the given guild
	 *
	 * @param guildId The guild ID
	 * @returns The roles in the guild
	 */
	async getRoles(guildId: string): Promise<string[]> {
		try {
			const member = (await this.#rest.get(
				Routes.userGuildMember(guildId)
			)) as RESTGetCurrentUserGuildMemberResult;
			return member.roles;
		} catch (error: unknown) {
			if (error instanceof DiscordAPIError && error.code === RESTJSONErrorCodes.UnknownMember) {
				// User is not in the server
				return [];
			} else {
				throw new Error('Failed to parse API response', { cause: error });
			}
		}
	}
}

/**
 * Obtains a client that uses the given access token
 *
 * @param token The access token to authenticate with
 * @returns The client
 */
export function getClient(token: string): DiscordClient {
	return new DiscordClient(token);
}
