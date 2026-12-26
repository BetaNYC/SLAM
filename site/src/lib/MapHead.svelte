<script>
	// What a map page needs first, asked for by the page's first lines and not by its code later (#170).
	import { CITY_FIRST, LIB_URL } from './streetMap.js';

	/** @type {{files?: string[]}} this site's own data files the page always loads */
	let { files = [] } = $props();
</script>

<svelte:head>
	{#each files as href (href)}<link rel="preload" as="fetch" crossorigin="anonymous" {href} />{/each}
	{#each CITY_FIRST as href (href)}<link rel="preload" as="fetch" crossorigin="anonymous" {href} />{/each}
	<!-- Big, and the totals do not need it: after the files above. -->
	<link rel="modulepreload" href={LIB_URL} fetchpriority="low" />
</svelte:head>
