<script lang="ts">
	import { resolve } from '$app/paths';
	import { newSubmission } from '../data.remote';

	let displayName = $state('');
	let avatarPreviewUrl = $state<string | null>(null);

	let country = $state('');
	let foodPreviewUrl = $state<string | null>(null);
	let foodFileSizeText = $state<string>('');

	let contactType = $state('');
	let contactInfo = $state('');
	let message = $state('');

	let isSubmitting = $state(false);
	let formEl = $state<HTMLFormElement | null>(null);
	let issuedEditToken = $state<string | null>(null);
	let tokenCopied = $state(false);
	let errorMessage = $state('');

	function formatSize(bytes: number): string {
		if (bytes < 1024) return `${bytes} B`;
		if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
		return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
	}

	function handleAvatarChange(event: Event) {
		const target = event.target as HTMLInputElement;
		if (target.files && target.files[0]) {
			avatarPreviewUrl = URL.createObjectURL(target.files[0]);
		} else {
			avatarPreviewUrl = null;
		}
	}

	function handleFoodChange(event: Event) {
		const target = event.target as HTMLInputElement;
		if (target.files && target.files[0]) {
			const file = target.files[0];
			foodPreviewUrl = URL.createObjectURL(file);
			foodFileSizeText = `${formatSize(file.size)} (max 5 MB, JPEG/PNG/WebP)`;
		} else {
			foodPreviewUrl = null;
			foodFileSizeText = '';
		}
	}

	async function copyEditToken() {
		if (!issuedEditToken) return;
		try {
			await navigator.clipboard.writeText(issuedEditToken);
			tokenCopied = true;
			setTimeout(() => (tokenCopied = false), 2500);
		} catch {
			tokenCopied = false;
		}
	}
</script>

<svelte:head>
	<title>Submit Your Entry | My Mio Travel Book</title>
	<meta
		name="description"
		content="Share your travel photos, local scenery, or regional dishes to celebrate Ookami Mio's 8th Anniversary."
	/>
	<meta property="og:title" content="Submit Your Entry | My Mio Travel Book" />
	<meta
		property="og:description"
		content="Share your travel photos, local scenery, or regional dishes to celebrate Ookami Mio's 8th Anniversary."
	/>
	<meta name="twitter:title" content="Submit Your Entry | My Mio Travel Book" />
	<meta
		name="twitter:description"
		content="Share your travel photos, local scenery, or regional dishes to celebrate Ookami Mio's 8th Anniversary."
	/>
</svelte:head>

