<script>
	// One license, application or permit at an address, with every field its source publishes (#63, #148).
	import { SOURCE_SHORT, SLA_SOURCES, CITY_PLACED, addressLine, lampUrl, lampRecordUrl, slaRecordLines, statusLabel } from '#lib/format.js';
	import { whatItIs } from '#lib/addressGroups.js';

	/** @type {{r: any, manifest: any}} */
	let { r, manifest } = $props();
	const isSla = $derived(SLA_SOURCES.includes(r.source));
	const lamp = $derived(isSla ? lampUrl(r.plon ?? r.lon, r.plat ?? r.lat, manifest.sla_license.lamp.level) : null);
	const rec = $derived(isSla ? lampRecordUrl(r.source, r.rid, manifest.sla_license.lamp_query) : null);
</script>

<li>
	<b>{r.name}</b>
	<span class="r">{#if r.date}{r.date_label} <span class="nowrap">{r.date}</span>{/if}</span>
	<div class="d">
		{#if r.dba && r.legal_name && r.dba !== r.legal_name}<div>{r.legal_name}</div>{/if}
		<div>{#if r.source.startsWith('cannabis')}{SOURCE_SHORT[r.source]}: {/if}{whatItIs(r)} · {statusLabel(r)}</div>
		{#if r.street2}<div>{addressLine(r)}</div>{/if}
		{#each slaRecordLines(r, ['aka']) as x (x.key)}<div>{x.label}: {x.value}</div>{/each}
		{#if r.geocoded && isSla}<div>{CITY_PLACED}</div>{/if}
		<div>ID <code>{r.rid}</code>{isSla ? ` · Type ${r.ltype ?? '?'} · Class ${r.lclass ?? '?'}` : r.cls && r.cls !== '/' ? ` · ${r.cls}` : ''}{#each slaRecordLines(r, ['legacy_id', 'parent_id']) as x (x.key)}{' · '}{x.label} <code>{x.value}</code>{/each}</div>
		{#if r.issued || r.renewed || r.effective}
			<div>{#if r.issued}First issued {r.issued}{/if}{#each slaRecordLines(r, ['renewed', 'effective']) as x, i (x.key)}{r.issued || i > 0 ? ' · ' : ''}{x.label} {x.value}{/each}</div>
		{/if}
		{#if isSla}
			<div class="links">
				{#if rec}<a href={rec} aria-label="Open this license in LAMP: {r.name}, {r.rid}">Open this license in LAMP</a>{/if}
				{#if lamp}<a href={lamp} aria-label="Show on the SLA's LAMP map: {r.name}, {r.rid}">Show on the SLA's LAMP map</a>{:else}<span>No point in the SLA data, so no LAMP link</span>{/if}
			</div>
		{/if}
	</div>
</li>
