<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { deleteSubmission, listSubmissions, setSubmissionStatus } from './data.remote';

	interface SubmissionItem {
		id: string;
		submittedAt: string;
		updatedAt: string;
		status: 'PENDING' | 'APPROVED' | 'DENIED' | 'WITHDRAWN';
		user: {
			name?: string;
			profilePic?: string;
			country?: string;
			contact?: {
				type: string;
				info: string;
			};
		};
		message: string;
		photo: string;
	}

	// Dashboard state
	let submissions = $state<SubmissionItem[]>([]);
	let counts = $derived({
		total: submissions.length,
		pending: submissions.filter((s) => s.status === 'PENDING').length,
		approved: submissions.filter((s) => s.status === 'APPROVED').length,
		denied: submissions.filter((s) => s.status === 'DENIED').length,
		withdrawn: submissions.filter((s) => s.status === 'WITHDRAWN').length
	});
	let currentFilter = $state<'ALL' | 'PENDING' | 'APPROVED' | 'DENIED' | 'WITHDRAWN'>('ALL');
	let searchQuery = $state('');
	let filteredSubmissions = $derived.by(() => {
		const q = searchQuery.toLowerCase().trim();
		return submissions.filter((s) => {
			if (currentFilter !== 'ALL' && s.status !== currentFilter) return false;
			if (!q) return true;
			const name = (s.user.name || '').toLowerCase();
			const country = (s.user.country || '').toLowerCase();
			const contact = (s.user.contact?.info || '').toLowerCase();
			const message = (s.message || '').toLowerCase();
			return name.includes(q) || country.includes(q) || contact.includes(q) || message.includes(q);
		});
	});
	let isLoading = $state(false);
	let errorMessage = $state('');
	let actionMessage = $state('');

	// Modals
	let deleteModalItem = $state<SubmissionItem | null>(null);
	let previewPhotoItem = $state<SubmissionItem | null>(null);
	let isActionPending = $state(false);

	async function loadSubmissions() {
		isLoading = true;
		errorMessage = '';
		try {
			const query = listSubmissions();
			await query.refresh();
			const raw = await query;
			submissions = raw.map((s) => ({
				id: s.id,
				submittedAt:
					s.submittedAt instanceof Date ? s.submittedAt.toISOString() : String(s.submittedAt),
				updatedAt: s.updatedAt instanceof Date ? s.updatedAt.toISOString() : String(s.updatedAt),
				status: s.status,
				user: {
					name: s.data.user.name,
					profilePic: s.data.user.profilePic ? `/assets/${s.data.user.profilePic}` : undefined,
					country: s.data.user.country,
					contact: s.data.user.contact
						? { type: s.data.user.contact.type, info: s.data.user.contact.info }
						: undefined
				},
				message: s.data.message,
				photo: `/assets/${s.data.photo}`
			}));
		} catch {
			errorMessage = 'Could not load submissions. Please ensure you are signed in as staff.';
		} finally {
			isLoading = false;
		}
	}

	function setFilter(filter: 'ALL' | 'PENDING' | 'APPROVED' | 'DENIED' | 'WITHDRAWN') {
		currentFilter = filter;
	}

	function formatDate(isoString: string): string {
		try {
			const d = new Date(isoString);
			return d.toLocaleDateString(undefined, {
				month: 'short',
				day: 'numeric',
				year: 'numeric',
				hour: '2-digit',
				minute: '2-digit'
			});
		} catch {
			return isoString;
		}
	}
</script>

<svelte:head>
	<title>Staff Portal | My Mio Travel Book</title>
	<meta name="robots" content="noindex, nofollow" />
</svelte:head>

