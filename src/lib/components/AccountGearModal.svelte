<script lang="ts">
	import { resolve } from '$app/paths';
	import { editSubmission, lookupSubmission, withdrawSubmission } from '../../routes/data.remote';

	interface FanSubmission {
		id: string;
		status: 'PENDING' | 'APPROVED' | 'DENIED' | 'WITHDRAWN';
		displayName: string;
		country: string;
		contactType: string;
		contactInfo: string;
		message: string;
		photoUrl?: string;
		submittedAt: string;
		updatedAt: string;
	}

	let isOpen = $state(false);

	// Fan token state
	let fanSubmission = $state<FanSubmission | null>(null);
	let fanEditToken = $state('');
	let fanShowToken = $state(false);
	let fanLoading = $state(false);
	let fanError = $state('');
	let fanFeedback = $state('');

	// Fan edit state
	let isEditing = $state(false);
	let editDisplayName = $state('');
	let editCountry = $state('');
	let editContactType = $state('');
	let editContactInfo = $state('');
	let editMessage = $state('');
	let editPhotoPreview = $state<string | null>(null);
	let editFileSizeText = $state('');
	let isSaving = $state(false);

	// Fan withdraw confirmation
	let showWithdrawConfirm = $state(false);
	let isWithdrawing = $state(false);

	function clearFanTokenSession() {
		fanSubmission = null;
		fanEditToken = '';
		isEditing = false;
		showWithdrawConfirm = false;
		fanError = '';
	}

	function startEditing() {
		if (!fanSubmission) return;
		editDisplayName = fanSubmission.displayName;
		editCountry = fanSubmission.country;
		editContactType = fanSubmission.contactType;
		editContactInfo = fanSubmission.contactInfo;
		editMessage = fanSubmission.message;
		editPhotoPreview = null;
		editFileSizeText = '';
		fanError = '';
		isEditing = true;
	}

	function formatSize(bytes: number): string {
		if (bytes < 1024) return `${bytes} B`;
		if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
		return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
	}

	function handleEditPhotoChange(event: Event) {
		const target = event.target as HTMLInputElement;
		if (target.files && target.files[0]) {
			const file = target.files[0];
			editPhotoPreview = URL.createObjectURL(file);
			editFileSizeText = `${formatSize(file.size)} (max 5 MB, JPEG/PNG/WebP)`;
		} else {
			editPhotoPreview = null;
			editFileSizeText = '';
		}
	}
</script>

