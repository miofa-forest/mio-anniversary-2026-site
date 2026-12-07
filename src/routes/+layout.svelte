<script lang="ts">
	import './layout.css';
	import favicon from '$lib/assets/favicon.svg';
	import AccountGearModal from '$lib/components/AccountGearModal.svelte';
	import { asset } from '$app/paths';
	import { page } from '$app/state';

	let { children } = $props();

	let currentCanonicalUrl = $derived(page.url.href);
	let ogImageUrl = $derived(`${page.url.origin}${asset('/og-banner.png')}`);
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<link rel="canonical" href={currentCanonicalUrl} />
	<title>Off the Gourd: My Mio Travel Book | Ookami Mio 8th Anniversary</title>
	<meta
		name="description"
		content="Celebrate 8 years with our oshi, Ookami Mio! Browse travel photos, local spots, regional food, and heartfelt messages from fans worldwide."
	/>

	<!-- OpenGraph / Facebook / Discord / Twitter -->
	<meta property="og:type" content="website" />
	<meta property="og:site_name" content="My Mio Travel Book Archive" />
	<meta property="og:url" content={currentCanonicalUrl} />
	<meta
		property="og:title"
		content="Off the Gourd: My Mio Travel Book | Ookami Mio 8th Anniversary"
	/>
	<meta
		property="og:description"
		content="Celebrate 8 years with our oshi, Ookami Mio! Browse travel photos, local spots, regional food, and heartfelt messages from fans worldwide."
	/>
	<meta property="og:image" content={ogImageUrl} />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta name="theme-color" content="#c92a42" />
	<meta name="twitter:card" content="summary_large_image" />
</svelte:head>
{@render children()}
<AccountGearModal />
