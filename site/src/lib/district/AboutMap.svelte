<script>
	// "About this map": how to read it, where each layer comes from, and what SLAM does not do.
	import { fmtStamp } from '#lib/format.js';
	import { RING_COLOR_NOTE, RING_LIST_NOTE, RING_NO_LIQUOR_500, RING_SHARED_LINE } from '#lib/rings.js';

	/** `basemapLine`: where the streets come from. @type {{manifest: any, bufferFt: number, basemapLine: string}} */
	let { manifest, bufferFt, basemapLine } = $props();
</script>

<details class="about">
	<summary>About this map</summary>
	<p>
		Tap anything on the map to see its details, with a link to its address page. The web address keeps
		your view, layers, dates and open card, so Back returns you here and you can share it. Your layer
		choices are also remembered in this browser. "Reset to default" forgets them.
	</p>
	<p>
		In 3D, each spot's 311 complaints stand up in a column, one disk for each complaint, with no limit.
		The disks are sorted by kind. A 311 complaint is a report made to 311, not a finding.
	</p>
	<p>
		Liquor layers are blue, violet and gray (pending applications are open circles), cannabis layers are
		green, outdoor dining is raspberry, and 311 complaints are orange, red, brown and gray-green. Schools
		are dark gray, houses of worship light purple and other religious property tan. {RING_COLOR_NOTE} A ring
		both laws share is {RING_SHARED_LINE}.
	</p>
	<p>
		Schools come from the City's Facilities Database. Houses of worship are PLUTO tax lots in building
		class M1; other religious property is class M2, M3, M4 or M9, and has no ring. The map also shows those
		just outside the line, within about {bufferFt} feet; the counts are for inside it.
		{RING_NO_LIQUOR_500} {RING_LIST_NOTE}
	</p>
	<p>
		Street events have no spot in the City's data, so they are only on the List. An address near a
		district line is in both districts, so do not add districts together.
	</p>
	<p>
		SLAM's files for this district, updated <time datetime={manifest.data_fetched}>{fmtStamp(manifest.data_fetched)}</time>, from:
		{#each ['liquor_active', 'liquor_pending', 'liquor_inactive', 'cannabis_retail', 'cannabis_license', 'dining_out', 'complaints_311', 'schools', 'worship'] as k, i (k)}{i ? '; ' : ''}<a href={manifest.sources[k].url}>{manifest.sources[k].name}</a>{/each}.
		BetaNYC modified this data: records are placed on the map, sorted into districts and grouped. Facts
		only: SLAM does not make legal determinations, and it is not an official City or State record.
	</p>
	<p>{basemapLine} Address search: the City's <a href="https://geosearch.planninglabs.nyc/">GeoSearch</a>; what you type is sent there.</p>
</details>
