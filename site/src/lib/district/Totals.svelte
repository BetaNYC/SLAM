<script>
	// The strip under a district's map: the totals, complaints by month, and the key to what is on.
	import { tick } from 'svelte';
	import { PLACES, RECORD_ROWS } from './layerList.js';
	import MonthBars from '#lib/MonthBars.svelte';
	import { C311_GROUPS, SOURCE_COLOR, SOURCE_HOLLOW, SW_COLOR } from '#lib/format.js';
	import { monthName } from '#lib/months.js';
	import { LICENSE_GROUPS, RING_COLOR } from '#lib/rings.js';

	/** `d`: the switches and counts. `c`: the district's own counts. `sheet`: a phone, with no room for the bars.
	 * `up`, `tall`, `whole`: 311 stands in columns, too tall for the map, squeezed to fit.
	 * @type {{d: import('#lib/districtData.svelte.js').DistrictData, c: any, sheet: boolean, up: boolean, tall: boolean, whole: boolean, onmonths: (a: number, b: number) => void, onresize: () => void}} */
	let { d, c, sheet, up, tall, whole, onmonths, onresize } = $props();
	let keyOpen = $state(true);
	/** Records the State lists here with no usable spot. */
	const unmapped = $derived(d.loaded ? c.liquor_active - d.mapped.liquor_active + c.liquor_pending - d.mapped.liquor_pending : 0);
	const fmt = (/** @type {number} */ n) => n.toLocaleString('en-US');
</script>

<section class="strip" class:shut={!keyOpen} aria-label="Totals and key">
	<p>
		<b>{d.loaded ? fmt(d.shown.length) : '…'}</b> 311 complaints<br />
		<span>{d.span}.{#if d.part && d.end === d.months.length - 1}{` ${monthName(d.months[d.end])} is not finished.`}{/if}<br /></span>
		<strong>{fmt(c.liquor_active)}</strong> active liquor licenses, <strong>{fmt(c.liquor_pending)}</strong> pending{#if unmapped}<span>{`. ${fmt(unmapped)} of them have no spot on the map`}</span>{/if}
	</p>
	{#if !sheet && keyOpen}<MonthBars months={d.months} n={d.bars} a={d.from} b={d.end} part={d.part} onpick={onmonths} />{/if}
	<ul>
		{#each RECORD_ROWS.filter((r) => d.on[r[0]]) as [k, , words] (k)}<li><i class="sw" class:hollow={SOURCE_HOLLOW.includes(k)} style="--c:{SOURCE_COLOR[k]}"></i>{words}</li>{/each}
		{#each PLACES.filter((r) => d.on[r[0]]) as [k, , words] (k)}<li><i class="sw" style="--c:{SW_COLOR[k]}"></i>{words}</li>{/each}
		{#each C311_GROUPS.filter((g) => d.on[g.key]) as g (g.key)}<li><i class="sw" style="--c:{g.color}"></i>311 {g.key}</li>{/each}
		{#each LICENSE_GROUPS.filter((g) => d.on[g.ringKey]) as g (g.key)}<li><i class="sw ring" class:dashed={g.key === 'cannabis'} style="--c:{RING_COLOR[g.key]}"></i>{g.short} ring</li>{/each}
		{#if up}<li>One disk is one complaint.{#if tall}{whole ? ' Disks are squeezed so the tallest column fits.' : ' ↑ means the column goes on past the screen.'}{/if}</li>{/if}
	</ul>
	<button type="button" class="shut-key" aria-expanded={keyOpen} aria-label={keyOpen ? 'Hide the totals and key' : 'Show the totals and key'} onclick={async () => { keyOpen = !keyOpen; await tick(); onresize(); }}>{keyOpen ? 'Hide' : 'Show'}</button>
</section>

<style>
	.strip strong { color: var(--blue); }
	/* With the options open beside a small map, the key needs the room more than the bars do. */
	@media (min-width: 768px) and (max-width: 1150px) { :global(.app:has(aside)) .strip :global(.months) { display: none; } }
	/* There, on an upright tablet or a phone on its side, the key goes under the totals: beside them it is one thin, tall column. */
	@media (min-width: 768px) and (max-width: 960px) and (orientation: portrait), (min-width: 768px) and (max-height: 479px) {
		:global(.app:has(aside)) .strip { flex-direction: column; align-items: stretch; }
		:global(.app:has(aside)) .strip ul { margin-right: -62px; } /* under the Hide button too */
	}
	/* A phone on its side: the map keeps half of the screen, and a long key scrolls. */
	@media (min-width: 768px) and (max-height: 479px) {
		:global(.app:has(aside)) .strip { gap: 2px; max-height: calc(100% - 50dvh); padding-block: 5px; }
		:global(.app:has(aside)) .strip ul { min-height: 0; overflow-y: auto; }
	}
	@media (max-width: 767px) { .strip p { min-height: 0; } }
</style>
