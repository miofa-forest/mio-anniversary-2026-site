import { randomUUID } from 'crypto';
import { PostgresSubmissionStore } from '$lib/postgres/submissions';

/**
 * The type of contact information submitted.
 */
export enum ContactType {
	/** A Twitter handle */
	TWITTER = 'TWITTER',
	/** A Discord username */
	DISCORD = 'DISCORD',
	/** An email address */
	EMAIL = 'EMAIL'
}

/**
 * A user's contact information.
 */
export interface Contact {
	/** The type of contact */
	readonly type: ContactType;
	/** The information */
	readonly info: string;
}

/**
 * A user's information.
 */
export interface User {
	/** The user's name */
	readonly name?: string;
	/** Reference to the user's profile picture */
	readonly profilePic?: string;
	/** The user's contact information */
	readonly contact?: Contact;
	/** The user's country */
	readonly country?: string;
}

/**
 * Data submitted by a user.
 */
export interface SubmissionData {
	/** The submitting user's information */
	readonly user: User;
	/** The submitted message */
	readonly message: string;
	/** Reference to the submitted photo */
	readonly photo: string;
}

/**
 * Status of a submission.
 */
export enum SubmissionStatus {
	/** The submission is pending approval by moderators */
	PENDING = 'PENDING',
	/** The submission was approved by moderators */
	APPROVED = 'APPROVED',
	/** The submission was rejected by moderators */
	DENIED = 'DENIED',
	/** The submission was withdrawn by the submitter */
	WITHDRAWN = 'WITHDRAWN'
}

/**
 * Input payload for storing a validated image asset.
 */
export interface AssetUploadInput {
	/** Validated MIME type */
	readonly mimeType: string;
	/** Validated binary image data */
	readonly data: Buffer;
}

/**
 * Stored image asset returned from storage.
 */
export interface StoredAsset extends AssetUploadInput {
	/** The asset UUID */
	readonly id: string;
}

/**
 * Data for creating or updating a submission along with uploaded assets.
 */
export interface SubmissionAssetPayload {
	/** The submitting user's metadata (excluding profilePic UUID) */
	readonly user: Omit<User, 'profilePic'>;
	/** The submitted message */
	readonly message: string;
	/** Optional replacement or new photo asset */
	readonly photoAsset?: AssetUploadInput;
	/** Optional replacement or new profile picture asset */
	readonly profilePicAsset?: AssetUploadInput;
}

/**
 * A submission in the system.
 */
export interface Submission {
	/** The submission ID */
	readonly id: string;
	/** When the submission was created */
	readonly submittedAt: Date;
	/** The last time the submission was edited */
	readonly updatedAt: Date;
	/** The submission data */
	readonly data: SubmissionData;
	/** The status of the submission */
	readonly status: SubmissionStatus;
}

/**
 * Error thrown if an edit is attempted with an invalid ID.
 */
export class InvalidSubmissionId extends Error {
	constructor() {
		super('Submission ID not found');
	}
}

/**
 * Error thrown if an edit is attempted with the
 */
export class InvalidSubmissionToken extends Error {
	constructor() {
		super('Submission token does not match');
	}
}

/**
 * Error thrown if a submission operation is not permitted in its current status.
 */
export class InvalidStatusTransition extends Error {
	constructor(message = 'Operation is not permitted for the current submission status') {
		super(message);
	}
}

/**
 * Storage for submissions.
 */
export interface SubmissionStore {
	/**
	 * Adds a new submission.
	 *
	 * @param data The submission data
	 * @returns The ID and token of the new submission
	 */
	addSubmission(data: SubmissionData): Promise<readonly [id: string, token: string]>;

	/**
	 * Edits an existing submission.
	 *
	 * @param id The submission ID
	 * @param token The edit token for the submission
	 * @param data The new submission data
	 * @throws {InvalidSubmissionId} If there is no submission with the given ID
	 * @throws {InvalidSubmissionToken} If the submission token does not match
	 */
	editSubmission(id: string, token: string, data: SubmissionData): Promise<void>;

	/**
	 * Retrieves a submission by its ID.
	 *
	 * @param id The submission ID
	 * @return The submission data, if found
	 */
	getSubmission(id: string): Promise<Submission | undefined>;

	/**
	 * Retrieves the existing submissions.
	 *
	 * @param status If provided, only submissions with the given status are returned
	 * @returns The submissions
	 */
	getSubmissions(status?: SubmissionStatus): Promise<readonly Submission[]>;

	/**
	 * Deletes a submission and any assets no longer referenced by other submissions.
	 *
	 * @param id The submission ID
	 * @return The submission data if deleted, undefined if not found
	 */
	deleteSubmission(id: string): Promise<Submission | undefined>;

	/**
	 * Atomically creates a submission and its associated image assets in one transaction.
	 *
	 * @param payload Submission metadata and validated photo/avatar assets
	 * @returns The created submission ID and single-use edit token
	 */
	addSubmissionWithAssets(
		payload: SubmissionAssetPayload & { readonly photoAsset: AssetUploadInput }
	): Promise<readonly [id: string, token: string]>;

