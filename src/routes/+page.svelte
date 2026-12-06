<script lang="ts">
	import { editSubmission, listSubmissions, newSubmission } from './data.remote';
</script>

<h1>Welcome to SvelteKit</h1>
<p>Visit <a href="https://svelte.dev/docs/kit">svelte.dev/docs/kit</a> to read the documentation</p>

<ul>
	{#each await listSubmissions() as { id, data } (id)}
		<li>{data.message}</li>
	{/each}
</ul>

<h2>New Submission</h2>

<form {...newSubmission}>
	<label>
		<h2>Message</h2>
		<textarea {...newSubmission.fields.message.as('text')}></textarea>
	</label>

	<button>Publish!</button>

	{#if newSubmission.result}
		<p>Submitted! Your edit token is {newSubmission.result.editToken}</p>
	{/if}
</form>

<h2>Edit Submission</h2>

<form {...editSubmission}>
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
