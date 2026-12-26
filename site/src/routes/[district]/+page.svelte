<script>
	import { scrollRegion } from '#lib/scrollRegion.js';
	import { resolve } from '$app/paths';
	import { addressHref } from '#lib/addressLink.js';
	import RecordTable from './RecordTable.svelte';
	import { MEASURES, areas } from '#lib/cityMap.js';
	import CountTable311 from '#lib/CountTable311.svelte';
	import Complaints311Table from '#lib/Complaints311Table.svelte';
	import SlaLicenseNote from '#lib/SlaLicenseNote.svelte';
	import { OLD, load, sayWhy, why } from '#lib/siteData.js';
	import { LIST_PARTS } from '#lib/records.js';
	import { toCsv, downloadText, fmtStamp, SW_KIND, swName, splitCannabisInProcess } from '#lib/format.js';

	/** @type {{data: any}} */
	let { data } = $props();
	const me = $derived(areas(data.manifest.districts).find((a) => a.slug === data.slug) ?? areas(data.manifest.districts)[0]);

	const TABS = [
		{ id: 'liquor', label: 'Liquor' },
		{ id: 'cannabis', label: 'Cannabis' },
		{ id: 'dining', label: 'Dining Out' },
		{ id: 'events', label: 'Street events' },
		{ id: 'c311', label: '311 complaints' },
		{ id: 'health', label: 'Health grades' },
		{ id: 'sw', label: 'Schools and worship' }
	];
	let tab = $state('liquor');
	let q = $state('');
	let showSports = $state(false);
	let showInactive = $state(false);

	/** What the opened tabs have loaded: keys of the district's lists (#lib/records.js LIST_PARTS). @type {any} */
	let L = $state.raw({});
	/** Why a tab's file did not load, by tab. @type {Record<string, string>} */
	let missed = $state({});

	$effect(() => {
		void data.slug;
		L = {};
		missed = {};
		csvMissed = '';
		tab = 'liquor';
		showInactive = false;
	});

	/** Load one tab's own rows, once. @param {string} part a key of LIST_PARTS */
	async function ensure(part) {
		if (!(part in LIST_PARTS) || LIST_PARTS[/** @type {keyof typeof LIST_PARTS} */ (part)][0] in L) return;
		const slug = data.slug;
		missed = { ...missed, [part]: '' };
		try {
			const got = await load(`${slug}/list-${part}.json`);
			if (data.slug === slug) L = { ...L, ...got };
		} catch (err) {
			if (data.slug === slug) missed = { ...missed, [part]: sayWhy(err, why(err)) };
		}
	}

	/** @param {string} id */
	function pickTab(id) {
		tab = id;
		ensure(id);
	}

	/** @param {any[]} rows */
	function filt(rows) {
		const needle = q.trim().toLowerCase();
		if (!needle) return rows;
		return rows.filter((r) =>
			Object.values(r).some((v) => typeof v === 'string' && v.toLowerCase().includes(needle))
		);
	}

	const lampLevel = $derived(data.manifest.sla_license.lamp.level);
	const noPlace = $derived(data.manifest.no_location?.active_by_borough[data.district.borough] ?? 0);
	const lampQuery = $derived(data.manifest.sla_license.lamp_query);
	const pending = $derived(filt(data.initial.liquor_pending));
	const active = $derived(filt(data.initial.liquor_active));
	const inactive = $derived(filt(L.liquor_inactive ?? []));
	// OCM In-Process applicants first, like pending liquor applications (#110)
	const cannabisSplit = $derived(splitCannabisInProcess(filt([...(L.cannabis_retail ?? []), ...(L.cannabis_license ?? [])])));
	const cannabis = $derived([...cannabisSplit.inProcess, ...cannabisSplit.other]);
	const dining = $derived(filt(L.dining_out ?? []));
	const events = $derived(filt((L.street_events ?? []).filter((/** @type {any} */ e) => showSports || !e.sport)));
	const C = $derived(L.complaints_311);
	const c311 = $derived(C ? filt(C.recent) : []);
	const src311 = $derived(data.manifest.sources.complaints_311);
	const R = $derived(L.restaurants);
	let gradeFilter = $state('');
	const rest = $derived(R ? filt(R.rows.filter((/** @type {any} */ r) => !gradeFilter || r.grade === gradeFilter)) : []);
	const srcRest = $derived(data.manifest.sources.restaurant_inspections);
	const noBoard = $derived(data.manifest.restaurants_without_a_board);
	const REST_COLS = ['camis', 'dba', 'street', 'zip', 'grade', 'grade_date', 'last_inspected', 'bin', 'aid', 'placed'];

	const SWL = $derived(L.schools_worship);
	const swRows = $derived(SWL ? filt(SWL.rows.map((/** @type {any} */ r) => ({ ...r, kind_label: SW_KIND[r.kind] }))) : []);
	const SW_COLS = ['kind_label', 'name', 'type', 'street', 'ft_outside', 'note'];
	const REC_COLS = ['source', 'rid', 'name', 'legal_name', 'dba', 'street', 'street2', 'city', 'zip', 'type', 'cls', 'ltype', 'lclass', 'status', 'date_label', 'date', 'lat', 'lon'];
	const C311_COLS = ['rid', 'date', 'type', 'descriptor', 'street', 'zip', 'agency', 'status'];
	const EV_COLS = ['rid', 'name', 'start', 'end', 'agency', 'type', 'location', 'street_side', 'closure', 'boards'];

	/** Each tab's file: its rows as they are filtered now, and its columns. @type {Record<string, () => [any[], string[]]>} */
	const CSV = {
		liquor: () => [[...pending, ...active, ...(showInactive ? inactive : [])], REC_COLS],
		cannabis: () => [cannabis, REC_COLS],
		dining: () => [dining, REC_COLS],
		events: () => [events, EV_COLS],
		c311: () => [c311, C311_COLS],
		health: () => [rest, REST_COLS],
		sw: () => [swRows, SW_COLS]
	};
	/** Which tab's file could not be made, and what is said while its rows load. */
	let csvMissed = $state(''), csvSay = $state('');

	/** No file until every row it needs is here (#170). @param {string} [id] */
	async function downloadCsv(id = tab) {
		const part = id !== 'liquor' ? id : showInactive ? 'past' : '';
		const slug = data.slug;
		csvMissed = '';
		if (part) {
			csvSay = 'Loading…';
			await ensure(part);
			csvSay = '';
			if (data.slug !== slug) return;
			if (missed[part]) return void (csvMissed = id);
		}
		downloadText(`slam-${slug}-${id}.csv`, toCsv(...CSV[id]()));
	}
	/** Why that file could not be made. */
	const csvWhy = $derived(csvMissed && missed[csvMissed === 'liquor' ? 'past' : csvMissed]);

	/** @param {KeyboardEvent} e @param {number} i */
	function tabKey(e, i) {
		const n = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
		if (!n) return;
		const next = TABS[(i + n + TABS.length) % TABS.length];
		pickTab(next.id);
		document.getElementById(`tab-${next.id}`)?.focus();
	}
