<script>
	import { resolve } from '$app/paths';
	import { addressHref } from '#lib/addressLink.js';
	import { mapLinkFor, mapLinkState, mapLinkNote } from '#lib/mapLink.js';
	import { SOURCE_SHORT, coBisUrl, abcEatsUrl, DOB_NOW_PORTAL, GRADE_LABEL, fmtStamp, SW_KIND, sameStreetLabel, swName, SLA_SOURCES, boundariesUrl, statusLabel } from '#lib/format.js';
	import { liquorKinds, SLA_QA, LAW_105 } from '#lib/liquorKind.js';
	import { licenseGroups, nearbyRows, nearbyFt, toFt } from '#lib/addressGroups.js';
	import LicenseRow from '#lib/LicenseRow.svelte';
	import SlaLicenseNote from '#lib/SlaLicenseNote.svelte';
	import DistanceNote from '#lib/DistanceNote.svelte';
	import CountTable311 from '#lib/CountTable311.svelte';
	import Complaints311Table from '#lib/Complaints311Table.svelte';
	import { districtLine, joinAnd } from '#lib/districtLine.js';

	// The body of the one address page (#84). The page (+page.svelte) fetches the address's data
	// in the browser and passes it in; this component only renders it. The order is by place (#148):
	// quick answers, at this address, around this address, then how to read the page.
	/**
	 * @type {{
	 *   a: any, manifest: any, sw: any, district: {label: string}, slug: string,
	 *   near: {q: string, m: string} | null
	 * }}
	 */
	let { a, manifest, sw, district, slug, near: nearNote } = $props();
	const m = $derived(manifest);
	const here = $derived(licenseGroups(a.records));
	const around = $derived(nearbyRows(a.nearby));
	const ft = $derived(nearbyFt(m));
	const slaKeys = $derived(SLA_SOURCES.filter((k) => a.records.some((/** @type {any} */ r) => r.source === k)));
	const pt = $derived(a.point ?? {});
	const measured = $derived(pt.measured !== false);
	// Schools and houses of worship (#60)
	const near = $derived(a.sw?.near ?? []);
	const liq = $derived(a.sw?.liq ?? { premises: 0, licenses: 0, rows: [] });
	const cann = $derived(a.cannabis_sw ?? null);
	const nearCounts = $derived(
		[['school', 'school', 'schools'], ['worship', 'house of worship', 'houses of worship'], ['religious', 'other religious property', 'other religious properties']]
			.map(([k, one, many]) => [near.filter((/** @type {any} */ f) => f.kind === k).length, one, many])
			.filter(([n]) => n)
			.map(([n, one, many]) => `${n} ${n === 1 ? one : many}`)
	);
	const kinds = $derived(liquorKinds(a.records));
	const KIND_IS = {
		yes: "The State's 200-foot rule is about this kind of license:",
		no: "The State's 200-foot rule is not about this kind of license:",
		unsure: "SLAM can't tell if the State's 200-foot rule is about this kind of license:"
	};	const names = (/** @type {any[]} */ rs) => [...new Set(rs.map((r) => r.name))].join(', ');
	const received = $derived([...new Set(here.waiting.map((/** @type {any} */ r) => r.date).filter(Boolean))].join(', '));
	const licenses = (/** @type {number} */ n, kind = 'license') => `${n} ${kind}${n === 1 ? '' : 's'}`;
	const rests = $derived(a.restaurants ?? []);
	const pastGrades = $derived(rests.reduce((/** @type {number} */ n, /** @type {any} */ r) => n + r.history.length, 0));
	const cos = $derived(a.co?.records ?? []);
	const coUrl = $derived(coBisUrl(a.co?.bin));
	const c311Start = $derived(m.complaints_311.start);
	// Every dataset this page is drawn from, including the ones that found nothing here.
	const PAGE_SOURCES = ['liquor_pending', 'liquor_active', 'liquor_inactive', 'cannabis_retail', 'cannabis_license', 'dining_out', 'complaints_311', 'restaurant_inspections', 'co_dobnow', 'schools', 'worship'];
	const PUBLISHER = /** @type {Record<string, string>} */ ({
		liquor_pending: 'NYS Liquor Authority', liquor_active: 'NYS Liquor Authority', liquor_inactive: 'NYS Liquor Authority',
		cannabis_retail: 'NYS Office of Cannabis Management', cannabis_license: 'NYS Office of Cannabis Management',
		dining_out: 'NYC Department of Transportation', complaints_311: 'NYC 311',
		restaurant_inspections: 'NYC Health Department', co_dobnow: 'NYC Department of Buildings',
		schools: 'NYC Department of City Planning', worship: 'NYC Department of City Planning'
	});
	// "See on map" (#118): the district map at this address, with the rings that fit its records.
	const mapHref = $derived(mapLinkFor(a, Object.keys(m.districts), (d) => resolve('/[district]/map', { district: d })));
	const mapState = $derived(mapLinkState(a));
	const mapNote = $derived(mapLinkNote(mapState.groups, mapState.on));
	// On a district line (#88): listed in every district on the line that SLAM covers.
	const line = $derived(districtLine(a, m.districts));
	const lineFt = $derived(m.district_lines?.boundary_ft);
	const glossaryLine = resolve('/glossary', {}) + '#on-a-line';

	// Paper has no folds: open every one to print, then put them back.
	/** @type {HTMLDetailsElement[]} */
	let unfolded = [];
	function unfold() {
		unfolded = [...document.querySelectorAll('main details')].filter((d) => d instanceof HTMLDetailsElement && !d.open).map((d) => /** @type {HTMLDetailsElement} */ (d));
		for (const d of unfolded) d.open = true;
	}
	function refold() {
		for (const d of unfolded) d.open = false;
	}
	/** A link to a folded part opens it. @param {string} id */
	const openFold = (id) => () => document.getElementById(id)?.closest('details')?.setAttribute('open', '');
