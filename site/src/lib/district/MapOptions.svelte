<script>
	// Map options on a district's map: the dates, a switch for every layer, and what the map is.
	import AboutMap from './AboutMap.svelte';
	import { PLACES, RECORDS } from './layerList.js';
	import Icon from '#lib/ui/Icon.svelte';
	import { CLOSE } from '#lib/ui/icons.js';
	import { C311_GROUPS, SOURCE_COLOR, SOURCE_HOLLOW, SW_COLOR } from '#lib/format.js';
	import { MONTHS, dayName, pickEnd } from '#lib/months.js';
	import { LICENSE_GROUPS, RING_COLOR, RING_LAYER_NAME, RING_NOTE, groupRingSpecs, ringLegendText, ringSharedNote, ringSpecs } from '#lib/rings.js';

	/** `d`: the switches and counts. `c`: the district's own counts. `search`: the search box, when it belongs here.
	 * @type {{d: import('#lib/districtData.svelte.js').DistrictData, c: any, manifest: any, ringFt: import('#lib/rings.js').RingFt, bufferFt: number, basemapLine: string,
	 *   search: import('svelte').Snippet | null, onflip: (k: string) => void, onmonths: (a: number, b: number) => void, onchanged: () => void,
	 *   onreset: () => void, onreport: (button: HTMLElement) => void, onclose: () => void, panel?: HTMLElement}} */
	let { d, c, manifest, ringFt, bufferFt, basemapLine, search, onflip, onmonths, onchanged, onreset, onreport, onclose, panel = $bindable() } = $props();
	const sharedNote = $derived(ringSharedNote(ringSpecs(ringFt, { liquor: d.on.rings_liquor, cannabis: d.on.rings_cannabis })));
	const fmt = (/** @type {number} */ n) => n.toLocaleString('en-US');
	const ENDS = ['Start', 'End'];
	/** Newest first, as on BoardStat. */
	const years = $derived([...new Set(d.months.map((k) => k.slice(0, 4)))].reverse());
	/** What the last pick moved. Gone once the dates change any other way (the bars, Reset, a link). */
	const NONE = { ends: [-1, -1], say: '' };
	let moved = $state.raw(NONE);
	$effect(() => {
		if (moved.say && (moved.ends[0] !== d.from || moved.ends[1] !== d.end)) moved = NONE;
	});
	/** @param {0 | 1} e @param {string} want YYYY-MM */
	function pick(e, want) {
		moved = pickEnd(d.months, [d.from, d.end], e, want);
		onmonths(moved.ends[0], moved.ends[1]);
	}
</script>

