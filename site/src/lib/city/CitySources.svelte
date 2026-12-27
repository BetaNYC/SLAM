<script>
	// Where the city map's numbers come from, for both the List and "About this map".
	import { fmtStamp } from '#lib/format.js';

	/** @type {{manifest: any, basemapLine: string}} */
	let { manifest, basemapLine } = $props();
</script>

<p>
	SLAM shows liquor licenses, cannabis licenses, outdoor dining and street events from City and State
	open data, updated <time datetime={manifest.data_fetched}>{fmtStamp(manifest.data_fetched)}</time>.
</p>
<p>
	Liquor: State Liquor Authority (<a href={manifest.sources.liquor_pending.url}>pending</a>,
	<a href={manifest.sources.liquor_active.url}>active</a>). Cannabis: Office of Cannabis Management
	(<a href={manifest.sources.cannabis_retail.url}>dealers</a>, <a href={manifest.sources.cannabis_license.url}>licenses</a>).
	<a href={manifest.sources.dining_out.url}>Dining Out NYC</a> and <a href={manifest.sources.street_events.url}>permitted events</a>:
	NYC Open Data. Neighborhood names: Department of City Planning's
	<a href="https://data.cityofnewyork.us/d/xn3r-zk6y">Community District Tabulation Areas</a>, which are
	close to, but not always the same as, each district.
</p>
<p>
	BetaNYC modified this data: records are sorted into districts and counted. An address near a
	district line counts in both districts, so do not add districts together. Facts only. SLAM does not
	make legal determinations, and it is not an official City or State record. Made by
	<a href="https://beta.nyc/">BetaNYC</a>.
</p>
<p>{basemapLine} Address search: the City's <a href="https://geosearch.planninglabs.nyc/">GeoSearch</a>; what you type is sent there.</p>