<!-- SEMI-TRANSPARENT FLOATING GEAR IN BOTTOM-LEFT -->
<div class="floating-gear-container">
	<button
		type="button"
		class="floating-gear-btn"
		onclick={() => (isOpen = true)}
		aria-label="Account & Settings Portal"
		title="Account & Settings"
	>
		<svg
			xmlns="http://www.w3.org/2000/svg"
			viewBox="0 0 24 24"
			width="22"
			height="22"
			fill="none"
			stroke="currentColor"
			stroke-width="2"
			stroke-linecap="round"
			stroke-linejoin="round"
			class="gear-icon"
		>
			<circle cx="12" cy="12" r="3"></circle>
			<path
				d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"
			></path>
		</svg>
		{#if fanSubmission}
			<span class="active-dot" title="Active session loaded"></span>
		{/if}
	</button>
</div>

<!-- ACCOUNT MODAL POPUP -->
{#if isOpen}
	<div
		class="portal-backdrop"
		onclick={() => (isOpen = false)}
		onkeydown={(e) => e.key === 'Escape' && (isOpen = false)}
		role="dialog"
		aria-modal="true"
		tabindex="-1"
	>
		<div
			class="portal-card"
			onclick={(e) => e.stopPropagation()}
			onkeydown={(e) => e.stopPropagation()}
			role="document"
			tabindex="0"
		>
			<div class="portal-header">
				<div class="portal-title-group">
					<div>
						<h2>Account & Settings</h2>
						<p class="portal-sub">Manage your submission or sign in as staff</p>
					</div>
				</div>
				<button class="portal-close-btn" onclick={() => (isOpen = false)} aria-label="Close"
					>&times;</button
				>
			</div>

            <div class="tab-content">
                {#if !fanSubmission}
                    <!-- FAN EDIT-TOKEN LOOKUP FORM -->
                    <div class="login-intro">
                        <p>
                            Already submitted? Paste the <strong>Edit Token</strong> you received after submitting
                            to check its status, edit your entry, or withdraw it.
                        </p>
                    </div>

                    <form
                        class="portal-form"
                        {...lookupSubmission.enhance(async ({ submit }) => {
                            fanLoading = true;
                            fanError = '';
                            fanFeedback = '';
                            try {
                                await submit();
                                const res = lookupSubmission.result;
                                if (res?.success && res.submission) {
                                    fanSubmission = res.submission;
                                    isEditing = false;
                                } else {
                                    fanError = res?.error || 'Invalid edit token.';
                                }
                            } catch {
                                fanError = 'Connection failed. Please try again.';
                            } finally {
                                fanLoading = false;
                            }
                        })}
                    >
                        <div class="form-group">
                            <label for="fan-token">Edit Token</label>
                            <div class="input-with-eye">
                                <input
                                    type={fanShowToken ? 'text' : 'password'}
                                    id="fan-token"
                                    name="editToken"
                                    placeholder="Paste your edit token"
                                    bind:value={fanEditToken}
                                    required
                                />
                                <button
                                    type="button"
                                    class="eye-btn"
                                    onclick={() => (fanShowToken = !fanShowToken)}
                                >
                                    {fanShowToken ? 'Hide' : 'Show'}
                                </button>
                            </div>
                        </div>

                        {#if fanError}
                            <div class="error-box">{fanError}</div>
                        {/if}
                        {#if fanFeedback}
                            <div class="success-box">{fanFeedback}</div>
                        {/if}

                        <button type="submit" class="portal-submit-btn" disabled={fanLoading}>
                            {fanLoading ? 'Verifying Token...' : 'Access My Submission →'}
                        </button>

                        <p class="tab-hint">
                            Lost your token? Tokens are shown only once and cannot be recovered from the server.
                            Haven't submitted yet?
                            <a href={resolve('/submit')} onclick={() => (isOpen = false)}>Submit a photo here</a
                            >
                        </p>
                    </form>
                {:else}
                    <!-- TOKEN-VERIFIED FAN DASHBOARD -->
                    {#if isEditing}
                        <!-- EDIT MODE -->
                        <form
                            class="portal-form edit-form"
                            enctype="multipart/form-data"
                            {...editSubmission.enhance(async ({ submit }) => {
                                isSaving = true;
                                fanError = '';
                                fanFeedback = '';
                                try {
                                    await submit();
                                    const res = editSubmission.result;
                                    if (res?.success) {
                                        fanSubmission = {
                                            ...fanSubmission!,
                                            status: 'PENDING',
                                            displayName: editDisplayName.trim(),
                                            country: editCountry.trim(),
                                            contactType: editContactType,
                                            contactInfo: editContactType ? editContactInfo.trim() : '',
                                            message: editMessage.trim(),
                                            photoUrl: editPhotoPreview ? undefined : fanSubmission!.photoUrl
                                        };
                                        isEditing = false;
                                        fanFeedback = res.message || 'Submission updated and queued for review.';
                                    } else {
                                        fanError = res?.error || 'Failed to update submission.';
                                    }
                                } catch {
                                    fanError = 'Connection failed while updating.';
                                } finally {
                                    isSaving = false;
                                }
                            })}
                        >
                            <input type="hidden" name="editToken" value={fanEditToken} />

                            <div class="edit-header">
                                <h3>Edit Your Submission</h3>
                                <p class="edit-sub">Any edit resets status to Pending for moderator re-review.</p>
                            </div>

                            <div class="form-group">
                                <label for="edit-name">Display Name</label>
                                <input
                                    type="text"
                                    id="edit-name"
                                    name="displayName"
                                    placeholder="e.g. Miofa1"
                                    bind:value={editDisplayName}
                                />
                            </div>

                            <div class="form-group">
                                <label for="edit-country">Country / Region</label>
                                <input
                                    type="text"
                                    id="edit-country"
                                    name="country"
                                    placeholder="e.g. Japan"
                                    bind:value={editCountry}
                                />
                            </div>

                            <div class="form-group">
                                <label for="edit-contact-type">Contact Platform (Optional)</label>
                                <select id="edit-contact-type" name="contactType" bind:value={editContactType}>
                                    <option value="">None</option>
                                    <option value="TWITTER">Twitter / X</option>
                                    <option value="DISCORD">Discord</option>
                                    <option value="EMAIL">Email</option>
                                </select>
                            </div>

                            {#if editContactType}
                                <div class="form-group">
                                    <label for="edit-contact-info">Contact Handle / Address</label>
                                    <input
                                        type="text"
                                        id="edit-contact-info"
                                        name="contactInfo"
                                        bind:value={editContactInfo}
                                        required
                                    />
                                </div>
                            {:else}
                                <input type="hidden" name="contactInfo" value="" />
                            {/if}

                            <div class="form-group">
                                <label for="edit-msg">Anniversary Message</label>
                                <textarea
                                    id="edit-msg"
                                    name="message"
                                    rows="3"
                                    placeholder="Your message to Mio..."
                                    bind:value={editMessage}
                                    required></textarea>
                            </div>

                            <div class="form-group">
                                <label for="edit-photo">
                                    Replace Photo <span class="optional">(Optional, max 5 MB)</span>
                                </label>
                                <input
                                    type="file"
                                    id="edit-photo"
                                    name="photo"
                                    accept="image/jpeg,image/png,image/webp"
                                    onchange={handleEditPhotoChange}
                                />
                                {#if editPhotoPreview}
                                    <div class="edit-preview-box">
                                        <img src={editPhotoPreview} alt="New photo preview" />
                                        {#if editFileSizeText}
                                            <span class="file-size-tag">{editFileSizeText}</span>
                                        {/if}
                                    </div>
                                {/if}
                            </div>

                            {#if fanError}
                                <div class="error-box">{fanError}</div>
                            {/if}

                            <div class="edit-actions-row">
                                <button
                                    type="button"
                                    class="btn-secondary"
                                    onclick={() => (isEditing = false)}
                                    disabled={isSaving}
                                >
                                    Cancel
                                </button>
                                <button type="submit" class="portal-submit-btn" disabled={isSaving}>
                                    {isSaving ? 'Saving Updates...' : 'Save Changes'}
                                </button>
                            </div>
                        </form>
                    {:else}
                        <!-- VIEW MODE -->
                        <div class="submission-view">
                            <div class="status-banner banner-{fanSubmission.status.toLowerCase()}">
                                {#if fanSubmission.status === 'APPROVED'}
                                    <strong>Approved:</strong> Featured in the 8th Anniversary book!
                                {:else if fanSubmission.status === 'PENDING'}
                                    <strong>Pending:</strong> Awaiting moderator verification.
                                {:else if fanSubmission.status === 'WITHDRAWN'}
                                    <strong>Withdrawn:</strong> Removed from public display.
                                {:else}
                                    <strong>Declined:</strong> Check message guidelines or edit entry.
                                {/if}
                            </div>

                            <div class="entry-preview-card">
                                {#if fanSubmission.photoUrl}
                                    <img
                                        src={fanSubmission.photoUrl}
                                        alt="Submitted photo"
                                        class="entry-dish-thumb"
                                    />
                                {:else}
                                    <div class="entry-dish-thumb entry-photo-hidden">
                                        <span>Hidden until approved</span>
                                    </div>
                                {/if}
                                <div class="entry-details">
                                    <div class="entry-author-row">
                                        <div>
                                            <h4 class="entry-author-name">
                                                {fanSubmission.displayName || 'Anonymous Miofa'}
                                            </h4>
                                            <span class="entry-country">{fanSubmission.country || 'Global'}</span>
                                        </div>
                                    </div>
                                    <p class="entry-message">"{fanSubmission.message}"</p>
                                </div>
                            </div>

                            {#if fanError}
                                <div class="error-box">{fanError}</div>
                            {/if}
                            {#if fanFeedback}
                                <div class="success-box">{fanFeedback}</div>
                            {/if}

                            {#if showWithdrawConfirm}
                                <form
                                    class="withdraw-confirm-box"
                                    {...withdrawSubmission.enhance(async ({ submit }) => {
                                        isWithdrawing = true;
                                        fanError = '';
                                        try {
                                            await submit();
                                            const res = withdrawSubmission.result;
                                            if (res?.success) {
                                                fanSubmission = {
                                                    ...fanSubmission!,
                                                    status: 'WITHDRAWN',
                                                    photoUrl: undefined
                                                };
                                                showWithdrawConfirm = false;
                                                fanFeedback = res.message || 'Entry withdrawn from publication.';
                                            } else {
                                                fanError = res?.error || 'Failed to withdraw entry.';
                                            }
                                        } catch {
                                            fanError = 'Error withdrawing entry.';
                                        } finally {
                                            isWithdrawing = false;
                                        }
                                    })}
                                >
                                    <input type="hidden" name="editToken" value={fanEditToken} />
                                    <p>
                                        <strong>Are you sure you want to withdraw this entry?</strong>
                                        This will remove it from public display.
                                    </p>
                                    <div class="withdraw-actions">
                                        <button
                                            type="button"
                                            class="btn-secondary"
                                            onclick={() => (showWithdrawConfirm = false)}
                                            disabled={isWithdrawing}
                                        >
                                            Cancel
                                        </button>
                                        <button type="submit" class="btn-danger-confirm" disabled={isWithdrawing}>
                                            {isWithdrawing ? 'Withdrawing...' : 'Yes, Withdraw Entry'}
                                        </button>
                                    </div>
                                </form>
                            {:else}
                                <div class="entry-actions-row">
                                    {#if fanSubmission.status !== 'WITHDRAWN'}
                                        <button type="button" class="btn-edit" onclick={startEditing}>
                                            Edit Details / Photo
                                        </button>
                                    {/if}
                                    {#if fanSubmission.status === 'PENDING' || fanSubmission.status === 'APPROVED'}
                                        <button
                                            type="button"
                                            class="btn-withdraw"
                                            onclick={() => (showWithdrawConfirm = true)}
                                        >
                                            Withdraw Entry
                                        </button>
                                    {/if}
                                    <button type="button" class="btn-signout" onclick={clearFanTokenSession}>
                                        Clear Token
                                    </button>
                                </div>
                            {/if}
                        </div>
                    {/if}
                {/if}
            </div>
		</div>
	</div>
{/if}

<style>
	/* FLOATING GEAR BUTTON */
	.floating-gear-container {
		position: fixed;
		bottom: 22px;
		left: 22px;
		z-index: 9999;
	}

	.floating-gear-btn {
		width: 44px;
		height: 44px;
		border-radius: 50%;
		background: rgba(18, 18, 30, 0.7);
		backdrop-filter: blur(10px);
		-webkit-backdrop-filter: blur(10px);
		border: 1px solid rgba(255, 255, 255, 0.16);
		color: #94a3b8;
		display: flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
		position: relative;
		box-shadow: 0 4px 16px rgba(0, 0, 0, 0.35);
		transition: all 0.25s cubic-bezier(0.16, 1, 0.3, 1);
	}

	.floating-gear-btn:hover {
		background: rgba(30, 30, 48, 0.95);
		color: #ffd700;
		border-color: rgba(255, 215, 0, 0.45);
		transform: scale(1.1) rotate(45deg);
		box-shadow: 0 6px 20px rgba(255, 215, 0, 0.2);
	}

	.active-dot {
		position: absolute;
		top: 3px;
		right: 3px;
		width: 9px;
		height: 9px;
		background: #10b981;
		border: 2px solid #0f0f18;
		border-radius: 50%;
	}

	/* MODAL BACKDROP */
	.portal-backdrop {
		position: fixed;
		top: 0;
		left: 0;
		width: 100vw;
		height: 100vh;
		background: rgba(0, 0, 0, 0.75);
		backdrop-filter: blur(6px);
		display: flex;
		align-items: center;
		justify-content: center;
		z-index: 10000;
		padding: 16px;
		box-sizing: border-box;
	}

	.portal-card {
		background: #161624;
		border: 1px solid rgba(255, 255, 255, 0.14);
		border-radius: 12px;
		width: 100%;
		max-width: 480px;
		max-height: 90vh;
		overflow-y: auto;
		color: #e2e8f0;
		padding: 24px;
		box-shadow: 0 20px 48px rgba(0, 0, 0, 0.6);
		box-sizing: border-box;
	}

	.portal-header {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		margin-bottom: 20px;
	}

	.portal-title-group {
		display: flex;
		align-items: center;
		gap: 12px;
	}

	.portal-icon {
		font-size: 1.8rem;
	}

	.portal-header h2 {
		margin: 0;
		font-size: 1.3rem;
		color: #ffd700;
		font-weight: 700;
	}

	.portal-sub {
		margin: 3px 0 0;
		font-size: 0.8rem;
		color: #94a3b8;
	}

	.portal-close-btn {
		background: none;
		border: none;
		color: #94a3b8;
		font-size: 1.6rem;
		cursor: pointer;
		line-height: 1;
		padding: 4px;
		transition: color 0.2s;
	}

	.portal-close-btn:hover {
		color: #ffd700;
	}

	/* TABS */
	.portal-tabs {
		display: flex;
		gap: 8px;
		border-bottom: 1px solid rgba(255, 255, 255, 0.1);
		margin-bottom: 20px;
	}

	.tab-btn {
		background: none;
		border: none;
		color: #94a3b8;
		font-size: 0.9rem;
		font-weight: 600;
		padding: 10px 14px;
		cursor: pointer;
		position: relative;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		transition: all 0.2s;
		border-bottom: 2px solid transparent;
	}

	.tab-btn:hover {
		color: #e2e8f0;
	}

	.tab-btn.active {
		color: #ffd700;
		border-bottom-color: #ffd700;
	}

	.mini-tag {
		background: rgba(16, 185, 129, 0.2);
		color: #6ee7b7;
		font-size: 0.65rem;
		padding: 2px 6px;
		border-radius: 4px;
		font-weight: 700;
	}

	/* TAB CONTENT */
	.login-intro {
		font-size: 0.85rem;
		color: #94a3b8;
		line-height: 1.5;
		margin-bottom: 18px;
	}

	.portal-form .form-group {
		margin-bottom: 14px;
	}

	.portal-form label {
		display: block;
		font-size: 0.82rem;
		font-weight: 600;
		color: #cbd5e1;
		margin-bottom: 6px;
	}

	.portal-form input[type='text'],
	.portal-form input[type='password'],
	.portal-form textarea {
		width: 100%;
		padding: 10px 12px;
		background: #0f0f18;
		border: 1px solid rgba(255, 255, 255, 0.14);
		border-radius: 6px;
		color: #fff;
		font-size: 0.9rem;
		box-sizing: border-box;
	}

	.portal-form input:focus,
	.portal-form textarea:focus {
		outline: none;
		border-color: #ffd700;
	}

	.input-with-eye {
		position: relative;
		display: flex;
		align-items: center;
	}

	.input-with-eye input {
		padding-right: 40px;
	}

	.eye-btn {
		position: absolute;
		right: 8px;
		background: none;
		border: none;
		cursor: pointer;
		font-size: 1rem;
		padding: 4px;
	}

	.portal-submit-btn {
		width: 100%;
		padding: 11px;
		background: #c92a42;
		color: #fff;
		font-weight: 700;
		font-size: 0.92rem;
		border: none;
		border-radius: 6px;
		cursor: pointer;
		transition: background 0.2s;
		text-align: center;
		text-decoration: none;
		display: inline-block;
		box-sizing: border-box;
		margin-top: 10px;
	}

	.portal-submit-btn:hover:not(:disabled) {
		background: #a82035;
	}

	.portal-submit-btn:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.tab-hint {
		font-size: 0.8rem;
		color: #94a3b8;
		text-align: center;
		margin-top: 14px;
	}

	.tab-hint a {
		color: #ffd700;
		text-decoration: none;
		font-weight: 600;
	}

	.tab-hint a:hover {
		text-decoration: underline;
	}

	.error-box {
		background: rgba(239, 68, 68, 0.15);
		border: 1px solid rgba(239, 68, 68, 0.4);
		color: #fca5a5;
		padding: 8px 12px;
		border-radius: 6px;
		font-size: 0.82rem;
		margin-bottom: 12px;
	}

	.success-box {
		background: rgba(16, 185, 129, 0.15);
		border: 1px solid rgba(16, 185, 129, 0.4);
		color: #6ee7b7;
		padding: 8px 12px;
		border-radius: 6px;
		font-size: 0.82rem;
		margin-bottom: 12px;
	}

	.tab-loading {
		display: flex;
		flex-direction: column;
		align-items: center;
		padding: 30px 0;
		color: #94a3b8;
		gap: 12px;
	}

	.spinner {
		width: 28px;
		height: 28px;
		border: 3px solid rgba(255, 255, 255, 0.1);
		border-top-color: #ffd700;
		border-radius: 50%;
		animation: spin 0.8s linear infinite;
	}

	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}

	/* SUBMISSION VIEW */
	.status-banner {
		padding: 10px 14px;
		border-radius: 6px;
		font-size: 0.85rem;
		margin-bottom: 16px;
	}

	.banner-approved {
		background: rgba(16, 185, 129, 0.15);
		border: 1px solid rgba(16, 185, 129, 0.35);
		color: #6ee7b7;
	}

	.banner-pending {
		background: rgba(245, 158, 11, 0.15);
		border: 1px solid rgba(245, 158, 11, 0.35);
		color: #fcd34d;
	}

	.banner-denied {
		background: rgba(239, 68, 68, 0.15);
		border: 1px solid rgba(239, 68, 68, 0.35);
		color: #fca5a5;
	}

	.banner-withdrawn {
		background: rgba(148, 163, 184, 0.15);
		border: 1px solid rgba(148, 163, 184, 0.35);
		color: #cbd5e1;
	}

	.entry-preview-card {
		background: #0f0f18;
		border: 1px solid rgba(255, 255, 255, 0.1);
		border-radius: 8px;
		overflow: hidden;
		margin-bottom: 16px;
	}

	.entry-dish-thumb {
		width: 100%;
		height: 180px;
		object-fit: cover;
		display: block;
	}

	.entry-photo-hidden {
		display: flex;
		align-items: center;
		justify-content: center;
		background: rgba(15, 23, 42, 0.9);
		color: #94a3b8;
		font-size: 0.85rem;
		font-weight: 600;
	}

	.portal-form select {
		width: 100%;
		padding: 10px 12px;
		background: #0f0f18;
		border: 1px solid rgba(255, 255, 255, 0.15);
		border-radius: 6px;
		color: #f8fafc;
		font-size: 0.92rem;
	}

	.entry-details {
		padding: 14px;
	}

	.entry-author-row {
		display: flex;
		align-items: center;
		gap: 10px;
		margin-bottom: 10px;
	}

	.entry-avatar-thumb {
		width: 38px;
		height: 38px;
		border-radius: 50%;
		object-fit: cover;
		border: 2px solid #ffd700;
	}

	.entry-author-name {
		margin: 0;
		font-size: 0.95rem;
		color: #ffd700;
	}

	.entry-country {
		font-size: 0.78rem;
		color: #94a3b8;
	}

	.entry-message {
		font-size: 0.88rem;
		color: #e2e8f0;
		margin: 0 0 10px;
		line-height: 1.4;
		font-style: italic;
	}

	.entry-account-tag {
		font-size: 0.75rem;
		color: #64748b;
	}

	.entry-actions-row {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
	}

	.btn-edit {
		flex: 1;
		padding: 9px 12px;
		background: rgba(255, 215, 0, 0.15);
		border: 1px solid rgba(255, 215, 0, 0.35);
		color: #ffd700;
		border-radius: 6px;
		font-size: 0.82rem;
		font-weight: 700;
		cursor: pointer;
		transition: all 0.2s;
	}

	.btn-edit:hover {
		background: #ffd700;
		color: #0f0f18;
	}

	.btn-withdraw {
		padding: 9px 12px;
		background: rgba(239, 68, 68, 0.15);
		border: 1px solid rgba(239, 68, 68, 0.35);
		color: #fca5a5;
		border-radius: 6px;
		font-size: 0.82rem;
		font-weight: 700;
		cursor: pointer;
		transition: all 0.2s;
	}

	.btn-withdraw:hover {
		background: #ef4444;
		color: #fff;
	}

	.btn-signout {
		padding: 9px 12px;
		background: rgba(255, 255, 255, 0.08);
		border: 1px solid rgba(255, 255, 255, 0.15);
		color: #cbd5e1;
		border-radius: 6px;
		font-size: 0.82rem;
		cursor: pointer;
	}

	.btn-signout:hover {
		background: rgba(255, 255, 255, 0.15);
		color: #fff;
	}

	.withdraw-confirm-box {
		background: rgba(239, 68, 68, 0.15);
		border: 1px solid #ef4444;
		border-radius: 8px;
		padding: 14px;
		margin-bottom: 14px;
	}

	.withdraw-confirm-box p {
		margin: 0 0 12px;
		font-size: 0.84rem;
		color: #fca5a5;
		line-height: 1.4;
	}

	.withdraw-actions {
		display: flex;
		gap: 10px;
	}

	.btn-danger-confirm {
		padding: 8px 14px;
		background: #ef4444;
		color: #fff;
		border: none;
		border-radius: 6px;
		font-size: 0.82rem;
		font-weight: 700;
		cursor: pointer;
	}

	.btn-secondary {
		padding: 8px 14px;
		background: rgba(255, 255, 255, 0.1);
		border: 1px solid rgba(255, 255, 255, 0.2);
		color: #cbd5e1;
		border-radius: 6px;
		font-size: 0.82rem;
		cursor: pointer;
	}

	.edit-header h3 {
		margin: 0 0 4px;
		font-size: 1.05rem;
		color: #ffd700;
	}

	.edit-sub {
		margin: 0 0 14px;
		font-size: 0.78rem;
		color: #94a3b8;
	}

	.edit-preview-box {
		margin-top: 8px;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.edit-preview-box img {
		max-width: 140px;
		border-radius: 6px;
	}

	.file-size-tag {
		font-size: 0.75rem;
		color: #94a3b8;
	}

	.edit-actions-row {
		display: flex;
		gap: 10px;
		margin-top: 16px;
	}

	.optional {
		font-size: 0.75rem;
		color: #94a3b8;
		font-weight: normal;
	}

	/* STAFF LOGGED IN VIEW */
	.staff-card {
		background: #0f0f18;
		border: 1px solid rgba(255, 255, 255, 0.12);
		border-radius: 8px;
		padding: 20px;
		text-align: center;
	}

	.wolf-badge {
		display: inline-block;
		background: #c92a42;
		color: #fff;
		font-size: 0.72rem;
		font-weight: 800;
		padding: 3px 8px;
		border-radius: 4px;
		margin-bottom: 10px;
	}

	.staff-card h3 {
		margin: 0 0 8px;
		font-size: 1.2rem;
		color: #ffd700;
	}

	.staff-card p {
		margin: 0 0 18px;
		font-size: 0.85rem;
		color: #94a3b8;
		line-height: 1.4;
	}

	.staff-actions-row {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
</style>
