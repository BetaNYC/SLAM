<script>
	// Map options on the city map: what the map shades by, and every district by borough.
	import CitySources from './CitySources.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import { CLOSE } from '#lib/ui/icons.js';
	import { MEASURES, inBorough } from '#lib/cityMap.js';

	/** `k`: which count shades the map. `search`: the search box, when it belongs here.
	 * @type {{all: import('#lib/cityMap.js').Area[], k: number, picked: string | null, manifest: any, basemapLine: string, search: import('svelte').Snippet | null,
	 *   onshade: (k: number) => void, onpick: (slug: string) => void, onclose: () => void, panel?: HTMLElement}} */
	let { all, k, picked, manifest, basemapLine, search, onshade, onpick, onclose, panel = $bindable() } = $props();
	const boroughs = $derived([...new Set(all.map((a) => a.borough))]);
	const fmt = (/** @type {number} */ n) => n.toLocaleString('en-US');
</script>

<aside aria-label="Map options" tabindex="-1" bind:this={panel}>
	<div class="top">
		<h2>Map options</h2>
		<button type="button" class="x" aria-label="Close map options" onclick={onclose}><Icon d={CLOSE} /></button>
	</div>
	{#if search}<div class="part">{@render search()}</div>{/if}
	<div class="part">
		<label for="by">Shade the map by</label>
		<select id="by" value={k} onchange={(e) => onshade(+e.currentTarget.value)}>
			{#each MEASURES as x, i (x.key)}<option value={i}>{x.title}</option>{/each}
		</select>
		<p>These counts are what is on file now, not what happened in a year or month, so there are no dates to pick. Each district's own map has 311 complaints by year and month.</p>
	</div>
	<h3>Pick a district</h3>
	<p>Boroughs are in the City's own number order: Manhattan is 1, Staten Island is 5.</p>
	{#each boroughs as b (b)}
		<details>
			<summary>{b}<small>{all.filter((a) => a.borough === b && a.cb).length} districts</small></summary>
			<ul>
				{#each inBorough(all, b) as a (a.slug)}
					<li>
						<button type="button" aria-current={a.slug === picked ? 'true' : undefined} onclick={() => onpick(a.slug)}>
							{#if a.cb}<b>CD {a.cb}</b><span>{a.hood}</span>{:else}<span class="wide">{a.name}</span>{/if}<b class="n">{fmt(a.n[k])}</b>
						</button>
					</li>
				{/each}
			</ul>
		</details>
	{/each}
	<details class="about"><summary>About this map</summary><CitySources {manifest} {basemapLine} /></details>
</aside>

<style>
	#by + p { margin-top: 8px; }
	#by + p, h3 + p { font-size: 13px; }
	summary small { margin-left: auto; font-weight: 400; font-size: 13px; }
	details ul { margin: 0 0 10px; padding: 0; list-style: none; }
	details li button { display: grid; grid-template-columns: 46px 1fr auto; gap: 8px; align-items: center; width: 100%; min-height: 44px; padding: 5px 6px; border: 0; border-top: 1px solid #7f9fd0; background: none; text-align: left; font-size: 14px; line-height: 1.25; }
	.wide { grid-column: 1 / 3; }
	details li button:hover, details li button[aria-current] { background: #fff; color: #14305e; }
	.n { text-align: right; font-variant-numeric: tabular-nums; }
</style>
