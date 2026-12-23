<script lang="ts">
	import { onMount } from 'svelte';
	import { authClient } from '$lib/auth';
	import { page } from '$app/state';

	const callback = $derived(page.url.searchParams.get('callbackUrl') ?? '/');

	onMount(async () => {
		await authClient.signIn.social({
			provider: 'discord',
			callbackURL: callback
		});
	});
</script>

<p>Signing you in...</p>
