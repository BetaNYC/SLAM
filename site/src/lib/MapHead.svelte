<script>
	// What a map page needs first, asked for by the page's first lines and not by its code later (#170).
	import { CITY_PROBES } from './basemap.js';
	import { LIB_URL } from './streetMap.js';

	/** `files`: this site's own data files the page always loads. `later`: its numbers are in the page itself, so
	 * nothing waits for them. @type {{files: string[], later?: boolean}} */
	let { files, later = false } = $props();
</script>

<svelte:head>
	{#each files as href (href)}<link rel="preload" as="fetch" crossorigin="anonymous" {href} fetchpriority={later ? 'low' : 'high'} />{/each}
	{#each CITY_PROBES as href (href)}<link rel="preload" as="fetch" crossorigin="anonymous" {href} />{/each}
	<!-- Big, and the totals do not need it: after the files above. -->
	<link rel="modulepreload" href={LIB_URL} fetchpriority="low" />
</svelte:head>
