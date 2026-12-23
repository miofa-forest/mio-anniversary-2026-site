<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { authClient } from '$lib/auth';
	import { resolve } from '$app/paths';

	onMount(async () => {
		await authClient.signOut({
			fetchOptions: {
				onSuccess: () => {
					goto(resolve('/'), { invalidateAll: true });
				}
			}
		});
	});
</script>

<p>Signing you out...</p>
