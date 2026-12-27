<script>
	// What a map page asks for in its first lines, and not by its code later (#170): its own data files, and the
	// street map's letters and icons (#lib/basemap.js). All of it is less urgent than the page's code, which makes the buttons work. The map
	// library is not here on purpose: it is so big that asking for it early held up the buttons or the totals.
	import { STREETS_PROBES } from './basemap.js';

	/** @type {{files: string[]}} */
	let { files } = $props();
</script>

<svelte:head>
	{#each [...files, ...STREETS_PROBES] as href (href)}<link rel="preload" as="fetch" crossorigin="anonymous" {href} fetchpriority="low" />{/each}
</svelte:head>