</script>

<svelte:head><title>{data.district.label} — SLAM</title></svelte:head>

{#snippet reload()}
	<p role="alert">{OLD}</p>
	<p><button class="btn" type="button" onclick={() => location.reload()}>Reload the page</button></p>
{/snippet}
{#snippet sorry(/** @type {string} */ part)}
	{#if missed[part] === OLD}{@render reload()}{:else}
		<p role="alert">Could not load this tab: {missed[part]}.</p>
		<p><button class="btn" type="button" onclick={() => ensure(part)}>Try again</button></p>
	{/if}
{/snippet}

<h1>{me.name}</h1>
<p class="hood">{data.district.label}{#if me.cb}{`: ${me.hood}`}{:else}. Not in any community district.{/if}</p>
<dl class="counts">
	{#each MEASURES as x, i (x.key)}<div><dd>{me.n[i].toLocaleString('en-US')}</dd><dt>{x.words}</dt></div>{/each}
	<div><dd>{data.initial.c311_total.toLocaleString('en-US')}</dd><dt>311 complaints since {data.initial.c311_start.slice(0, 4)}</dt></div>
</dl>
<p class="no-print"><a class="btn go" href={resolve('/[district]/map', { district: data.slug })}>See it on the map</a></p>

<div class="tabs no-print" role="tablist" aria-label="Record types">
	{#each TABS as t, i (t.id)}
		<button
			role="tab"
			id="tab-{t.id}"
			aria-selected={tab === t.id}
			aria-controls="panel"
			tabindex={tab === t.id ? 0 : -1}
			onmouseenter={() => ensure(t.id)}
			onfocus={() => ensure(t.id)}
			onclick={() => pickTab(t.id)}
			onkeydown={(e) => tabKey(e, i)}>{t.label}</button
		>
	{/each}
</div>

<div class="toolbar no-print">
	<label>
		Filter this tab
		<input type="search" bind:value={q} placeholder="name, address, type…" />
	</label>
	<button class="btn" type="button" onclick={() => downloadCsv()}>Download CSV of this tab</button>
	<span role="status">{csvSay}</span>
</div>
{#if csvWhy === OLD}{@render reload()}{:else if csvWhy}
	<p class="no-print" role="alert">No file was made, because its rows did not load: {csvWhy}.
		<button class="btn" type="button" onclick={() => downloadCsv(csvMissed)}>Try again</button></p>
{/if}

<div id="panel" role="tabpanel" aria-labelledby="tab-{tab}">
	{#if tab === 'liquor'}
		<RecordTable rows={pending} caption="Pending applications (SLA)" {lampLevel} {lampQuery} />
		<RecordTable rows={active} caption="Active licenses (SLA)" {lampLevel} {lampQuery} />
		<label class="no-print" onmouseenter={() => ensure('past')}>
			<input type="checkbox" bind:checked={showInactive} onchange={() => showInactive && ensure('past')} />
			Show inactive licenses ({data.initial.liquor_inactive_count})
		</label>
		{#if showInactive}
			{#if L.liquor_inactive}
				<RecordTable rows={inactive} caption="Inactive licenses (SLA)" {lampLevel} {lampQuery} />
			{:else if missed.past}
				{@render sorry('past')}
			{:else}
				<p role="status">Loading inactive licenses…</p>
			{/if}
		{/if}
		{#if noPlace}
			<p class="note">
				<strong>Not on this list:</strong> {noPlace} active license{noPlace === 1 ? '' : 's'} in {data.district.borough}
				with no location. The State's data does not say where they are on the map, so SLAM can't tell which
				district they are in. <a href={resolve('/no-location', {})}>See the licenses with no location</a>.
			</p>
		{/if}
		<SlaLicenseNote manifest={data.manifest} keys={showInactive ? ['liquor_pending', 'liquor_active', 'liquor_inactive'] : ['liquor_pending', 'liquor_active']} />
		<p class="note">No "new this week" badge yet: SLAM keeps no history between runs.</p>
	{:else if !(LIST_PARTS[/** @type {keyof typeof LIST_PARTS} */ (tab)][0] in L)}
		{#if missed[tab]}
			{@render sorry(tab)}
		{:else}
			<p role="status">Loading…</p>
		{/if}
	{:else if tab === 'cannabis'}
		<RecordTable rows={cannabisSplit.inProcess} caption="In process, not yet issued (OCM)" showClass={false} />
		<RecordTable rows={cannabisSplit.other} caption="Cannabis retail dealers and licenses (OCM)" showClass={false} />
		<p class="note">
			"In process (not yet issued)" means OCM's license status for the row is "In-Process". These
			are applicants with proximity protection for a proposed dispensary. SLAM shows OCM's status as
			written; it does not say whether a license will be issued. Applications without proximity
			protection are not in any open dataset. See
			<a href="{resolve('/glossary', {})}#cannabis-in-process">In process (cannabis)</a> in the Glossary.
		</p>
		<p class="note">
			OCM license rows have no coordinates in the source; SLAM finds them with NYC GeoSearch or
			the City's address file, and shows only an exact match.
		</p>
	{:else if tab === 'dining'}
		<RecordTable rows={dining} caption="Dining Out NYC locations" showClass={false} />
	{:else if tab === 'c311'}
		<CountTable311
			rows={C.by_type_year}
			years={C.years}
			through={C.through}
			caption="311 complaints at bar, club and restaurant locations, and outdoor dining complaints, by type and year ({C.total} since {C.start})"
		/>
		<Complaints311Table rows={c311} caption="Most recent {C.recent.length} complaints" />
		<p class="note">
			311 service requests whose location type is "Club/Bar/Restaurant" or "Restaurant/Bar/Deli/Bakery",
			plus every "Outdoor Dining" complaint (handled by DOT; its location type is the sidewalk or street),
			created on or after {C.start}, from <a href={src311.url}>{src311.name}</a>. A complaint is a
			report made to 311, not a finding. Counted in this district when its point falls inside the
			district boundary. The count table covers every complaint; the list shows the most recent
			{C.recent.length}, and the filter and CSV apply to that list. The full set is at the source.
		</p>
	{:else if tab === 'health'}
		<div class="table-scroll" use:scrollRegion>
			<table>
				<caption>Restaurants by current health grade ({R.total})</caption>
				<thead><tr><th scope="col">Current grade</th><th scope="col">Restaurants</th></tr></thead>
				<tbody>
					{#each R.buckets as b (b.bucket)}
						<tr><td>{b.bucket}</td><td>{b.n}</td></tr>
					{/each}
				</tbody>
			</table>
		</div>
		<label class="no-print">
			Show grade
			<select bind:value={gradeFilter}>
				<option value="">All</option>
				{#each R.buckets as b (b.bucket)}<option value={b.bucket}>{b.bucket} ({b.n})</option>{/each}
			</select>
		</label>
		<div class="table-scroll" use:scrollRegion>
			<table>
				<caption>Restaurants <span class="muted">({rest.length} rows)</span></caption>
				<thead>
					<tr>
						<th scope="col">Restaurant</th>
						<th scope="col">Address</th>
						<th scope="col">Current grade</th>
						<th scope="col">Grade date</th>
						<th scope="col">Last inspected</th>
					</tr>
				</thead>
				<tbody>
					{#each rest as r (r.camis)}
						<tr>
							<td>{r.dba}<br /><span class="muted">CAMIS {r.camis}</span></td>
							<td>{#if r.aid}<a href={addressHref(r.aid)}>{r.street}</a>{:else}{r.street}<br /><span class="muted">not on an address page</span>{/if}</td>
							<td>{r.grade}</td>
							<td class="nowrap">{r.grade_date}</td>
							<td class="nowrap">{r.last_inspected}</td>
						</tr>
					{:else}
						<tr><td colspan="5" class="muted">No restaurants.</td></tr>
					{/each}
				</tbody>
			</table>
		</div>
		<p class="note">
			From <a href={srcRest.url}>{srcRest.name}</a>, data last updated {fmtStamp(srcRest.rowsUpdatedAtIso)}.
			One row per restaurant (CAMIS), in this district by the Health Department's own community board.
			{#if noBoard.restaurants}The Health Department gives no board for {noBoard.restaurants} restaurants in the city. SLAM
				places {noBoard.placed} of them by their address; the other {noBoard.restaurants - noBoard.placed} are on no district's list.{/if}
			"Current grade" is the grade from the newest graded inspection; "Not yet inspected" means the
			Health Department lists the restaurant with no inspection yet. {R.stats.on_page_by_bin + R.stats.on_page_by_point}
			of {R.total} are on an address page ({R.stats.on_page_by_bin} by BIN, {R.stats.on_page_by_point} by location);
			the other {R.stats.not_on_a_page} are listed here only, because no address page
			shares their BIN or lists their street address within about {data.manifest.address_geocode.nearest_page_m} m.
		</p>
	{:else if tab === 'sw'}
		<div class="table-scroll" use:scrollRegion>
			<table>
				<caption>Schools, houses of worship and other religious property in or near this district <span class="muted">({swRows.length} rows)</span></caption>
				<thead>
					<tr>
						<th scope="col">Name</th>
						<th scope="col">Kind / type</th>
						<th scope="col">Where</th>
					</tr>
				</thead>
				<tbody>
					{#each swRows as r, i (r.kind + r.street + r.name + i)}
						<tr>
							<td>{swName(r)}{#if r.name && r.street}<br /><span class="muted">{r.street}</span>{/if}{#if r.note}<br /><span class="muted">Note: {r.note}</span>{/if}</td>
							<td>{r.kind_label}<br /><span class="muted">{r.type}</span></td>
							<td>{r.ft_outside ? `Outside the district, about ${r.ft_outside} ft from its line` : 'Inside the district'}</td>
						</tr>
					{:else}
						<tr><td colspan="3" class="muted">None.</td></tr>
					{/each}
				</tbody>
			</table>
		</div>
		<p class="note">
			The same points as the map's schools and houses of worship layer: everything inside the district or
			within about {SWL.buffer_ft} ft of its line, because a school across the line can be near an address
			inside. Schools are K-12 schools from <a href={data.manifest.sources.schools.url}>{data.manifest.sources.schools.name}</a>.
			Houses of worship are PLUTO tax lots in building class M1; other religious property is class M2, M3, M4
			or M9, which PLUTO does not call a place of worship (<a href={data.manifest.sources.worship.url}>{data.manifest.sources.worship.name}</a>).
			PLUTO has no names, so lots are listed by address. Distances to each address are on the address pages;
			<a href={resolve('/glossary', {}) + '#measure'}>how they are measured</a>.
		</p>
	{:else}
		<label class="no-print"><input type="checkbox" bind:checked={showSports} /> Include youth and adult sports permits</label>
		<div class="table-scroll" use:scrollRegion>
			<table>
				<caption>Permitted events (approved permits only) <span class="muted">({events.length} rows)</span></caption>
				<thead>
					<tr>
						<th scope="col">Event</th>
						<th scope="col">When</th>
						<th scope="col">Where</th>
						<th scope="col">Type / agency</th>
						<th scope="col">Closure</th>
					</tr>
				</thead>
				<tbody>
					{#each events as e, i (e.rid + e.start + i)}
						<tr>
							<td>{e.name}</td>
							<td>{e.start}<br /><span class="muted">to {e.end}</span></td>
							<td>{e.location}{#if e.street_side}<br /><span class="muted">{e.street_side}</span>{/if}</td>
							<td>{e.type}<br /><span class="muted">{e.agency}</span></td>
							<td>{e.closure}</td>
						</tr>
					{:else}
						<tr><td colspan="5" class="muted">No events.</td></tr>
					{/each}
				</tbody>
			</table>
		</div>
		<p class="note">Street events have no coordinates in the source, so they are list-only. Each row is one occurrence; one permit can have many dates.</p>
	{/if}
</div>

<style>
	h1 { margin-bottom: 0; }
	.hood { margin: 0 0 0.75rem; }
	.counts { display: grid; grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr)); gap: 0.5rem; margin: 0 0 0.75rem; }
	.counts div { padding: 0.5rem 0.75rem; border-top: 3px solid var(--blue); background: var(--bg-soft); }
	dt { font-size: 0.9rem; }
	dd { margin: 0; font: 700 1.35rem/1.2 var(--font-head); color: var(--blue); font-variant-numeric: tabular-nums; }
	.go { display: inline-flex; align-items: center; min-height: 44px; font-weight: 600; }
</style>