</script>

<svelte:window onbeforeprint={unfold} onafterprint={refold} />

{#snippet none(/** @type {string} */ text)}
	<p class="none">{measured ? text : 'Not measured for this address (see the note at the top).'}</p>
{/snippet}

<!-- The first rows, then the rest behind one fold. -->
{#snippet cut(/** @type {any[]} */ rows, /** @type {import('svelte').Snippet<[any]>} */ row, /** @type {string} */ what)}
	{@const first = rows.length > 6 ? 5 : rows.length}
	<ul class="rows">{#each rows.slice(0, first) as r, i (i)}{@render row(r)}{/each}</ul>
	{#if rows.length > first}
		<details><summary>Show {rows.length - first} more {what}</summary>
			<ul class="rows">{#each rows.slice(first) as r, i (i)}{@render row(r)}{/each}</ul></details>
	{/if}
{/snippet}

{#snippet facility(/** @type {any} */ f)}
	<li><b>{swName(f)}</b><span class="r">about {f.ft} ft</span>
		<div class="d">
			<div>{SW_KIND[f.kind]}{#if f.type}: {f.type}{/if}{#if f.name && f.street} · {f.street}{/if} · {sameStreetLabel(f.same_street)}</div>
			{#if f.note}<div>Note: {f.note}</div>{/if}
		</div></li>
{/snippet}

{#snippet place(/** @type {string} */ id, /** @type {string} */ street)}{#if id}<a href={addressHref(id)}>{street}</a>{:else}{street}{/if}{/snippet}

{#snippet liquorRow(/** @type {any} */ r)}
	<li><b>{r.name}</b><span class="r">about {r.ft} ft</span>
		<div class="d">{sw.on_premises_classes[r.code] ?? ''} (class {r.code}) · {@render place(r.aid, r.street)}</div></li>
{/snippet}

{#snippet otherRow(/** @type {any} */ r)}
	<li><b>{r.name}</b><span class="r">about {r.ft} ft</span>
		<div class="d">{SOURCE_SHORT[r.source]}: {r.what}{r.n > 1 ? ` (${r.n} of these)` : ''}{r.status ? ` · ${statusLabel(r)}` : ''} · {@render place(r.id, r.street)}</div></li>
{/snippet}

{#snippet coRow(/** @type {any} */ c)}
	<li><b>{c.filing_type}</b><span class="r">Issued <span class="nowrap">{c.issued}</span></span>
		<div class="d">{c.job_type} · Application number <code>{c.application}</code> · CO record number <code>{c.number}</code> · Filing sequence <code>{c.job}</code></div></li>
{/snippet}

<p class="no-print">
	<a href={resolve('/[district]', { district: slug })}>{district.label}</a> ·
	<a href={resolve('/[district]/map', { district: slug })}>Map</a>
</p>

<h1>{a.street}</h1>
<p class="muted">{a.city} {a.zip} · {district.label} · {#if a.co?.bin}Building (BIN) <code>{a.co.bin}</code>{:else}No BIN found{/if}</p>
{#if mapHref}
	<p class="no-print see-on-map"><a href={mapHref}>See {a.street} on the map</a>
		<span class="muted">({mapNote})</span></p>
{/if}
{#if boundariesUrl(a.lon, a.lat)}
	<p class="no-print"><a href={boundariesUrl(a.lon, a.lat)}>See every district this address is in on Boundaries Map</a>
		<span class="muted">(BetaNYC's map of NYC's political and administrative districts)</span></p>
{/if}
{#if nearNote}
	<p class="note" role="status">You searched for {nearNote.q}. There is no page for that building, so this is the
		nearest address page on file, about {toFt(Number(nearNote.m))} ft away.</p>
{/if}
{#if a.listed_as?.length > 1}
	<p class="muted">The sources list this building as: {a.listed_as.join('; ')}.</p>
{/if}
{#if line}
	<p class="note" role="note"><strong>{line.note}.</strong> The City's address point for this building is
		within {lineFt} feet of the line, so SLAM lists it in each of those districts{#if line.notBuilt.length}.
		{joinAnd(line.notBuilt)} {line.notBuilt.length > 1 ? 'are' : 'is'} not in this prototype yet, so for now it is listed only in{:else}:{/if}
		{#each line.listed as d, i (d.slug)}{#if i > 0}{i === line.listed.length - 1 ? ' and ' : ', '}{/if}<a href={resolve('/[district]', { district: d.slug })}>{d.label}</a>{/each}.
		Distances are measured from the City's address point. <a href={glossaryLine}>What this means</a></p>
{:else if pt.outside_districts && !pt.measured}
	<p class="note" role="note">The City's address point for this building is outside every
		district SLAM covers so far, and outside the area it pulls data for. The licensing records place it in
		{district.label}, so it is listed here as published, but SLAM does not show what is around it: those
		sections are left empty on purpose.</p>
{:else if pt.outside_districts}
	<p class="note" role="note">The City's address point for this building is just outside
		{district.label}, across the district line. The licensing records place it inside, so it is listed
		here as published. Distances are measured from the City's address point.</p>
{/if}

<section aria-labelledby="quick-h">
	<h2 id="quick-h">Quick answers</h2>
	<dl class="glance">
		<div><dt>Waiting for a decision</dt>
			<dd>{#if here.waiting.length}{names(here.waiting)}{#if received}{' '}<span>(received {received})</span>{/if}{:else}None in the State's data{/if}</dd></div>
		<div><dt>Licensed here now</dt>
			<dd>{#if here.now.length}{names(here.now)}{:else}None{/if}</dd></div>
		<div><dt>Schools and houses of worship within about {sw.list_ft} ft</dt>
			<dd>{#if !measured}Not measured{:else if near.length}{joinAnd(nearCounts)}{:else}None in the data{/if}</dd></div>
		<div><dt>Other places that serve liquor within about {sw.liquor_count_ft} ft</dt>
			<dd>{#if !measured}Not measured{:else if liq.licenses}{liq.premises} address{liq.premises === 1 ? '' : 'es'} <span>({licenses(liq.licenses)})</span>{:else}None in the data{/if}</dd></div>
		<div><dt>311 complaints here since {c311Start.slice(0, 4)}</dt>
			<dd>{a.c311.n || 'None matched'}</dd></div>
	</dl>
</section>

<h2 id="here">At this address</h2>

<h3 id="waiting">Waiting for a decision ({here.waiting.length})</h3>
{#if here.waiting.length}
	<ul class="rows">{#each here.waiting as r, i (r.source + r.rid + i)}<LicenseRow {r} manifest={m} />{/each}</ul>
{:else}<p class="none">No applications in the State's data.</p>{/if}

<h3 id="now">Licensed now ({here.now.length})</h3>
{#if here.now.length}
	<ul class="rows">{#each here.now as r, i (r.source + r.rid + i)}<LicenseRow {r} manifest={m} />{/each}</ul>
{:else}<p class="none">No active liquor, cannabis or outdoor dining licenses in the data.</p>{/if}

<h3 id="before">Licensed before ({here.before.length})</h3>
{#if here.before.length}
	<details><summary>Show {licenses(here.before.length, 'old license')}</summary>
		<ul class="rows">{#each here.before as r, i (r.source + r.rid + i)}<LicenseRow {r} manifest={m} />{/each}</ul></details>
{:else}<p class="none">No old licenses in the data.</p>{/if}

<h3 id="c311">311 complaints ({a.c311.n})</h3>
{#if a.c311.n}
	<CountTable311 rows={a.c311.by_type_year} years={a.c311.years} through={a.c311.through} caption="311 complaints at this address, by type and year" />
	<details><summary>Show the {a.c311.recent.length} newest</summary>
		<Complaints311Table rows={a.c311.recent} caption="Most recent at this address" /></details>
{:else}<p class="none">None matched to this address.</p>{/if}

<h3 id="health">Health inspections ({rests.length})</h3>
{#if rests.length}
	<ul class="rows">
		{#each rests as r (r.camis)}
			<li><b>{r.dba}</b>
				<span class="r">{#if r.not_inspected}Not yet inspected{:else if r.latest}{r.latest.grade.length === 1 && 'ABC'.includes(r.latest.grade) ? 'Grade ' : ''}{GRADE_LABEL[r.latest.grade] ?? r.latest.grade}{#if r.latest.grade_date}{', '}<span class="nowrap">{r.latest.grade_date}</span>{/if}{:else}No grade yet{/if}</span>
				<div class="d">
					<div>{r.street} {r.zip} · Health Department record (CAMIS) <code>{r.camis}</code>{#if r.placed === 'point'} · placed on this page by location, about {toFt(r.m)} ft away{/if}</div>
					<div>{#if r.not_inspected}The Health Department lists this restaurant with no inspection yet.{:else}Last inspected {r.last_inspected}{#if !r.latest} ({r.n_inspections} inspection{r.n_inspections === 1 ? '' : 's'}, none graded){/if}.{/if}</div>
					{#if abcEatsUrl(r.camis)}<div class="links"><a href={abcEatsUrl(r.camis)}>{r.dba} on ABC Eats (Health Department)</a></div>{/if}
				</div></li>
		{/each}
	</ul>
	{#if pastGrades}
		<details><summary>Show all {pastGrades} graded inspection{pastGrades === 1 ? '' : 's'}</summary>
			<ul class="rows">
				{#each rests as r (r.camis)}{#each r.history as h (h.date + h.type)}
					<li><b>{r.dba}</b><span class="r">{GRADE_LABEL[h.grade] ?? h.grade}, <span class="nowrap">{h.grade_date}</span></span>
						<div class="d">Inspected {h.date} · Score {h.score} (lower is better) · {h.type}</div></li>
				{/each}{/each}
			</ul></details>
	{/if}
{:else}<p class="none">No restaurants matched to this address.</p>{/if}

<h3 id="co">Certificates of occupancy ({cos.length})</h3>
{#if a.co?.bin && coUrl}
	{#if cos.length}
		<ul class="rows">{@render coRow(cos[0])}</ul>
		{#if cos.length > 1}
			<details><summary>Show {cos.length - 1} older</summary>
				<ul class="rows">{#each cos.slice(1) as c (c.application + c.number)}{@render coRow(c)}{/each}</ul></details>
		{/if}
	{:else}<p class="none">None in the City's newer system, DOB NOW.</p>{/if}
	<p class="small">Older ones: <a href={coUrl}>certificates of occupancy for BIN {a.co.bin} (DOB BIS)</a>.
		Newer ones: search BIN {a.co.bin} in the <a href={DOB_NOW_PORTAL}>DOB NOW public portal</a>.{#if a.co.bin_source === 'dohmh'}
		This address has no BIN of its own here; this one comes from the Health Department's record for a restaurant at the same street address.{/if}</p>
{:else}
	<p class="none"><strong>No BIN found.</strong> This address could not be matched to one building, so there is no
		certificate of occupancy link. You can search by address in <a href="https://a810-bisweb.nyc.gov/bisweb/bispi00.jsp">DOB BIS</a>
		or the <a href={DOB_NOW_PORTAL}>DOB NOW public portal</a>.</p>
{/if}

<h2 id="around">Around this address</h2>
<p class="small">Every distance is a straight line in feet between building points, not door to door, so it is approximate.
	<a href="#measure" onclick={openFold('measure')}>How SLAM measures</a></p>
{#each a.near_unbuilt ?? [] as d (d.label)}
	<p class="small">Part of the {ft} ft around here is in {d.label}, which SLAM does not cover yet.
		{#if d.all_licenses}Liquor and cannabis licenses there are listed below. Outdoor dining and 311 complaints there are left out.
		{:else}Active liquor licenses there are listed below. Pending and old liquor licenses, cannabis licenses, outdoor dining and 311 complaints there are left out.{/if}</p>
{/each}

<h3 id="sw">Schools and houses of worship, within about {sw.list_ft} ft ({near.length})</h3>
{#if near.length}<ul class="rows">{#each near as f, i (i)}{@render facility(f)}{/each}</ul>{:else}{@render none('None in the data.')}{/if}
{#if kinds.length}
	<p id="sw-kind" class="small">
		{#each kinds as k (k.what)}{KIND_IS[k.is]} {k.names.join(', ')} ({k.what}).{' '}{/each}That is about the kind of license, not this address.
		SLAM does not decide if the rule applies. <a href="#rules" onclick={openFold('rules')}>The rules</a></p>
{/if}

{#if cann && sw.cannabis}
	<h3 id="sw-cannabis">For the cannabis records here: schools within about {sw.cannabis.school_ft} ft, houses of worship within about {sw.cannabis.worship_ft} ft ({cann.length})</h3>
	{#if cann.length}<ul class="rows">{#each cann as f, i (i)}{@render facility(f)}{/each}</ul>{:else}{@render none('None in the data.')}{/if}
{/if}

<h3 id="sw-liq">Places that serve liquor, within about {sw.liquor_count_ft} ft ({licenses(liq.licenses)})</h3>
{#if liq.licenses}
	<div id="sw-liq-list">{@render cut(liq.rows, liquorRow, 'licenses')}</div>
{:else}{@render none('None in the data.')}{/if}

<h3 id="nearby">Other licenses, within about {ft} ft ({around.live.length})</h3>
{#if a.nearby.length}
	<p class="small">Everything else licensed or waiting nearby, like stores, wine and beer places, outdoor dining and cannabis.</p>
{/if}
{#if around.live.length}{@render cut(around.live, otherRow, 'licenses')}{:else}{@render none('None in the data.')}{/if}
{#if around.old.length}
	<details><summary>Show {licenses(around.old.length, 'old license')} nearby</summary>
		<ul class="rows">{#each around.old as r, i (i)}{@render otherRow(r)}{/each}</ul></details>
{/if}

<h3 id="c311-near">311 complaints, within about {ft} ft ({a.c311_near.n})</h3>
{#if a.c311_near.n}
	<ul class="types">{#each a.c311_near.by_type as t (t.type)}<li>{t.type}: <b>{t.n}</b></li>{/each}</ul>
	<p class="small">Since {c311Start}, not counting the ones at this address.</p>
{:else}{@render none('None matched.')}{/if}

<h2 id="how">How to read this page</h2>
<details><summary>The rules behind these distances</summary>
	<div id="rules" class="in">
		<p><a href={sw.rule.url}>{sw.rule.law}</a> sets a 200-foot rule about schools and places of worship and a
			500-foot rule about three or more existing on-premises licensed premises, measured entrance to entrance.
			<a href={LAW_105}>§105(3)(a)</a> sets the same 200-foot rule for liquor and wine stores.</p>
		{#if cann && sw.cannabis}<p><a href={sw.cannabis.rule.url}>{sw.cannabis.rule.law}</a> uses different distances for cannabis
			dispensaries: about {sw.cannabis.school_ft} ft from a building containing a school, and about
			{sw.cannabis.worship_ft} ft from a building used only as a house of worship, both on the same street, also entrance to entrance.</p>{/if}
		<p>The 200-foot rule is about <a href={sw.rule.url}>places that serve liquor</a> and <a href={LAW_105}>liquor and wine stores</a>.
			<a href={SLA_QA}>SLA says</a> it is not about grocery stores or places with only wine or beer. SLAM sorts the
			active licenses and pending applications here by SLA's license class.</p>
		<p><strong>This page does not decide whether a rule applies.</strong> The State Liquor Authority (liquor)
			or the Cannabis Control Board (cannabis) makes that decision.
			<a href={resolve('/rules', {})}>The law's text, how SLAM measures, and the sources</a></p>
	</div></details>
<details><summary>How SLAM measures</summary>
	<div id="measure" class="in">
		<DistanceNote />
		<p>{#if pt.source === 'geosearch'}This page's point is the City's address point for the building, from the City's own address
			file.{#if pt.matched_by === 'pad-nearest'} This house number is not in the City's address file, so the point is the City's point for the nearest listed number on the same side of the street.{/if}{:else}This page's point is the
			average of its records' own points, because the City's address file did not match this address.{/if}
			Schools and houses of worship are measured the same way.</p>
		<p>"Other religious property" is a tax lot in PLUTO building class M2, M3, M4 or M9 (mission house, parsonage or
			rectory, convent, miscellaneous). PLUTO does not say it is a place of worship.</p>
		<p>"Places that serve liquor" are other addresses with an active on-premises liquor license. Licenses at this address
			are not counted. Licenses across a district line are.</p>
	</div></details>
<details><summary>What the records leave out</summary>
	<div id="left-out" class="in">
		<p><strong>Liquor.</strong> The State does not publish a place's hours or method of operation in its open data.</p>
		<p><strong>311.</strong> A complaint is a report made to 311, not a finding. SLAM counts complaints at bar, club and
			restaurant location types, plus outdoor dining complaints, created on or after {c311Start}.
			"At this address" means the complaint's street address and ZIP are this page's. A complaint logged at an intersection,
			or with a different spelling, is not matched; it still counts as nearby if its point is within about {ft} ft.</p>
		<p><strong>Health inspections.</strong> The data covers inspections up to three years before each restaurant's latest one,
			for restaurants that are active now. The grade list has only inspections that gave a grade (A, B, C or grade pending).
			A restaurant is on this page when its BIN matches this page's, or, without a match, when it is the closest page within about
			{toFt(m.address_geocode.nearest_page_m)} ft that lists the restaurant's own street address.</p>
		<p><strong>Certificates of occupancy.</strong> BIS lists the ones issued before DOB NOW; ones requested on or after March 1, 2021
			are in DOB NOW. "Application number" is the dataset's <code>application_number</code>, which the portal describes as the CO number.
			"CO record number" is <code>c_of_o_number</code>, which the portal does not describe. "Filing sequence" is <code>job_filing_name</code>.
			One building can have several rows: a renewal or a later filing is its own row.</p>
	</div></details>
{#if slaKeys.length}
	<details><summary>What the liquor license fields and links mean</summary>
		<div id="license-fields" class="in"><SlaLicenseNote manifest={m} keys={slaKeys} /></div></details>
{/if}
<details><summary>Where the data comes from</summary>
	<div id="sources" class="in">
		<ul>
			{#each PAGE_SOURCES.filter((k) => m.sources[k]) as k (k)}
				<li>{PUBLISHER[k]}: <a href={m.sources[k].url}>{m.sources[k].name}</a> ({m.sources[k].domain}), data last updated {fmtStamp(m.sources[k].rowsUpdatedAtIso)}</li>
			{/each}
		</ul>
		<p><strong>BetaNYC modified this data.</strong> SLAM matched the records to addresses with the City's address file, grouped them,
			counted them and measured the distances.</p>
		<p>Look it up at the source: <a href="https://lamp.sla.ny.gov/">NYS Liquor Authority, LAMP (license lookup)</a> ·
			<a href="https://www.diningoutnyc.info/">NYC DOT, Dining Out NYC</a></p>
	</div></details>

<p class="no-print"><button class="btn secondary" type="button" onclick={() => window.print()}>Print this page</button></p>

<style>
	h2 { font-size: 1.3rem; margin: 2rem 0 0.25rem; padding-top: 0.6rem; border-top: 3px solid var(--blue); }
	h3 { font-size: 1.05rem; margin: 1.35rem 0 0.35rem; }
	#quick-h { border: 0; margin-top: 1rem; }
	.glance { background: var(--bg-soft); margin: 0; padding: 0.25rem 1rem; }
	.glance div { display: grid; grid-template-columns: 16rem minmax(0, 1fr); gap: 0.1rem 1rem; padding: 0.5rem 0; border-bottom: 1px solid var(--line); }
	.glance div:last-child { border: 0; }
	.glance dt { font-size: 0.9rem; }
	.glance dd { margin: 0; font-weight: 600; overflow-wrap: anywhere; }
	.glance dd span { font-weight: 400; }
	.none { margin: 0.3rem 0; }
	.small { font-size: 0.9rem; margin: 0.4rem 0; }
	.types { margin: 0.3rem 0; padding-left: 1.1rem; }
	details { border-bottom: 1px solid var(--line); }
	summary { cursor: pointer; color: var(--blue-dark); padding: 0.7rem 0; min-height: 44px; }
	.in { padding: 0 0 0.75rem 1rem; font-size: 0.95rem; }
	@media (max-width: 36rem) { .glance div { grid-template-columns: 1fr; } }
</style>
