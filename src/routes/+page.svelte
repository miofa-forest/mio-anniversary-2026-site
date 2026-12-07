<script lang="ts">
	import { resolve } from '$app/paths';
	import { editSubmission, listSubmissions, newSubmission } from './data.remote';
	import { SignIn, SignOut } from '@auth/sveltekit/components';
	import { page } from '$app/stores';
</script>

<h1>Welcome to SvelteKit</h1>
<p>Visit <a href="https://svelte.dev/docs/kit">svelte.dev/docs/kit</a> to read the documentation</p>

{#if $page.data.session}
	<SignOut>
		<div slot="submitButton" class="buttonPrimary">Sign out</div>
	</SignOut>
{:else}
	<SignIn>
		<div slot="submitButton" class="buttonPrimary">Sign in</div>
	</SignIn>
{/if}

<ul>
	{#each await listSubmissions() as { id, data } (id)}
		<li>{data.message}</li>
		<img alt="Submitted by the user" src={resolve('/assets/[assetId]', { assetId: data.photo })} />
	{/each}
</ul>

<div class="flex flex-col">
	<h2>New Submission</h2>

	<form {...newSubmission} class="flex flex-col" enctype="multipart/form-data">
		<label>
			<h2>Message</h2>
			<textarea {...newSubmission.fields.message.as('text')}></textarea>
		</label>

		<label>
			<h2>Photo</h2>
			<input {...newSubmission.fields.photo.as('file')} accept="image/jpeg', 'image/png" />
		</label>

		<button>Publish!</button>

		{#if newSubmission.result}
			<p>Submitted! Your edit token is {newSubmission.result.editToken}</p>
		{/if}

		{#if newSubmission.fields.allIssues()}
			<ul>
				<!-- eslint-disable-next-line svelte/require-each-key -->
				{#each newSubmission.fields.allIssues() as issue}
					<li>{issue.message}</li>
				{/each}
			</ul>
		{/if}
	</form>
</div>

<div>
	<h2>Edit Submission</h2>

	<form {...editSubmission} class="flex flex-col">
		<label>
			<h2>Edit token</h2>
			<input {...editSubmission.fields.editToken.as('password')} />
		</label>

		<label>
			<h2>Message</h2>
			<textarea {...editSubmission.fields.message.as('text')}></textarea>
		</label>

		<button>Edit</button>

		{#if editSubmission.result}
			<p>{editSubmission.result}</p>
		{/if}
	</form>
</div>

<style>
	button {
		border: 2px solid #04aa6d;
		border-radius: 6px; /* Optional: rounded corners */
		padding: 10px 20px;
		width: fit-content;
	}
</style>
