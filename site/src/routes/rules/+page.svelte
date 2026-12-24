<script>
	import { fmtStamp } from '#lib/format.js';
	import DistanceNote from '#lib/DistanceNote.svelte';
	import { LAW_105, SLA_QA } from '#lib/liquorKind.js';

	/** @type {{data: any}} */
	let { data } = $props();
	const rule = $derived(data.rules);
	const crule = $derived(data.cannabis_rules);
	const m = $derived(data.manifest);
	// One entry per county; SLA spells Queens two ways ('Queens', 'QUEENS').
	const counties = $derived(
		data.license_counties.filter(
			(/** @type {string} */ c, /** @type {number} */ i, /** @type {string[]} */ all) =>
				all.findIndex((x) => x.toLowerCase() === c.toLowerCase()) === i
		)
	);
	/** @param {Record<string, string>} o */
	const classList = (o) => Object.entries(o).map(([c, l]) => `${c} (${l})`).join(', ');
</script>

<svelte:head><title>Distance rules for schools, places of worship and licenses — SLAM v2 prototype</title></svelte:head>

<h1>Schools, places of worship and the 200- and 500-foot rules</h1>

<section class="rule" aria-labelledby="law-h">
	<h2 id="law-h">What the law says</h2>
	<p><a href={rule.url}>{rule.law}</a> says, in part:</p>
	<blockquote>
		<p>“{rule.lead}</p>
		<p>(a) {rule.a} or</p>
		<p>(b) {rule.b};</p>
		<p>(c) {rule.c} …”</p>
	</blockquote>
	<p class="muted">
		Text from nysenate.gov, revision dated {rule.revision}, read {rule.read}. Similar rules:
		{#each rule.related as r, i (r.url)}<a href={r.url}>{r.label}</a>{i < rule.related.length - 1 ? ', ' : '.'}{/each}
		SLA's own explanation: <a href={rule.sla_guide.url}>{rule.sla_guide.label}</a> ({rule.sla_guide.format}). It is
		guidance from SLA's Office of Counsel, not the law.
	</p>
	<p>
		<strong>Liquor and wine stores have the same 200-foot rule,</strong> in <a href={LAW_105}>§105(3)(a)</a>. The
		500-foot rule is only about places that serve liquor. <a href={SLA_QA}>SLA says</a> the 200-foot rule is not
		about grocery stores or places with only wine or beer.
	</p>
	<p>
		<strong>SLAM does not decide whether a rule applies.</strong> The law has exceptions, for
		example for premises licensed continuously since before the school or place of worship was
		there, and for some renewals.
		The State Liquor Authority makes that decision.
	</p>
</section>

<section class="rule" aria-labelledby="cannabis-h">
	<h2 id="cannabis-h">Cannabis dispensaries: a different law</h2>
	<p>
		Cannabis has its own State law. <a href={crule.url}>{crule.law}</a> says, for adult-use retail
		dispensaries:
	</p>
	<blockquote>
		<p>“(a) {crule.a}”</p>
		<p>“(b) {crule.b}”</p>
		<p>“(c) {crule.c}”</p>
		<p>“(f) {crule.f}”</p>
	</blockquote>
	<p class="muted">
		Text from the NYS Senate's Open Legislation service, version active {crule.revision}, read {crule.read}.
		Applicants must also notify the community board first: <a href={crule.notice.url}>{crule.notice.label}</a>.
	</p>
	<p>
		The differences from the liquor rule: about {data.cannabis_school_ft} ft for schools, not
		{data.list_ft}, and the building only has to contain a school. Address pages with a cannabis record
		list schools within about {data.cannabis_school_ft} ft and houses of worship within about
		{data.cannabis_worship_ft} ft. <strong>SLAM does not decide whether this rule applies.</strong> The
		Office of Cannabis Management recommends and the Cannabis Control Board decides.
	</p>
</section>

<h2 id="measure">How SLAM measures</h2>
<DistanceNote />
<p>
	The law measures between the centers of the nearest entrances. SLAM has no entrances. It measures a
	straight line between building points: the address page's point (the City's address point, from the
	City's own address file, when the address matched, otherwise the average of the records' own points), the school's
	point in the Facilities Database, the tax lot's point in PLUTO, and each license's point from SLA.
	Every distance is approximate, building point to building point.
</p>
<p>
	Address pages list schools, houses of worship and other religious property within about
	{data.list_ft} ft, and count other addresses with an active on-premises liquor license within about
	{data.liquor_count_ft} ft.
</p>
<ul>
	<li>
		<strong>Same street.</strong> "Same street" compares the street names written in the records, after
		removing floor, suite and unit text. A corner building fronts more than one street, and the records
		list only one address for each school or lot.
	</li>
	<li>
		<strong>Houses of worship</strong> are PLUTO tax lots in building class {classList(data.worship_classes)}.
		<strong>Other religious property</strong> is class {classList(data.religious_classes)}. PLUTO does not call
		those a place of worship. Class names from the {data.class_labels}. PLUTO has no names for these lots.
	</li>
	<li>
		<strong>Schools</strong> are the Facilities Database's K-12 schools (public, charter, non-public and
		special education). Some are listed at an office or mailing address; the address page says so where
		known.
	</li>
	<li>
		<strong>The license count</strong> uses active SLA licenses of type 1, classes 0340 to 0421 (on-premises
		liquor, from <a href={rule.sla_classes.url}>{rule.sla_classes.label}</a>, {rule.sla_classes.format}), in
		{counties.join(', ')} counties (SLA's spelling). It leaves out additional bars, wine- and beer-only licenses, and pending applications. "Active"
		is SLA's license status; it does not show that a place is operating.
	</li>
</ul>

<p class="muted">
	Sources: <a href={m.sources.schools.url}>{m.sources.schools.name}</a> (schools, data last updated
	{fmtStamp(m.sources.schools.rowsUpdatedAtIso)}); <a href={m.sources.worship.url}>{m.sources.worship.name}</a>
	(building classes M1 to M4 and M9, data last updated {fmtStamp(m.sources.worship.rowsUpdatedAtIso)});
	<a href={m.sources.liquor_active.url}>{m.sources.liquor_active.name}</a> (data last updated
	{fmtStamp(m.sources.liquor_active.rowsUpdatedAtIso)}).
</p>
