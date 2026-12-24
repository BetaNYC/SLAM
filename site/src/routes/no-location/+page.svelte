<script>
	import RecordTable from '../[district]/RecordTable.svelte';
	import { fmtStamp, SLA_SOURCES } from '#lib/format.js';
	import { joinAnd } from '#lib/districtLine.js';
	import { resolve } from '$app/paths';

	/** @type {{data: any}} */
	let { data } = $props();
	const m = $derived(data.manifest);
	const rows = $derived(/** @type {any[]} */ (data.rows ?? []));
	const lampLevel = $derived(m.sla_license.lamp.level);
	const lampQuery = $derived(m.sla_license.lamp_query);
	const boroughs = $derived([...new Set(Object.values(m.districts).map((/** @type {any} */ d) => d.borough))]);
	let showInactive = $state(false);
	const KINDS = $derived([
		{ source: 'liquor_pending', name: 'Pending applications' },
		{ source: 'liquor_active', name: 'Active licenses' },
		...(showInactive ? [{ source: 'liquor_inactive', name: 'Inactive licenses' }] : [])
	]);
	/** @param {(r: any) => boolean} keep */
	const groups = (keep) =>
		KINDS.map((k) => ({ ...k, rows: rows.filter((r) => r.source === k.source && keep(r)) })).filter((k) => k.rows.length);
	const nInactive = $derived(rows.filter((r) => r.source === 'liquor_inactive').length);
	const outside = $derived(groups((r) => r.why === 'outside'));
</script>

<svelte:head><title>Liquor licenses with no location — SLAM v2 prototype</title></svelte:head>

<h1>Liquor licenses with no location</h1>
<p>
	SLAM puts a license in a district by its spot on the map. The State's data gives no usable spot for the
	licenses below, and the City's address file does not put them in a district either. So
	<strong>they have no location in SLAM</strong>: they are not on the map and not on any district's list.
	Some are on boats and piers or in train stations.
</p>
<p>
	This page covers {joinAnd(boroughs)}, the boroughs where SLAM has districts today. The borough is the
	county in the State's record.
</p>

{#if data.rows === null}
	<p class="note">This list is not in this build of the data yet.</p>
{:else}
	<label class="no-print"><input type="checkbox" bind:checked={showInactive} /> Show inactive licenses ({nInactive})</label>
	{#each boroughs as b (b)}
		{@const gs = groups((r) => r.why === 'none' && r.borough === b)}
		{#if gs.length}
			<h2>{b}</h2>
			{#each gs as g (g.source)}
				<RecordTable rows={g.rows} caption="{g.name}, {b} (SLA)" {lampLevel} {lampQuery} />
			{/each}
		{/if}
	{/each}
	{#if outside.length}
		<h2>Placed outside the city</h2>
		<p>The State files these under a New York City county, but its map spot for them is outside the city.</p>
		{#each outside as g (g.source)}
			<RecordTable rows={g.rows} caption="{g.name}, placed outside the city (SLA)" {lampLevel} {lampQuery} />
		{/each}
	{/if}
{/if}

<p class="muted">
	Sources, from the New York State Liquor Authority on data.ny.gov:
	{#each SLA_SOURCES as k, i (k)}<a href={m.sources[k].url}>{m.sources[k].name}</a> (data last updated
		{fmtStamp(m.sources[k].rowsUpdatedAtIso)}){i < SLA_SOURCES.length - 1 ? '; ' : '.'}{/each}
	See <a href="{resolve('/glossary', {})}#no-location">No location</a> in the Glossary.
</p>