<main class="page-container">
	<section class="info-section">
		<div class="breadcrumb-nav">
			<a href={resolve('/')} class="back-link">&larr; Back to Anniversary Album</a>
		</div>
		<span class="date">8TH ANNIVERSARY &bull; COMMEMORATIVE ALBUM</span>
		<h2>Submit to the Travel & Memory Collection</h2>
		<p>
			Share a photo of your local area, scenic spot, or regional food to be bound into Mio's 8th
			Anniversary commemorative book.
		</p>
		<p class="already-submitted-note">
			Already submitted? Click the <strong>gear icon</strong> in the bottom-left corner and paste
			your
			<strong>Edit Token</strong> to check, edit, or withdraw your entry.
		</p>

		<form
			bind:this={formEl}
			class="submission-form"
			enctype="multipart/form-data"
			{...newSubmission.enhance(async ({ submit }) => {
				isSubmitting = true;
				errorMessage = '';
				issuedEditToken = null;
				try {
					await submit();
					const res = newSubmission.result;
					if (res?.success) {
						issuedEditToken = res.editToken;
						formEl?.reset();
						displayName = '';
						country = '';
						contactType = '';
						contactInfo = '';
						message = '';
						avatarPreviewUrl = null;
						foodPreviewUrl = null;
						foodFileSizeText = '';
					} else {
						errorMessage = res?.error || 'Submission failed. Please verify your inputs.';
					}
				} catch {
					errorMessage = 'Server connection error. Please try again.';
				} finally {
					isSubmitting = false;
				}
			})}
		>
			<!-- 1. NAME (OPTIONAL) -->
			<div class="form-group">
				<label for="display-name">
					Name to Display <span class="optional"
						>(Optional &bull; Leave blank to submit as "Anonymous Miofa")</span
					>
				</label>
				<input
					type="text"
					id="display-name"
					name="displayName"
					placeholder="e.g. Miofa1"
					bind:value={displayName}
				/>
			</div>

			<!-- 2. PROFILE PIC (OPTIONAL) -->
			<div class="form-group">
				<label for="avatar-input">
					Profile Picture <span class="optional"
						>(Optional &bull; Defaults to a placeholder avatar)</span
					>
				</label>
				<input
					type="file"
					id="avatar-input"
					name="profilePic"
					accept="image/jpeg,image/png,image/webp"
					onchange={handleAvatarChange}
				/>
				{#if avatarPreviewUrl}
					<div class="preview-box avatar-preview">
						<img src={avatarPreviewUrl} alt="Avatar Preview" />
					</div>
				{/if}
			</div>

			<!-- 3. COUNTRY (OPTIONAL) -->
			<div class="form-group">
				<label for="country-input">
					Country / Region <span class="optional">(Optional)</span>
				</label>
				<input
					type="text"
					id="country-input"
					name="country"
					placeholder="e.g. Japan, Philippines, Germany, USA"
					bind:value={country}
				/>
			</div>

			<!-- 4. PICTURE OF FOOD / TRAVEL (REQUIRED) -->
			<div class="form-group">
				<label for="food-input"
					>Photo of Travel Spot, Scenery, or Local Dish <span class="required">*</span></label
				>
				<input
					type="file"
					id="food-input"
					name="photo"
					accept="image/jpeg,image/png,image/webp"
					onchange={handleFoodChange}
					required
				/>
				{#if foodPreviewUrl}
					<div class="preview-box">
						<img src={foodPreviewUrl} alt="Photo Preview" />
						{#if foodFileSizeText}
							<p class="file-size-hint">{foodFileSizeText}</p>
						{/if}
					</div>
				{/if}
			</div>

			<!-- 5. OPTIONAL CONTACT INFORMATION -->
			<div class="auth-box">
				<span class="date">OPTIONAL CONTACT (NOT SHOWN PUBLICLY)</span>
				<p class="auth-desc">
					Optional: choose a platform and handle if moderators ever need to verify your entry.
				</p>

				<div class="form-group">
					<label for="contact-type-select"
						>Contact Platform <span class="optional">(Optional)</span></label
					>
					<select id="contact-type-select" name="contactType" bind:value={contactType}>
						<option value="">None (do not include contact)</option>
						<option value="TWITTER">Twitter / X</option>
						<option value="DISCORD">Discord</option>
						<option value="EMAIL">Email</option>
					</select>
				</div>

				{#if contactType}
					<div class="form-group">
						<label for="contact-input"
							>Contact Handle / Address <span class="required">*</span></label
						>
						<input
							type="text"
							id="contact-input"
							name="contactInfo"
							placeholder={contactType === 'EMAIL'
								? 'you@example.com'
								: contactType === 'TWITTER'
									? '@handle'
									: 'username'}
							bind:value={contactInfo}
							required
						/>
					</div>
				{:else}
					<input type="hidden" name="contactInfo" value="" />
				{/if}
			</div>

			<!-- 6. MESSAGE (REQUIRED) -->
			<div class="form-group" style="margin-top: 25px;">
				<label for="message-input">
					Message to Mio <span class="required">*</span>
				</label>
				<textarea
					id="message-input"
					name="message"
					rows="4"
					placeholder="Write your anniversary message or travel memory for Ookami Mio..."
					bind:value={message}
					required></textarea>
			</div>

			<button type="submit" class="primary-btn" disabled={isSubmitting}>
				{isSubmitting ? 'Uploading...' : 'Submit to Travel Album →'}
			</button>

			{#if errorMessage}
				<p class="feedback-msg error-msg">{errorMessage}</p>
			{/if}

			{#if issuedEditToken}
				<div class="token-issued-box">
					<h3>Submission Received! Save Your Edit Token</h3>
					<p class="token-warning">
						This token is shown <strong>only once</strong> and cannot be recovered from the server if
						lost. Save it somewhere safe to edit or withdraw your submission later via the bottom-left
						gear menu.
					</p>
					<div class="token-display-row">
						<code class="token-code">{issuedEditToken}</code>
						<button type="button" class="copy-token-btn" onclick={copyEditToken}>
							{tokenCopied ? 'Copied!' : 'Copy Token'}
						</button>
					</div>
				</div>
			{/if}
		</form>
	</section>
</main>

<style>
	.breadcrumb-nav {
		margin-bottom: 20px;
	}
	.already-submitted-note {
		margin: -5px 0 25px;
		font-size: 0.85rem;
		color: #cbd5e1;
		background: rgba(255, 215, 0, 0.08);
		border-left: 3px solid #ffd700;
		padding: 8px 14px;
		border-radius: 4px;
	}
	.back-link {
		color: #e2e8f0;
		text-decoration: none;
		font-size: 0.9rem;
		font-weight: 600;
		transition: color 0.2s;
	}
	.back-link:hover {
		color: #ffd700;
	}
	.required {
		color: #c92a42;
	}
	.optional {
		font-size: 0.8rem;
		color: #94a3b8;
		font-weight: normal;
	}

	.auth-box {
		margin-top: 25px;
		padding: 22px;
		background: rgba(0, 0, 0, 0.28);
		border-radius: 8px;
		border-left: 3px solid #c92a42;
	}

	.auth-desc {
		font-size: 0.85rem;
		color: #94a3b8;
		margin-bottom: 15px;
	}

	.avatar-preview {
		width: 60px;
		height: 60px;
		border-radius: 50%;
		overflow: hidden;
		margin-top: 8px;
	}

	.avatar-preview img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.preview-box img {
		max-width: 200px;
		border-radius: 8px;
		margin-top: 8px;
	}

	.file-size-hint {
		font-size: 0.8rem;
		color: #94a3b8;
		margin-top: 6px;
	}

	.feedback-msg {
		margin-top: 18px;
		padding: 12px 16px;
		border-radius: 6px;
		font-weight: 600;
		font-size: 0.95rem;
	}
	.success-msg {
		background: rgba(34, 197, 94, 0.15);
		border: 1px solid rgba(34, 197, 94, 0.4);
		color: #86efac;
	}
	.error-msg {
		background: rgba(239, 68, 68, 0.15);
		border: 1px solid rgba(239, 68, 68, 0.4);
		color: #fca5a5;
	}
	.token-issued-box {
		margin-top: 22px;
		padding: 18px;
		border-radius: 10px;
		background: rgba(34, 197, 94, 0.12);
		border: 1px solid rgba(34, 197, 94, 0.45);
	}
	.token-issued-box h3 {
		margin: 0 0 8px;
		color: #86efac;
		font-size: 1.05rem;
	}
	.token-warning {
		margin: 0 0 12px;
		font-size: 0.88rem;
		color: #e2e8f0;
		line-height: 1.45;
	}
	.token-display-row {
		display: flex;
		gap: 10px;
		align-items: center;
		flex-wrap: wrap;
	}
	.token-code {
		flex: 1;
		min-width: 200px;
		padding: 10px 12px;
		background: rgba(15, 23, 42, 0.9);
		border: 1px solid rgba(255, 255, 255, 0.2);
		border-radius: 6px;
		color: #ffd700;
		font-family: monospace;
		font-size: 0.85rem;
		word-break: break-all;
		user-select: all;
	}
	.copy-token-btn {
		padding: 10px 16px;
		background: #ffd700;
		color: #111;
		border: none;
		border-radius: 6px;
		font-weight: 700;
		cursor: pointer;
	}
	.copy-token-btn:hover {
		background: #f5c400;
	}
	select {
		width: 100%;
		padding: 12px 14px;
		background: rgba(15, 23, 42, 0.8);
		border: 1px solid rgba(255, 255, 255, 0.15);
		border-radius: 6px;
		color: #f8fafc;
		font-size: 0.95rem;
	}
</style>