{#snippet row(/** @type {string} */ k, /** @type {string} */ words, /** @type {string} */ color, /** @type {string} */ shape, /** @type {string | number} */ n)}
	<label class="k">
		<input type="checkbox" bind:checked={d.on[k]} onchange={() => onflip(k)} />
		<i class="sw {shape}" style="--c:{color}"></i>
		<span>{words}</span>
		{#if n !== ''}<b>{typeof n === 'number' ? fmt(n) : n}</b>{/if}
	</label>
{/snippet}

<aside aria-label="Map options" tabindex="-1" bind:this={panel}>
	<div class="top">
		<h2>Map options</h2>
		<button type="button" class="x" aria-label="Close map options" onclick={onclose}><Icon d={CLOSE} /></button>
	</div>
	{#if search}<div class="part">{@render search()}</div>{/if}
	<fieldset class="part dates">
		<legend>Dates of 311 complaints</legend>
		{#each ENDS as word, i (word)}
			{@const e = /** @type {0 | 1} */ (i)}
			{@const [y, m] = d.months[e ? d.end : d.from].split('-')}
			<label>{word} Year<select id="{word.toLowerCase()}-year" value={y} onchange={(ev) => pick(e, `${ev.currentTarget.value}-${m}`)}>{#each years as x (x)}<option>{x}</option>{/each}</select></label>
			<label>{word} Month<select id="{word.toLowerCase()}-month" value={m} onchange={(ev) => pick(e, `${y}-${ev.currentTarget.value}`)}>
				{#each MONTHS as name, n (name)}{@const k = String(n + 1).padStart(2, '0')}<option value={k} disabled={!d.months.includes(`${y}-${k}`)}>{name}</option>{/each}
			</select></label>
		{/each}
		<p role="status">{moved.say}</p>
		<p>Dates change 311 complaints only. Everything else here is what is on file now, not what happened in a year or month, so it stays the same. 311 complaints go through {dayName(manifest.complaints_311.through)}.</p>
	</fieldset>
	<div class="part">
		<h2>What the map shows</h2>
		{#each RECORDS as g (g.h)}
			<fieldset data-group={g.h}>
				<legend>{g.h}</legend>
				{#each g.rows as [k, words] (k)}{@render row(k, words, SOURCE_COLOR[k], SOURCE_HOLLOW.includes(k) ? 'hollow' : '', c[k])}{/each}
				{#if g.h === 'Liquor' && d.expiring}<p>{fmt(d.expiring)} active license{d.expiring === 1 ? ' comes' : 's come'} up for renewal in the next six months.</p>{/if}
			</fieldset>
		{/each}
		<fieldset data-group="311">
			<legend>311 complaints</legend>
			{#each C311_GROUPS as g (g.key)}{@render row(g.key, g.label, g.color, '', d.loaded ? d.kinds[g.key] : '')}{/each}
			<label for="dots">On a flat map, show</label>
			<select id="dots" bind:value={d.dots} onchange={onchanged}>
				<option value="sized">A circle for each spot, bigger for more</option>
				<option value="dots">A dot for each complaint</option>
			</select>
		</fieldset>
		<fieldset data-group="places">
			<legend>Schools and worship</legend>
			{#each PLACES as [k, words, , count] (k)}{@render row(k, words, SW_COLOR[k], '', c[count])}{/each}
		</fieldset>
		<fieldset data-group="rings">
			<legend>{RING_LAYER_NAME}</legend>
			{#each LICENSE_GROUPS as g (g.key)}
				{@render row(g.ringKey, `${g.short} rings`, RING_COLOR[g.key], g.key === 'cannabis' ? 'ring dashed' : 'ring', '')}
				<ul class="rules">{#each groupRingSpecs(ringFt, g.key) as r (r.key)}<li>{ringLegendText(r)}</li>{/each}</ul>
			{/each}
			<p>{sharedNote} {RING_NOTE} Tap one school or house of worship to see only its rings.</p>
		</fieldset>
		<button type="button" class="plain" onclick={() => { moved = NONE; onreset(); }}>Reset to default</button>
	</div>
	<div class="part"><button type="button" class="plain" onclick={(e) => onreport(e.currentTarget)}>Report a data problem</button></div>
	<AboutMap {manifest} {bufferFt} {basemapLine} />
</aside>

<style>
	/* The panel itself, and the swatches (.sw), are in #lib/fullmap.css. */
	fieldset { min-width: 0; margin: 0; padding: 0; border: 0; }
	fieldset.part { padding: 12px 0; border-bottom: 1px solid #7f9fd0; }
	legend { padding: 8px 0 2px; font: 700 14px var(--font-head); }
	.part > h2, .dates legend { font-size: 15px; }
	.dates { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 12px; }
	.dates label { min-width: 0; margin: 0; font: inherit; font-size: 13px; font-weight: 700; }
	.dates select { display: block; margin-top: 3px; font-weight: 400; }
	.dates p { grid-column: 1 / -1; margin: 0; font-size: 13px; }
	.dates p:empty { position: absolute; }
	.k { display: flex; align-items: center; gap: 9px; min-height: max(32px, var(--h)); cursor: pointer; }
	.k input { flex: none; width: 20px; height: 20px; margin: 0; accent-color: #14305e; }
	.k b { margin-left: auto; font-variant-numeric: tabular-nums; }
	fieldset > label[for] { display: block; margin: 6px 0 4px; font-weight: 700; }
	#dots { letter-spacing: -0.5px; } /* its longest choice fits */
	.rules { margin: 0 0 6px; padding: 0 0 0 48px; font-size: 13px; }
	fieldset > p { margin: 6px 0; font-size: 13px; }
	.plain { width: 100%; min-height: 44px; margin-top: 10px; border: 1px solid #fff; border-radius: 4px; background: transparent; color: #fff; font-weight: 700; }
	.plain:hover { background: #fff; color: var(--blue); }
</style>
