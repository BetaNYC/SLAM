<script>
	// The card of a picked district: how it was picked, its counts, and the ways into it.
	import { resolve } from '$app/paths';
	import Icon from '#lib/ui/Icon.svelte';
	import { CLOSE } from '#lib/ui/icons.js';
	import { MEASURES } from '#lib/cityMap.js';
	import { foundLink } from '#lib/districtLink.js';
	import { NOT_KEPT, roughWords } from '#lib/nearMe.js';

	/** `at`: the address or the place that led here, if one did.
	 * @type {{area: import('#lib/cityMap.js').Area, at?: {lon: number, lat: number, label?: string, href?: string, m?: number, maybe?: boolean}, onclose: () => void, card?: HTMLElement}} */
	let { area, at, onclose, card = $bindable() } = $props();
	/** An address someone looked up opens on the map too. */
	const spot = $derived(at?.label ? foundLink({ ...at, label: at.label }) : '');
	const fmt = (/** @type {number} */ n) => n.toLocaleString('en-US');
</script>

<section class="card" aria-labelledby="card-h" tabindex="-1" bind:this={card}>
	<button type="button" class="x" aria-label="Close" onclick={onclose}><Icon d={CLOSE} /></button>
	{#if at?.label}<p><b>{at.label}</b> is in:</p>{/if}
	<h2 id="card-h">{at?.m === undefined ? '' : `You are ${at.maybe ? 'probably ' : ''}in `}{area.name}</h2>
	<p>{area.hood}{#if !area.cb}. Not in any community district.{/if}</p>
	{#if at?.m !== undefined}<p>{roughWords({ m: at.m })} In the whole {area.cb ? 'district' : 'area'}:</p>{/if}
	<dl>
		{#each MEASURES as x, i (x.key)}<div><dt>{x.words}</dt><dd>{fmt(area.n[i])}</dd></div>{/each}
	</dl>
	<a class="go" href={resolve('/[district]/map', { district: area.slug }) + spot}>Open this district's map</a>
	<p class="more">
		<a href={resolve('/[district]', { district: area.slug })}>See it as a list</a>
		{#if at?.href}<a href={at.href}>What is at this address</a>{/if}
	</p>
	{#if at?.m !== undefined}<p class="kept">{NOT_KEPT}</p>{/if}
</section>

<style>
	.card > h2, .card > p { margin: 0 36px 4px 0; }
	.card h2 { font-size: 16px; }
	dl { margin: 8px 0 10px; }
	dl div { display: grid; grid-template-columns: 46px 1fr; gap: 10px; padding: 1px 0; }
	dt { grid-area: 1 / 2; }
	dd { grid-area: 1 / 1; margin: 0; text-align: right; font-weight: 700; color: var(--blue); font-variant-numeric: tabular-nums; }
	.card > .more { display: flex; flex-wrap: wrap; gap: 0 20px; margin: 4px 0 -8px; }
	.more a { display: flex; align-items: center; min-height: 44px; }
	.card > .kept { margin: 10px 0 0; font-size: 13px; }
</style>