	/**
	 * Atomically updates a submission (and optional replacement assets) and resets status to PENDING.
	 *
	 * @param id The submission ID
	 * @param token The edit token
	 * @param payload New metadata and optional replacement assets
	 */
	editSubmissionWithAssets(
		id: string,
		token: string,
		payload: SubmissionAssetPayload
	): Promise<void>;

	/**
	 * Retrieves a submission if the provided edit token matches.
	 *
	 * @param id The submission ID
	 * @param token The edit token
	 */
	getSubmissionByToken(id: string, token: string): Promise<Submission | undefined>;

	/**
	 * Marks a submission as WITHDRAWN (removed from public display while retaining moderation record).
	 *
	 * @param id The submission ID
	 * @param token The edit token
	 */
	withdrawSubmission(id: string, token: string): Promise<void>;

	/**
	 * Updates a submission's moderation status.
	 *
	 * @param id The submission ID
	 * @param status The new status
	 */
	updateStatus(id: string, status: SubmissionStatus): Promise<void>;

	/**
	 * Retrieves an asset only if at least one APPROVED submission references it (via photo or userProfilePic).
	 *
	 * @param assetId The asset UUID
	 */
	getPublicAsset(assetId: string): Promise<StoredAsset | undefined>;

	/**
	 * Retrieves an asset regardless of submission status (for authorized moderators).
	 *
	 * @param assetId The asset UUID
	 */
	getAssetForModerator(assetId: string): Promise<StoredAsset | undefined>;
}

/**
 * Submission stored in-memory for testing.
 */
interface TestSubmission extends Submission {
	/** The edit token. */
	token: string;
}

/**
 * In-memory submission store used for testing.
 */
export class TestSubmissionStore implements SubmissionStore {
	/** In-memory asset storage */
	#assets = new Map<string, StoredAsset>();

