<script>
	// Every district's counts as a table, to sort by any of them. Never added together: an address near a line is in both.
	import { resolve } from '$app/paths';
	import CitySources from './CitySources.svelte';
	import { MEASURES, inBorough } from '#lib/cityMap.js';
	import { scrollRegion } from '#lib/scrollRegion.js';

	/** @type {{all: import('#lib/cityMap.js').Area[], manifest: any, basemapLine: string}} */
	let { all, manifest, basemapLine } = $props();
	/** The column it is sorted by, or null for by borough. @type {number | null} */
	let sortBy = $state(null);
	const nDistricts = $derived(all.filter((a) => a.cb).length);
	const boroughs = $derived([...new Set(all.map((a) => a.borough))]);
	const rows = $derived(sortBy === null ? boroughs.flatMap((b) => inBorough(all, b)) : all.toSorted((x, y) => y.n[/** @type {number} */ (sortBy)] - x.n[/** @type {number} */ (sortBy)]));
	const fmt = (/** @type {number} */ n) => n.toLocaleString('en-US');
</script>

<div class="page">
	<h2 id="list-h">All {nDistricts} community districts, and the big parks and airports</h2>
	<p>Pick a heading to sort by it. Pick a name to open that district. At first, boroughs are in the City's own number order: Manhattan is 1, Staten Island is 5.</p>
	<div class="table-scroll" use:scrollRegion>
		<table>
			<caption class="sr-only">Counts for each community district, park and airport</caption>
			<thead>
				<tr>
					<th scope="col" aria-sort={sortBy === null ? 'ascending' : undefined}><button type="button" onclick={() => (sortBy = null)}>District</button></th>
					{#each MEASURES as x, i (x.key)}
						<th scope="col" class="n" aria-sort={sortBy === i ? 'descending' : undefined}><button type="button" onclick={() => (sortBy = i)}>{x.short}</button></th>
					{/each}
				</tr>
			</thead>
			<tbody>
				{#each rows as a (a.slug)}
					<tr>
						<th scope="row"><a href={resolve('/[district]', { district: a.slug })}>{a.name}</a><span>{a.hood}</span></th>
						{#each a.n as n, i (i)}<td class="n">{fmt(n)}</td>{/each}
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
	<div class="src"><CitySources {manifest} {basemapLine} /></div>
</div>

<style>
	.page { max-width: 900px; margin: 0 auto; padding: 20px 28px 40px; }
	.page h2 { font-size: 21px; }
	.page > p { margin: 6px 0 10px; }
	thead th { background: none; border-bottom: 2px solid var(--line); vertical-align: bottom; }
	tbody th { background: none; font-weight: 400; }
	tbody th a { display: inline-flex; align-items: center; min-height: var(--h); font-weight: 700; }
	tbody th span { display: block; font-size: 13px; }
	tbody th, tbody td { vertical-align: baseline; }
	.page tbody td, .page th.n { min-width: 4rem; }
	.n { text-align: right; font-variant-numeric: tabular-nums; }
	th button { min-width: 44px; min-height: max(28px, var(--h)); padding: 4px 0; border: 0; background: none; font-weight: 700; text-align: inherit; }
	th button::after { content: ' \2195'; font-weight: 400; }
	th[aria-sort] button { color: var(--blue); }
	th[aria-sort='ascending'] button::after { content: ' \25B2'; }
	th[aria-sort='descending'] button::after { content: ' \25BC'; }
	.src { margin-top: 22px; font-size: 13px; }
	.src :global(p) { margin: 0 0 8px; }
	@media (max-width: 767px) { .page { padding: 16px calc(12px + var(--r)) 40px 12px; } }
	@media print { .page { padding: 0; } }
</style>
