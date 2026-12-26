<script>
	// The buttons on both maps: zoom, 3D on a district's map, and find and "Near me" while the search box is not in sight.
	import { AIM } from '#lib/nearMe.js';
	import { FIND, MINUS, PLUS } from './icons.js';
	import Icon from './Icon.svelte';

	/** `map`: the MapLibre map, once there is one. `tilt`: is the map tilted, and what 3D does; none on the city map.
	 * @type {{map: () => any, tilt?: {up: boolean, onclick: () => void}, find: boolean, onfind: () => void, onnear: () => void, findButton?: HTMLElement}} */
	let { map, tilt, find, onfind, onnear, findButton = $bindable() } = $props();
</script>

<div class="tools" class:four={find && tilt} role="group" aria-label={tilt ? 'Zoom, 3D and find' : 'Zoom and find'}>
	<button type="button" aria-label="Zoom in" onclick={() => map()?.zoomIn()}><Icon d={PLUS} /></button>
	<button type="button" aria-label="Zoom out" onclick={() => map()?.zoomOut()}><Icon d={MINUS} /></button>
	{#if tilt}<button type="button" class="tilt" aria-pressed={tilt.up} title="Stand the 311 complaints up in columns" onclick={tilt.onclick}>3D</button>{/if}
	{#if find}
		<button type="button" class="find" bind:this={findButton} aria-label="Find an address or neighborhood" title="Find an address or neighborhood" onclick={onfind}><Icon d={FIND} /></button>
		<button type="button" class="aim" aria-label="Near me" title="Near me" onclick={onnear}><Icon d={AIM} /></button>
	{/if}
</div>

<style>
	/* The rest is in #lib/fullmap.css. */
	.tilt { font-weight: 700; }
	.tools .tilt[aria-pressed='true'] { background: var(--blue); color: #fff; }
	@media (max-width: 767px) and (max-height: 699px), (min-width: 768px) and (max-height: 599px) {
		/* Three buttons beside find and Near me: two rows, so an open card has room. */
		.tools.four button:nth-child(1) { grid-area: 1 / 2; }
		.tools.four button:nth-child(2) { grid-area: 2 / 2; }
		.tools.four .tilt { grid-area: 1 / 3; }
		.tools.four .find { grid-area: 1 / 1; }
		.tools.four .aim { grid-area: 2 / 1; }
	}
</style>