	/** Submission storage */
	#submissions: TestSubmission[] = [
		{
			id: 'aaa',
			token: 'abc',
			submittedAt: new Date(),
			updatedAt: new Date(),
			data: {
				user: {
					name: 'Test user 1'
				},
				message: 'My message',
				photo: 'abcde.png'
			},
			status: SubmissionStatus.PENDING
		},
		{
			id: 'bbb',
			token: 'def',
			submittedAt: new Date(),
			updatedAt: new Date(),
			data: {
				user: {
					country: 'USA'
				},
				message: 'Other submission',
				photo: '22222.png'
			},
			status: SubmissionStatus.DENIED
		}
	];

	#cleanupUnreferencedAssets(candidateIds: (string | undefined)[]): void {
		for (const assetId of candidateIds) {
			if (!assetId) continue;
			const stillReferenced = this.#submissions.some(
				(s) => s.data.photo === assetId || s.data.user.profilePic === assetId
			);
			if (!stillReferenced) {
				this.#assets.delete(assetId);
			}
		}
	}

	async addSubmission(data: SubmissionData): Promise<readonly [id: string, token: string]> {
		console.log(`Adding submission ${JSON.stringify(data)}`);
		console.log(data);

		const submission: TestSubmission = {
			id: randomUUID(),
			token: randomUUID(),
			submittedAt: new Date(),
			updatedAt: new Date(),
			data: data,
			status: SubmissionStatus.PENDING
		};

		this.#submissions.push(submission);
		return [submission.id, submission.token];
	}

	async editSubmission(id: string, token: string, data: SubmissionData): Promise<void> {
		console.log(`Editing submission ${id}:${token} to ${data}`);

		const idx = this.#submissions.findIndex((v) => v.id == id);
		if (idx == -1) {
			throw new InvalidSubmissionId();
		}

		const submission = this.#submissions[idx];
		if (token != submission.token) {
			throw new InvalidSubmissionToken();
		}
		if (submission.status === SubmissionStatus.WITHDRAWN) {
			throw new InvalidStatusTransition('Withdrawn submissions cannot be edited.');
		}

		this.#submissions[idx] = {
			...submission,
			data: data
		};
	}

	async getSubmission(id: string): Promise<Submission | undefined> {
		return this.#submissions.find((s) => s.id == id);
	}

	async getSubmissions(status?: SubmissionStatus): Promise<readonly Submission[]> {
		if (status) {
			return this.#submissions.filter((s) => s.status == status);
		} else {
			return this.#submissions;
		}
	}

	async deleteSubmission(id: string): Promise<Submission | undefined> {
		const idx = this.#submissions.findIndex((s) => s.id == id);
		if (idx < 0) {
			return undefined;
		}
		const [submission] = this.#submissions.splice(idx, 1);
		this.#cleanupUnreferencedAssets([submission.data.photo, submission.data.user.profilePic]);
		return submission;
	}

	async addSubmissionWithAssets(
		payload: SubmissionAssetPayload & { readonly photoAsset: AssetUploadInput }
	): Promise<readonly [id: string, token: string]> {
		const photoId = randomUUID();
		this.#assets.set(photoId, { id: photoId, ...payload.photoAsset });

		let profilePicId: string | undefined;
		if (payload.profilePicAsset) {
			profilePicId = randomUUID();
			this.#assets.set(profilePicId, { id: profilePicId, ...payload.profilePicAsset });
		}

		const submission: TestSubmission = {
			id: randomUUID(),
			token: randomUUID(),
			submittedAt: new Date(),
			updatedAt: new Date(),
			data: {
				user: {
					...payload.user,
					profilePic: profilePicId
				},
				message: payload.message,
				photo: photoId
			},
			status: SubmissionStatus.PENDING
		};

		this.#submissions.push(submission);
		return [submission.id, submission.token];
	}

	async editSubmissionWithAssets(
		id: string,
		token: string,
		payload: SubmissionAssetPayload
	): Promise<void> {
		const idx = this.#submissions.findIndex((v) => v.id == id);
		if (idx == -1) {
			throw new InvalidSubmissionId();
		}

		const submission = this.#submissions[idx];
		if (token != submission.token) {
			throw new InvalidSubmissionToken();
		}
		if (submission.status === SubmissionStatus.WITHDRAWN) {
			throw new InvalidStatusTransition('Withdrawn submissions cannot be edited.');
		}

		let photoId = submission.data.photo;
		let oldPhotoId: string | undefined;
		if (payload.photoAsset) {
			oldPhotoId = photoId;
			photoId = randomUUID();
			this.#assets.set(photoId, { id: photoId, ...payload.photoAsset });
		}

		let profilePicId = submission.data.user.profilePic;
		let oldProfilePicId: string | undefined;
		if (payload.profilePicAsset) {
			oldProfilePicId = profilePicId;
			profilePicId = randomUUID();
			this.#assets.set(profilePicId, { id: profilePicId, ...payload.profilePicAsset });
		}

		this.#submissions[idx] = {
			...submission,
			updatedAt: new Date(),
			status: SubmissionStatus.PENDING,
			data: {
				user: {
					...payload.user,
					profilePic: profilePicId
				},
				message: payload.message,
				photo: photoId
			}
		};

		this.#cleanupUnreferencedAssets([oldPhotoId, oldProfilePicId]);
	}

	async getSubmissionByToken(id: string, token: string): Promise<Submission | undefined> {
		const submission = this.#submissions.find((s) => s.id == id);
		if (!submission || submission.token !== token) {
			return undefined;
		}
		return submission;
	}

	async withdrawSubmission(id: string, token: string): Promise<void> {
		const idx = this.#submissions.findIndex((v) => v.id == id);
		if (idx == -1) {
			throw new InvalidSubmissionId();
		}
		const submission = this.#submissions[idx];
		if (token != submission.token) {
			throw new InvalidSubmissionToken();
		}
		if (
			submission.status !== SubmissionStatus.PENDING &&
			submission.status !== SubmissionStatus.APPROVED
		) {
			throw new InvalidStatusTransition('Only pending or approved submissions can be withdrawn.');
		}
		this.#submissions[idx] = {
			...submission,
			updatedAt: new Date(),
			status: SubmissionStatus.WITHDRAWN
		};
	}

	async updateStatus(id: string, status: SubmissionStatus): Promise<void> {
		const idx = this.#submissions.findIndex((v) => v.id == id);
		if (idx == -1) {
			throw new InvalidSubmissionId();
		}
		if (
			this.#submissions[idx].status === SubmissionStatus.WITHDRAWN &&
			status !== SubmissionStatus.WITHDRAWN
		) {
			throw new InvalidStatusTransition('Withdrawn submissions cannot be republished.');
		}
		this.#submissions[idx] = {
			...this.#submissions[idx],
			updatedAt: new Date(),
			status
		};
	}

	async getPublicAsset(assetId: string): Promise<StoredAsset | undefined> {
		const isPublic = this.#submissions.some(
			(s) =>
				s.status === SubmissionStatus.APPROVED &&
				(s.data.photo === assetId || s.data.user.profilePic === assetId)
		);
		if (!isPublic) return undefined;
		return this.#assets.get(assetId);
	}

	async getAssetForModerator(assetId: string): Promise<StoredAsset | undefined> {
		const isReferenced = this.#submissions.some(
			(s) => s.data.photo === assetId || s.data.user.profilePic === assetId
		);
		if (!isReferenced) return undefined;
		return this.#assets.get(assetId);
	}
}

/** The active store */
let store: SubmissionStore | null = null;

/**
 * Creates a store instance from environment configuration.
 *
 * @returns The created instance
 */
function createStore(): SubmissionStore {
	return new PostgresSubmissionStore();
}

/**
 * Retrieves the active submission store, initializing it if needed.
 *
 * @returns The active store
 */
export function getStore(): SubmissionStore {
	if (!store) {
		// Initialize the store
		store = createStore();
	}

	return store;
}