<!-- AUTHENTICATED MODERATOR DASHBOARD -->
<div class="moderator-dashboard">
    <!-- TOP BAR -->
    <header class="dashboard-header">
        <div class="header-left">
            <span class="badge">STAFF DASHBOARD</span>
            <h1>Photo Album Moderation Panel</h1>
            <p>
                Review, verify, approve, and manage submissions for Mio's 8th Anniversary Travel Book.
            </p>
        </div>
        <div class="header-actions">
            <span class="staff-badge">
                @{"TODO"}
            </span>
            <a href={resolve('/')} class="view-site-btn">&larr; Live Book Site</a>
            <a href={resolve('/submit')} class="view-site-btn">+ New Submission</a>
            <button class="refresh-btn" onclick={loadSubmissions} disabled={isLoading}>
                {isLoading ? 'Refreshing...' : 'Refresh'}
            </button>
            <!-- TODO:
            <SignOut>
                <div slot="submitButton" class="logout-btn">Sign Out</div>
            </SignOut> 
            -->
        </div>
    </header>

    <!-- STATS CARDS -->
    <section class="metrics-grid">
        <button
            type="button"
            class="metric-card"
            class:selected={currentFilter === 'ALL'}
            onclick={() => setFilter('ALL')}
        >
            <span class="metric-label">Total Submissions</span>
            <span class="metric-value">{counts.total}</span>
        </button>
        <button
            type="button"
            class="metric-card card-pending"
            class:selected={currentFilter === 'PENDING'}
            onclick={() => setFilter('PENDING')}
        >
            <span class="metric-label">Needs Review (Pending)</span>
            <span class="metric-value">{counts.pending}</span>
            {#if counts.pending > 0}
                <span class="metric-alert">Action required</span>
            {/if}
        </button>
        <button
            type="button"
            class="metric-card card-approved"
            class:selected={currentFilter === 'APPROVED'}
            onclick={() => setFilter('APPROVED')}
        >
            <span class="metric-label">Approved for Album</span>
            <span class="metric-value">{counts.approved}</span>
        </button>
        <button
            type="button"
            class="metric-card card-denied"
            class:selected={currentFilter === 'DENIED'}
            onclick={() => setFilter('DENIED')}
        >
            <span class="metric-label">Declined / Denied</span>
            <span class="metric-value">{counts.denied}</span>
        </button>
    </section>

    <!-- FEEDBACK NOTIFICATIONS -->
    {#if actionMessage}
        <div class="banner banner-success">{actionMessage}</div>
    {/if}
    {#if errorMessage}
        <div class="banner banner-error">{errorMessage}</div>
    {/if}

    <!-- CONTROLS & SEARCH BAR -->
    <div class="filter-controls-row">
        <!-- FILTER TABS -->
        <div class="filter-tabs">
            <button
                type="button"
                class="tab-btn"
                class:active={currentFilter === 'ALL'}
                onclick={() => setFilter('ALL')}
            >
                All ({counts.total})
            </button>
            <button
                type="button"
                class="tab-btn tab-pending"
                class:active={currentFilter === 'PENDING'}
                onclick={() => setFilter('PENDING')}
            >
                Pending ({counts.pending})
            </button>
            <button
                type="button"
                class="tab-btn tab-approved"
                class:active={currentFilter === 'APPROVED'}
                onclick={() => setFilter('APPROVED')}
            >
                Approved ({counts.approved})
            </button>
            <button
                type="button"
                class="tab-btn tab-denied"
                class:active={currentFilter === 'DENIED'}
                onclick={() => setFilter('DENIED')}
            >
                Denied ({counts.denied})
            </button>
            <button
                type="button"
                class="tab-btn"
                class:active={currentFilter === 'WITHDRAWN'}
                onclick={() => setFilter('WITHDRAWN')}
            >
                Withdrawn ({counts.withdrawn})
            </button>
        </div>

        <!-- SEARCH INPUT -->
        <div class="search-box">
            <input
                type="text"
                placeholder="Search by name, country, contact, message..."
                bind:value={searchQuery}
            />
            {#if searchQuery}
                <button
                    type="button"
                    class="clear-search-btn"
                    onclick={() => {
                        searchQuery = '';
                    }}>&times;</button
                >
            {/if}
        </div>
    </div>

    <!-- TABLE CONTAINER -->
    <div class="table-container">
        {#if isLoading}
            <div class="empty-state">
                <p>Loading entries...</p>
            </div>
        {:else if filteredSubmissions.length === 0}
            <div class="empty-state">
                <p>No submissions found matching the current filter or search criteria.</p>
            </div>
        {:else}
            <table class="submissions-table">
                <thead>
                    <tr>
                        <th>Photo / Image</th>
                        <th>Submitter & Region</th>
                        <th>Contact</th>
                        <th>Anniversary Message</th>
                        <th>Date</th>
                        <th>Status</th>
                        <th>Actions</th>
                    </tr>
                </thead>
                <tbody>
                    {#each filteredSubmissions as sub (sub.id)}
                        <tr class="status-row-{sub.status.toLowerCase()}">
                            <!-- 1. PHOTO THUMBNAIL -->
                            <td class="photo-cell">
                                <button
                                    type="button"
                                    class="photo-thumb-btn"
                                    onclick={() => (previewPhotoItem = sub)}
                                    title="Click to view full photo"
                                >
                                    <img src={sub.photo} alt="Submission photo" />
                                    <span class="zoom-pill">Zoom</span>
                                </button>
                            </td>

                            <!-- 2. SUBMITTER & REGION -->
                            <td class="user-cell">
                                <div class="user-row">
                                    {#if sub.user.profilePic}
                                        <img src={sub.user.profilePic} alt="Avatar" class="table-avatar" />
                                    {:else}
                                        <span class="table-avatar avatar-fallback" aria-hidden="true">
                                            {(sub.user.name || 'M').slice(0, 1).toUpperCase()}
                                        </span>
                                    {/if}
                                    <div>
                                        <div class="user-name">{sub.user.name || 'Anonymous Miofa'}</div>
                                        <div class="user-country">{sub.user.country || 'Unknown'}</div>
                                    </div>
                                </div>
                            </td>

                            <!-- 3. OPTIONAL CONTACT FOR VERIFICATION -->
                            <td class="contact-cell">
                                {#if sub.user.contact}
                                    <div class="contact-tag">
                                        <span class="contact-type">[{sub.user.contact.type}]</span>
                                        <span class="contact-info">{sub.user.contact.info}</span>
                                    </div>
                                {:else}
                                    <span class="contact-info">None</span>
                                {/if}
                            </td>

                            <!-- 4. MESSAGE -->
                            <td class="message-cell">
                                <div class="message-text">"{sub.message}"</div>
                            </td>

                            <!-- 5. DATE -->
                            <td class="date-cell">
                                <span class="date-time">{formatDate(sub.submittedAt)}</span>
                            </td>

                            <!-- 6. STATUS BADGE -->
                            <td class="status-cell">
                                <span class="status-badge badge-{sub.status.toLowerCase()}">
                                    {sub.status}
                                </span>
                            </td>

                            <!-- 7. ACTIONS -->
                            <td class="actions-cell">
                                <div class="action-buttons">
                                    {#if sub.status !== 'APPROVED' && sub.status !== 'WITHDRAWN'}
                                        <form
                                            {...setSubmissionStatus
                                                .for(`approve-${sub.id}`)
                                                .enhance(async ({ submit }) => {
                                                    isActionPending = true;
                                                    actionMessage = '';
                                                    errorMessage = '';
                                                    try {
                                                        await submit();
                                                        const res = setSubmissionStatus.for(`approve-${sub.id}`).result;
                                                        if (res?.success) {
                                                            actionMessage = 'Submission marked as APPROVED';
                                                            await loadSubmissions();
                                                        } else {
                                                            errorMessage = res?.error || 'Failed to approve submission';
                                                        }
                                                    } catch {
                                                        errorMessage = 'Failed to execute status change';
                                                    } finally {
                                                        isActionPending = false;
                                                    }
                                                })}
                                        >
                                            <input type="hidden" name="id" value={sub.id} />
                                            <input type="hidden" name="status" value="APPROVED" />
                                            <button
                                                type="submit"
                                                class="btn-action btn-approve"
                                                disabled={isActionPending}
                                            >
                                                Approve
                                            </button>
                                        </form>
                                    {/if}

                                    {#if sub.status !== 'DENIED' && sub.status !== 'WITHDRAWN'}
                                        <form
                                            {...setSubmissionStatus
                                                .for(`deny-${sub.id}`)
                                                .enhance(async ({ submit }) => {
                                                    isActionPending = true;
                                                    actionMessage = '';
                                                    errorMessage = '';
                                                    try {
                                                        await submit();
                                                        const res = setSubmissionStatus.for(`deny-${sub.id}`).result;
                                                        if (res?.success) {
                                                            actionMessage = 'Submission marked as DENIED';
                                                            await loadSubmissions();
                                                        } else {
                                                            errorMessage = res?.error || 'Failed to deny submission';
                                                        }
                                                    } catch {
                                                        errorMessage = 'Failed to execute status change';
                                                    } finally {
                                                        isActionPending = false;
                                                    }
                                                })}
                                        >
                                            <input type="hidden" name="id" value={sub.id} />
                                            <input type="hidden" name="status" value="DENIED" />
                                            <button
                                                type="submit"
                                                class="btn-action btn-deny"
                                                disabled={isActionPending}
                                            >
                                                Deny
                                            </button>
                                        </form>
                                    {/if}

                                    <button
                                        type="button"
                                        class="btn-action btn-delete"
                                        onclick={() => (deleteModalItem = sub)}
                                        disabled={isActionPending}
                                    >
                                        Delete
                                    </button>
                                </div>
                            </td>
                        </tr>
                    {/each}
                </tbody>
            </table>
        {/if}
    </div>

    <!-- DELETE CONFIRMATION MODAL -->
    {#if deleteModalItem}
        <div
            class="modal-backdrop"
            onclick={() => (deleteModalItem = null)}
            onkeydown={(e) => e.key === 'Escape' && (deleteModalItem = null)}
            role="dialog"
            aria-modal="true"
            tabindex="-1"
        >
            <div
                class="confirm-modal"
                onclick={(e) => e.stopPropagation()}
                onkeydown={(e) => e.stopPropagation()}
                role="document"
                tabindex="0"
            >
                <h3 style="color: #ef4444; margin-top: 0;">Confirm Permanent Deletion</h3>
                <p>
                    Are you sure you want to delete the submission from
                    <strong>{deleteModalItem.user.name || 'Anonymous Miofa'}</strong>
                    ({deleteModalItem.user.country})?
                </p>
                <p class="modal-warning">
                    This will permanently remove the entry and delete its uploaded image. This action cannot
                    be undone.
                </p>
                <form
                    class="modal-buttons"
                    {...deleteSubmission.enhance(async ({ submit }) => {
                        isActionPending = true;
                        actionMessage = '';
                        errorMessage = '';
                        try {
                            await submit();
                            const res = deleteSubmission.result;
                            if (res?.success) {
                                actionMessage = 'Submission deleted';
                                deleteModalItem = null;
                                await loadSubmissions();
                            } else {
                                errorMessage = res?.error || 'Failed to delete submission';
                            }
                        } catch {
                            errorMessage = 'Server error deleting submission';
                        } finally {
                            isActionPending = false;
                        }
                    })}
                >
                    <input type="hidden" name="id" value={deleteModalItem.id} />
                    <button
                        type="button"
                        class="modal-btn btn-cancel"
                        onclick={() => (deleteModalItem = null)}
                        disabled={isActionPending}
                    >
                        Cancel
                    </button>
                    <button type="submit" class="modal-btn btn-confirm-delete" disabled={isActionPending}>
                        {isActionPending ? 'Deleting...' : 'Yes, Delete Entry'}
                    </button>
                </form>
            </div>
        </div>
    {/if}

    <!-- IMAGE ZOOM PREVIEW MODAL -->
    {#if previewPhotoItem}
        <div
            class="modal-backdrop"
            onclick={() => (previewPhotoItem = null)}
            onkeydown={(e) => e.key === 'Escape' && (previewPhotoItem = null)}
            role="dialog"
            aria-modal="true"
            tabindex="-1"
        >
            <div
                class="photo-inspect-modal"
                onclick={(e) => e.stopPropagation()}
                onkeydown={(e) => e.stopPropagation()}
                role="document"
                tabindex="0"
            >
                <button class="modal-close-x" onclick={() => (previewPhotoItem = null)} aria-label="Close"
                    >&times;</button
                >
                <img src={previewPhotoItem.photo} alt="Photo zoom" class="inspect-img" />
                <div class="inspect-info">
                    <h3>
                        {previewPhotoItem.user.name || 'Anonymous Miofa'} &bull; {previewPhotoItem.user
                            .country}
                    </h3>
                    <p>"{previewPhotoItem.message}"</p>
                    <span class="status-badge badge-{previewPhotoItem.status.toLowerCase()}"
                        >{previewPhotoItem.status}</span
                    >
                </div>
            </div>
        </div>
    {/if}
</div>

<style>
	/* AUTH GATE */
	.auth-loading-state {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		min-height: 60vh;
		color: #94a3b8;
		gap: 15px;
	}
	.spinner {
		width: 36px;
		height: 36px;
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

	.auth-gate-page {
		display: flex;
		justify-content: center;
		align-items: center;
		min-height: 75vh;
		padding: 20px;
	}
	.auth-gate-card {
		background: #171724;
		border: 1px solid rgba(255, 255, 255, 0.12);
		border-radius: 12px;
		padding: 40px 32px;
		max-width: 440px;
		width: 100%;
		text-align: center;
		box-shadow: 0 16px 40px rgba(0, 0, 0, 0.5);
	}
	.auth-wolf-icon {
		font-size: 2.5rem;
		margin-bottom: 10px;
	}
	.auth-badge {
		display: inline-block;
		background: #c92a42;
		color: #fff;
		font-size: 0.72rem;
		font-weight: 800;
		letter-spacing: 0.1em;
		padding: 3px 10px;
		border-radius: 4px;
		margin-bottom: 12px;
	}
	.auth-gate-card h2 {
		font-size: 1.6rem;
		color: #ffd700;
		margin: 0 0 8px;
	}
	.auth-desc {
		font-size: 0.88rem;
		color: #94a3b8;
		margin: 0 0 25px;
		line-height: 1.5;
	}
	.auth-form {
		text-align: left;
	}
	.auth-form label {
		display: block;
		font-size: 0.85rem;
		font-weight: 600;
		color: #cbd5e1;
		margin-bottom: 6px;
	}
	.auth-form .text-input {
		width: 100%;
		padding: 11px 14px;
		background: #0f0f18;
		border: 1px solid rgba(255, 255, 255, 0.15);
		border-radius: 6px;
		color: #fff;
		font-size: 0.95rem;
		box-sizing: border-box;
	}
	.auth-form .text-input:focus {
		outline: none;
		border-color: #ffd700;
	}
	.passkey-wrapper {
		position: relative;
		display: flex;
		align-items: center;
	}
	.passkey-wrapper input {
		width: 100%;
		padding: 11px 40px 11px 14px;
		background: #0f0f18;
		border: 1px solid rgba(255, 255, 255, 0.15);
		border-radius: 6px;
		color: #fff;
		font-size: 0.95rem;
		box-sizing: border-box;
	}
	.passkey-wrapper input:focus {
		outline: none;
		border-color: #ffd700;
	}
	.toggle-eye-btn {
		position: absolute;
		right: 10px;
		background: none;
		border: none;
		cursor: pointer;
		font-size: 1rem;
		padding: 4px;
	}
	.auth-error-msg {
		margin-top: 12px;
		background: rgba(239, 68, 68, 0.15);
		border: 1px solid #ef4444;
		color: #fca5a5;
		padding: 8px 12px;
		border-radius: 6px;
		font-size: 0.85rem;
	}
	.unlock-btn {
		width: 100%;
		margin-top: 20px;
		padding: 12px;
		background: #c92a42;
		color: #fff;
		font-weight: 700;
		border: none;
		border-radius: 6px;
		cursor: pointer;
		font-size: 0.95rem;
		transition: background 0.2s;
	}
	.unlock-btn:hover:not(:disabled) {
		background: #a82035;
	}
	.unlock-btn:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}
	.auth-footer-nav {
		margin-top: 25px;
	}
	.back-link {
		color: #94a3b8;
		text-decoration: none;
		font-size: 0.85rem;
	}
	.back-link:hover {
		color: #ffd700;
	}

	.staff-badge {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		background: rgba(16, 185, 129, 0.15);
		border: 1px solid rgba(16, 185, 129, 0.4);
		color: #6ee7b7;
		padding: 6px 12px;
		border-radius: 6px;
		font-size: 0.8rem;
		font-weight: 700;
	}
	.logout-btn {
		padding: 8px 14px;
		background: rgba(239, 68, 68, 0.15);
		border: 1px solid rgba(239, 68, 68, 0.35);
		border-radius: 6px;
		color: #fca5a5;
		font-size: 0.85rem;
		font-weight: 700;
		cursor: pointer;
		transition: all 0.2s;
	}
	.logout-btn:hover {
		background: #ef4444;
		color: #fff;
	}

	/* DASHBOARD */
	.moderator-dashboard {
		max-width: 1300px;
		margin: 0 auto;
		padding: 30px 20px 80px;
		color: #e2e8f0;
		font-family: inherit;
	}

	/* HEADER */
	.dashboard-header {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		gap: 20px;
		margin-bottom: 25px;
		padding-bottom: 20px;
		border-bottom: 1px solid rgba(255, 255, 255, 0.1);
	}
	.dashboard-header h1 {
		font-size: 1.85rem;
		font-weight: 800;
		margin: 8px 0 4px;
		color: #ffd700;
	}
	.dashboard-header p {
		color: #94a3b8;
		margin: 0;
		font-size: 0.92rem;
	}
	.header-actions {
		display: flex;
		gap: 10px;
		flex-wrap: wrap;
		align-items: center;
	}
	.view-site-btn,
	.refresh-btn {
		padding: 8px 16px;
		background: #232334;
		border: 1px solid rgba(255, 255, 255, 0.12);
		border-radius: 6px;
		color: #fff;
		font-size: 0.85rem;
		font-weight: 600;
		text-decoration: none;
		cursor: pointer;
		transition: background 0.2s;
	}
	.view-site-btn:hover,
	.refresh-btn:hover {
		background: #34344c;
	}

	/* METRICS */
	.metrics-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
		gap: 15px;
		margin-bottom: 25px;
	}
	.metric-card {
		background: #191926;
		border: 1px solid rgba(255, 255, 255, 0.08);
		border-radius: 8px;
		padding: 16px 20px;
		text-align: left;
		cursor: pointer;
		transition: all 0.2s ease;
		color: inherit;
	}
	.metric-card:hover {
		background: #202033;
		border-color: rgba(255, 255, 255, 0.2);
	}
	.metric-card.selected {
		border-color: #ffd700;
		background: #232338;
	}
	.metric-label {
		display: block;
		font-size: 0.8rem;
		color: #94a3b8;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		font-weight: 600;
	}
	.metric-value {
		display: block;
		font-size: 1.85rem;
		font-weight: 800;
		color: #fff;
		margin-top: 4px;
	}
	.card-pending .metric-value {
		color: #f59e0b;
	}
	.card-approved .metric-value {
		color: #10b981;
	}
	.card-denied .metric-value {
		color: #ef4444;
	}
	.metric-alert {
		display: inline-block;
		font-size: 0.7rem;
		background: rgba(245, 158, 11, 0.2);
		color: #fbbf24;
		padding: 2px 8px;
		border-radius: 10px;
		margin-top: 6px;
		font-weight: 700;
	}

	/* BANNERS */
	.banner {
		padding: 12px 18px;
		border-radius: 6px;
		margin-bottom: 20px;
		font-size: 0.92rem;
		font-weight: 600;
	}
	.banner-success {
		background: rgba(16, 185, 129, 0.15);
		border: 1px solid #10b981;
		color: #6ee7b7;
	}
	.banner-error {
		background: rgba(239, 68, 68, 0.15);
		border: 1px solid #ef4444;
		color: #fca5a5;
	}

	/* FILTERS & SEARCH */
	.filter-controls-row {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 15px;
		flex-wrap: wrap;
		margin-bottom: 18px;
	}
	.filter-tabs {
		display: flex;
		background: #171724;
		border-radius: 8px;
		padding: 4px;
		gap: 4px;
	}
	.tab-btn {
		padding: 8px 16px;
		background: transparent;
		border: none;
		border-radius: 6px;
		color: #94a3b8;
		font-size: 0.85rem;
		font-weight: 600;
		cursor: pointer;
		transition: all 0.15s;
	}
	.tab-btn:hover {
		color: #fff;
	}
	.tab-btn.active {
		background: #2b2b40;
		color: #fff;
	}
	.tab-btn.tab-pending.active {
		color: #fbbf24;
	}
	.tab-btn.tab-approved.active {
		color: #34d399;
	}
	.tab-btn.tab-denied.active {
		color: #f87171;
	}

	.search-box {
		position: relative;
		display: flex;
		align-items: center;
		min-width: 300px;
		flex-grow: 1;
		max-width: 500px;
	}
	.search-icon {
		position: absolute;
		left: 12px;
		font-size: 0.85rem;
		pointer-events: none;
	}
	.search-box input {
		width: 100%;
		padding: 9px 36px 9px 36px;
		background: #171724;
		border: 1px solid rgba(255, 255, 255, 0.1);
		border-radius: 6px;
		color: #fff;
		font-size: 0.88rem;
	}
	.search-box input:focus {
		outline: none;
		border-color: #ffd700;
	}
	.clear-search-btn {
		position: absolute;
		right: 10px;
		background: none;
		border: none;
		color: #94a3b8;
		font-size: 1.1rem;
		cursor: pointer;
	}

	/* TABLE */
	.table-container {
		background: #141420;
		border: 1px solid rgba(255, 255, 255, 0.08);
		border-radius: 8px;
		overflow-x: auto;
	}
	.submissions-table {
		width: 100%;
		border-collapse: collapse;
		font-size: 0.88rem;
		text-align: left;
	}
	.submissions-table th {
		background: #1c1c2b;
		padding: 12px 16px;
		color: #cbd5e1;
		font-weight: 700;
		font-size: 0.8rem;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		border-bottom: 1px solid rgba(255, 255, 255, 0.1);
	}
	.submissions-table td {
		padding: 14px 16px;
		border-bottom: 1px solid rgba(255, 255, 255, 0.05);
		vertical-align: middle;
	}
	.submissions-table tr:hover td {
		background: rgba(255, 255, 255, 0.02);
	}

	/* CELLS */
	.photo-thumb-btn {
		position: relative;
		background: none;
		border: 1px solid rgba(255, 255, 255, 0.15);
		border-radius: 6px;
		padding: 0;
		cursor: zoom-in;
		overflow: hidden;
		width: 70px;
		height: 70px;
		display: block;
	}
	.photo-thumb-btn img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}
	.zoom-pill {
		position: absolute;
		bottom: 2px;
		left: 50%;
		transform: translateX(-50%);
		background: rgba(0, 0, 0, 0.75);
		color: #fff;
		font-size: 0.65rem;
		padding: 1px 6px;
		border-radius: 4px;
		opacity: 0;
		transition: opacity 0.2s;
	}
	.photo-thumb-btn:hover .zoom-pill {
		opacity: 1;
	}

	.user-row {
		display: flex;
		align-items: center;
		gap: 12px;
		min-width: 180px;
	}
	.table-avatar {
		width: 44px;
		height: 44px;
		border-radius: 50%;
		object-fit: cover;
		background: #2a2a3c;
		flex-shrink: 0;
	}
	.user-name {
		font-weight: 700;
		color: #fff;
	}
	.user-country {
		font-size: 0.8rem;
		color: #94a3b8;
		margin-top: 2px;
	}

	.username-tag {
		font-size: 0.82rem;
		color: #cbd5e1;
	}
	.contact-tag {
		font-size: 0.78rem;
		color: #94a3b8;
		margin-top: 4px;
		word-break: break-all;
	}
	.contact-type {
		color: #38bdf8;
		font-weight: 700;
	}

	.message-cell {
		max-width: 280px;
	}
	.message-text {
		font-size: 0.85rem;
		color: #cbd5e1;
		font-style: italic;
		display: -webkit-box;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}

	.date-time {
		font-size: 0.8rem;
		color: #94a3b8;
		white-space: nowrap;
	}

	.status-badge {
		display: inline-block;
		padding: 4px 10px;
		border-radius: 12px;
		font-size: 0.75rem;
		font-weight: 700;
		letter-spacing: 0.04em;
		text-transform: uppercase;
	}
	.badge-pending {
		background: rgba(245, 158, 11, 0.2);
		border: 1px solid #f59e0b;
		color: #fbbf24;
	}
	.badge-approved {
		background: rgba(16, 185, 129, 0.2);
		border: 1px solid #10b981;
		color: #34d399;
	}
	.badge-denied {
		background: rgba(239, 68, 68, 0.2);
		border: 1px solid #ef4444;
		color: #f87171;
	}
	.moderated-by-label {
		font-size: 0.7rem;
		color: #94a3b8;
		margin-top: 4px;
	}

	/* ACTION BUTTONS */
	.action-buttons {
		display: flex;
		gap: 6px;
		flex-wrap: wrap;
		min-width: 170px;
	}
	.btn-action {
		padding: 5px 10px;
		border-radius: 4px;
		font-size: 0.78rem;
		font-weight: 700;
		cursor: pointer;
		border: 1px solid transparent;
		transition: all 0.15s;
	}
	.btn-action:disabled {
		opacity: 0.4;
		cursor: not-allowed;
	}
	.btn-approve {
		background: rgba(16, 185, 129, 0.18);
		border-color: #10b981;
		color: #34d399;
	}
	.btn-approve:hover:not(:disabled) {
		background: #10b981;
		color: #000;
	}
	.btn-deny {
		background: rgba(245, 158, 11, 0.18);
		border-color: #f59e0b;
		color: #fbbf24;
	}
	.btn-deny:hover:not(:disabled) {
		background: #f59e0b;
		color: #000;
	}
	.btn-delete {
		background: rgba(239, 68, 68, 0.18);
		border-color: #ef4444;
		color: #f87171;
	}
	.btn-delete:hover:not(:disabled) {
		background: #ef4444;
		color: #fff;
	}

	.empty-state {
		padding: 60px 20px;
		text-align: center;
		color: #94a3b8;
	}

	/* MODALS */
	.modal-backdrop {
		position: fixed;
		top: 0;
		left: 0;
		width: 100vw;
		height: 100vh;
		background: rgba(0, 0, 0, 0.85);
		backdrop-filter: blur(4px);
		display: flex;
		justify-content: center;
		align-items: center;
		z-index: 1000;
		padding: 20px;
	}
	.confirm-modal {
		background: #1c1c2c;
		border: 1px solid rgba(255, 255, 255, 0.12);
		border-radius: 10px;
		padding: 26px;
		max-width: 480px;
		width: 100%;
		box-shadow: 0 10px 40px rgba(0, 0, 0, 0.7);
	}
	.modal-warning {
		background: rgba(239, 68, 68, 0.12);
		border: 1px solid rgba(239, 68, 68, 0.3);
		padding: 10px 14px;
		border-radius: 6px;
		color: #fca5a5;
		font-size: 0.85rem;
		margin: 15px 0 20px;
	}
	.modal-buttons {
		display: flex;
		justify-content: flex-end;
		gap: 12px;
	}
	.modal-btn {
		padding: 8px 18px;
		border-radius: 6px;
		font-weight: 700;
		font-size: 0.88rem;
		cursor: pointer;
	}
	.btn-cancel {
		background: #2a2a3e;
		color: #cbd5e1;
		border: 1px solid rgba(255, 255, 255, 0.1);
	}
	.btn-confirm-delete {
		background: #ef4444;
		color: #fff;
		border: none;
	}
	.btn-confirm-delete:hover:not(:disabled) {
		background: #dc2626;
	}

	.photo-inspect-modal {
		background: #181826;
		border: 1px solid rgba(255, 255, 255, 0.12);
		border-radius: 10px;
		max-width: 600px;
		width: 100%;
		overflow: hidden;
		position: relative;
	}
	.modal-close-x {
		position: absolute;
		top: 10px;
		right: 12px;
		background: rgba(0, 0, 0, 0.6);
		color: #fff;
		border: none;
		border-radius: 50%;
		width: 32px;
		height: 32px;
		font-size: 1.3rem;
		cursor: pointer;
		z-index: 2;
	}
	.inspect-img {
		width: 100%;
		max-height: 480px;
		object-fit: contain;
		background: #000;
		display: block;
	}
	.inspect-info {
		padding: 20px;
	}
	.inspect-info h3 {
		margin: 0 0 8px;
		color: #ffd700;
	}
	.inspect-info p {
		font-style: italic;
		color: #cbd5e1;
		margin: 0 0 12px;
	}
</style>
