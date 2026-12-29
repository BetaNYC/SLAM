<script>
	import { asset, resolve } from '$app/paths';
	import { fmtDay } from '#lib/format.js';

	/** @type {{data: any}} */
	let { data } = $props();
	const m = $derived(data.manifest);
	const sla = $derived(m.sla_license);
	const c311 = $derived(m.complaints_311);
	const nAreas = $derived(Object.values(m.districts).filter((/** @type {any} */ d) => d.jia).length);
	const nDistricts = $derived(Object.values(m.districts).filter((/** @type {any} */ d) => !d.jia).length);

	/** Who publishes each dataset, as its own page says, and what SLAM uses it for. Keys match pipeline/slam_pipeline/sources.py. */
	/** @type {Record<string, [string, string]>} */
	const DATASETS = $derived({
		districts: ['Department of City Planning', 'District lines. A record is in a district when its point falls inside the line. An address whose City point is within ' + (m.district_lines?.boundary_ft ?? 100) + ' feet of a line is listed in both districts.'],
		liquor_pending: ['State Liquor Authority (SLA)', 'Liquor license applications SLA has received and not yet decided.'],
		liquor_active: ['State Liquor Authority (SLA)', 'Liquor licenses in effect now, with the dates and IDs SLA publishes for each. SLA publishes no hours or method of operation.'],
		liquor_inactive: ['State Liquor Authority (SLA)', 'Liquor licenses that have ended (shown on request).'],
		cannabis_retail: ['State Department of Taxation and Finance', "Registered adult-use cannabis retail dealers. When this list and the license itself give different addresses, SLAM uses the license's."],
		cannabis_license: ['Office of Cannabis Management', 'Cannabis licenses, and applicants that hold proximity protection for a proposed dispensary.'],
		dining_out: ['Department of Transportation', 'Restaurants with outdoor dining approved under Dining Out NYC.'],
		street_events: ['Office of Citywide Event Coordination and Management', 'Street fairs, block parties and other permitted events.'],
		complaints_311: ['311', '311 complaints at bars, clubs and restaurants, and outdoor dining complaints.'],
		restaurant_inspections: ['Department of Health and Mental Hygiene', 'Health inspection results and letter grades.'],
		co_dobnow: ['Department of Buildings (DOB)', 'Certificates of occupancy filed in DOB NOW.'],
		schools: ['Department of City Planning', 'Schools (K-12), for the 200-foot distance list.'],
		worship: ['Department of City Planning', 'Houses of worship and other religious property, for the 200-foot distance list.']
	});
	/** @type {Record<string, string>} */
	const PORTAL = { 'data.cityofnewyork.us': 'NYC Open Data' };

	/** The contents list: every section, and the parts of the long ones. @type {[string, string, [string, string][]?][]} */
	const TOC = [
		['data-h', 'Where the data comes from', [['open-data', 'Open data'], ['other-sources', 'Other sources']]],
		['measure-h', 'What we measure about visits'],
		['history-h', 'History', [
			['history-2018', '2018: Built with and for community boards'],
			['history-2019', '2019: Keeping up with the data'],
			['history-2020', '2020: A rebuild, and outdoor dining'],
			['history-2021', '2021–2023: Upkeep'],
			['history-blank', 'November 2026: The map goes blank'],
			['history-v2', 'November 2026: SLAM v2']
		]],
		['ai-h', 'How we used AI tools'],
		['tools-h', 'Open-source tools']
	];

	const GH = 'https://github.com/BetaNYC/SLAM';
	/** @param {number} n */
	const issue = (n) => `${GH}/issues/${n}`;
	/** @param {number} n */
	const pr = (n) => `${GH}/pull/${n}`;
</script>

<svelte:head><title>About — SLAM</title></svelte:head>

{#snippet up()}<p class="up no-print"><a href="#contents">↑ Back to “On this page”</a></p>{/snippet}

<h1>About SLAM</h1>
<p>
	Data last updated <time datetime={m.data_fetched}>{fmtDay(m.data_fetched)}</time>. 311 complaints
	cover {fmtDay(c311.start)} to {fmtDay(c311.through)}.
</p>
<p>
	SLAM, the Street License and Activity Map, shows what is licensed, pending and permitted around an
	address in a community district. It was built for community boards, to help them review liquor
	license applications. It began in 2018 as the SLA Mapper, named for the State Liquor Authority; the
	new name covers what it shows now.
</p>
<p>
	<!-- A full page load: that page runs without the SvelteKit client (whats-changed/+page.js). -->
	<a href={resolve('/whats-changed', {})} data-sveltekit-reload>What's changed</a>: new data, fixes and
	corrections, newest first.
</p>

<!-- The focus lands here from "Back to On this page", so the next Tab is the first link of the list. -->
<div class="contents" id="contents" tabindex="-1">
	<nav class="toc" aria-labelledby="toc-h">
		<h2 id="toc-h">On this page</h2>
		<ul>
			{#each TOC as [id, title, parts] (id)}
				<li>
					<a href={`#${id}`}>{title}</a>
					{#if parts}<ul>{#each parts as [pid, part] (pid)}<li><a href={`#${pid}`}>{part}</a></li>{/each}</ul>{/if}
				</li>
			{/each}
		</ul>
	</nav>
</div>

<section aria-labelledby="data-h">
	<h2 id="data-h">Where the data comes from</h2>
	<p>
		SLAM shows facts as the City and State publish them. It does not decide whether a law or rule
		applies. The <a href={resolve('/glossary', {})}>Glossary</a> has every term and how each number is
		counted.
	</p>
	<p>
		SLAM covers the City's {nDistricts} community districts and {nAreas} parks and airports that are in
		none of them, which City Planning calls
		<a href={resolve('/glossary', {}) + '#jia'}>Joint Interest Areas</a>. They are all on the
		<a href={resolve('/', {}) + '#list'}>List</a>.
	</p>

	<h3 id="open-data">Open data</h3>
	{#if Object.values(m.sources).some((s) => s.via)}
		<p>
			SLAM reads these through <a href="https://data.beta.nyc/group/slam">data.beta.nyc</a>, BetaNYC's data
			server, which copies them every night. BetaNYC modified the 311 copy: it adds district columns,
			which SLAM does not use, and leaves out one that repeats the map point.
		</p>
	{/if}
	<p>
		SLAM is rebuilt from this data every night, and each time it is published. Each dataset's own page
		shows when it last changed.
	</p>
	<!-- svelte-ignore a11y_no_redundant_roles -->
	<!-- On a phone each row is a block (app.css), and some browsers then forget it is a table: the roles say so. -->
	<table class="datasets" role="table">
		<caption>Datasets SLAM reads</caption>
		<thead role="rowgroup">
			<tr role="row"><th scope="col" role="columnheader">Dataset</th><th scope="col" role="columnheader">Publisher</th><th scope="col" role="columnheader">What SLAM uses it for</th></tr>
		</thead>
		<tbody role="rowgroup">
			{#each Object.entries(m.sources) as [key, s] (key)}
				<tr role="row">
					<th scope="row" role="rowheader"><a href={s.url}>{s.name}</a> <code>{s.id}</code></th>
					<td role="cell">{DATASETS[key]?.[0] ? `${DATASETS[key][0]}, on ` : ''}{PORTAL[s.domain] ?? s.domain}</td>
					<td role="cell">{DATASETS[key]?.[1] ?? ''}</td>
				</tr>
			{/each}
		</tbody>
	</table>

	<h3 id="other-sources">Other sources</h3>
	<ul>
		<li><a href={sla.classes.url}>{sla.classes.label}</a>, from SLA.</li>
		<li><a href={sla.lamp.url}>SLA LAMP</a>, linked from each liquor license.</li>
		<li><a href={sla.full_board.url}>{sla.full_board.label}</a> and <a href={sla.event_calendar.url}>{sla.event_calendar.label}</a>.</li>
		<li>The text of the 200- and 500-foot rules, from nysenate.gov: see <a href={resolve('/glossary', {}) + '#rules-h'}>Rules in the Glossary</a>.</li>
		<li>BetaNYC's <a href="https://boundaries.beta.nyc/">Boundaries Map</a>, linked from each address. It lists every district that contains the address's point.</li>
		<li>Address points and BINs: the City's own address file, the Property Address Directory, as prepared by NYC Planning Labs. SLAM's build matches addresses with it, and asks <a href="https://geosearch.planninglabs.nyc/">GeoSearch</a> only about those the file cannot match.</li>
		<li>Neighborhood names on the front page: the Department of City Planning's <a href="https://data.cityofnewyork.us/d/xn3r-zk6y">2020 Community District Tabulation Areas</a>, close to but not always the same as each district.</li>
		<li>The Health Department's <a href="https://a816-health.nyc.gov/ABCEatsRestaurants/">ABC Eats</a> and DOB's certificate of occupancy records, linked from restaurant pages.</li>
	</ul>
	{@render up()}
</section>

<section aria-labelledby="measure-h">
	<h2 id="measure-h">What we measure about visits</h2>
	<p>
		SLAM counts visits with <a href="https://www.goatcounter.com/">GoatCounter</a>, an open-source
		counter that sets no cookies. For each page you open, it sends:
	</p>
	<ul>
		<li>the page address, without anything after a <code>?</code> or <code>#</code>;</li>
		<li>the page title;</li>
		<li>the site you came from: only its name, not the page;</li>
		<li>your screen width.</li>
	</ul>
	<p>
		GoatCounter works out the country from your IP address and does not store the IP address.
	</p>
	<p>
		We look at these numbers only in total, to see whether SLAM is useful. More detail is in BetaNYC's
		<a href="https://www.beta.nyc/privacy-policy/">privacy policy</a>.
	</p>

	<h3>Addresses stay with you</h3>
	<p>
		Nothing you type is sent anywhere except address searches, which go to the City's GeoSearch
		service, and data problem reports, which go to BetaNYC. What you type is never sent to the
		visit counter or to an AI service.
	</p>
	<p>
		An address you look up on a district's map goes in the page's link, after the <code>#</code>, so
		you can share it. Anyone with the link can see that address.
	</p>
	<p>
		No address you look up is part of the visit count. Every address page is counted as the same page,
		<code>/address/</code>, with the title "Address", because the page's own title is the street. The
		code for the address and the map's position are never sent.
	</p>

	<h3>"Near me" stays with you</h3>
	<p>
		SLAM asks for your location only when you press "Near me", once each time. The page itself finds
		your district and counts what is close. SLAM never saves your location, puts it in the link, or
		sends it to BetaNYC or the visit counter.
	</p>
	<p>
		The page does load your district's files and the street map for the area on screen, so the servers
		they come from can tell roughly where the map is looking. Your phone or browser may use its own
		location service to find you.
	</p>
	{@render up()}
</section>

<section aria-labelledby="history-h">
	<h2 id="history-h">History</h2>
	<p>
		This history comes from SLAM's public <a href={GH}>GitHub repository</a>: its README, commits,
		issues and pull requests since 2018. Issue numbers link to the original discussion.
	</p>

	<h3 id="history-2018">2018: Built with and for community boards</h3>
	<p>
		Lindsay Poirier of BetaNYC made the first commit on June 29, 2018.
	</p>
	<p>
		A community board has up to 50 appointed volunteers. For every liquor license application, it
		gathers the license history, noise and underage drinking complaints, health inspections, the
		certificate of occupancy and sidewalk cafe information. These datasets share no common ID, so
		SLAM used location to bring them together.
	</p>
	<p>The first issues, filed that summer, asked for:</p>
	<ul>
		<li>a color-coded legend (<a href={issue(1)}>#1</a>);</li>
		<li>more liquor license filters (<a href={issue(2)}>#2</a>);</li>
		<li>a location search bar (<a href={issue(3)}>#3</a>);</li>
		<li>license types (<a href={issue(6)}>#6</a>);</li>
		<li>certificates of occupancy (<a href={issue(8)}>#8</a>);</li>
		<li>a mobile-friendly layout (<a href={issue(17)}>#17</a>).</li>
	</ul>
	<p>
		In November 2018, an issue asked for the shapes of schools and churches on the map
		(<a href={issue(22)}>#22</a>).
	</p>
	<p>
		On October 12, 2018, Lindsay Poirier presented "Helping District Offices Streamline License
		Reviews with SLAM" at CARTO's Spatial Data Science Conference. The talk described a tool built
		"using just very lightweight tools like Carto.js and Chart.js." Stacked noise complaints showed
		hotspots, and licenses expiring soon were colored differently.
	</p>

	<h3 id="history-2019">2019: Keeping up with the data</h3>
	<p>
		SLA changed its dataset's column names, and SLAM's queries were updated to match
		(<a href={pr(27)}>#27</a>, August 2019). New issues asked for a point on the map for a searched
		address (<a href={issue(28)}>#28</a>) and for political and administrative boundaries
		(<a href={issue(30)}>#30</a>).
	</p>

	<h3 id="history-2020">2020: A rebuild, and outdoor dining</h3>
	<p>
		Zhi Keng He rebuilt SLAM in Svelte (version 0.10e, <a href={pr(32)}>#32</a>, merged
		February 13, 2020). That month, community district and City Council district layers were added.
	</p>
	<p>
		In June and July 2020, SLAM added the City's Open Restaurants dataset and a layer of 311
		complaints about open restaurants: NYPD social distancing and face covering complaints, DCA
		sidewalk cafe complaints and DOT outdoor dining complaints.
	</p>

	<h3 id="history-2021">2021–2023: Upkeep</h3>
	<p>
		SLAM added links to SLA's LAMP map (October 2021). It was fixed after an SLA schema change and a
		change to the City's Geoclient service (January 2022), and moved to Vite and GeoSearch version 2
		(January 2023).
	</p>
	<p>Some ideas stayed open:</p>
	<ul>
		<li>where sidewalk cafes can and can't be (<a href={issue(23)}>#23</a>);</li>
		<li>addresses with large stacks of complaints (<a href={issue(29)}>#29</a>);</li>
		<li>a list of noisy locations (<a href={issue(31)}>#31</a>);</li>
		<li>a download of expired licenses (<a href={issue(34)}>#34</a>);</li>
		<li>an error message when one layer fails (<a href={issue(41)}>#41</a>);</li>
		<li>zoning districts and use groups (<a href={issue(46)}>#46</a>).</li>
	</ul>

	<h3 id="history-blank">November 2026: The map goes blank</h3>
	<p>
		By November 3, 2026, the first SLAM showed no data. BetaNYC's account with CARTO, the map
		service it ran on, was no longer available. The data requests failed and the street map showed "API KEY
		REQUIRED."
	</p>

	<h3 id="history-v2">November 2026: SLAM v2</h3>
	<p>
		SLAM v2 is a rebuild with no hosted database and no API keys in the browser
		(<a href={issue(56)}>#56</a>). A small program downloads the data, places each record in today's
		community district lines, and saves it as web pages and data files. It brings back what boards
		used in the first SLAM (<a href={issue(58)}>#58</a>).
	</p>
	<p>
		It is live at slam.beta.nyc. We tested it with six districts first, and it has covered the whole
		city since December 2026 (<a href={issue(92)}>#92</a>). We also settled how to list addresses
		on a district line (<a href={issue(88)}>#88</a>) and Joint Interest Areas
		(<a href={issue(87)}>#87</a>, <a href={issue(93)}>#93</a>).
	</p>
	{@render up()}
</section>

<section aria-labelledby="ai-h">
	<h2 id="ai-h">How we used AI tools</h2>
	<p>We are telling you this under <a href="https://beta.nyc/about/ai-policy">BetaNYC's AI policy</a>.</p>

	<h3>Writing code</h3>
	<p>
		BetaNYC staff built SLAM v2 with the help of Claude, an AI coding assistant made by Anthropic.
		BetaNYC staff set the goals, made the design decisions and decided what to merge. The AI tool
		drafted the code, tests and documentation, including this page.
	</p>
	<p>
		Changes were checked by automated tests and by a second, separate AI review. BetaNYC staff tested
		this version of SLAM (2.0) before it was published, and finished on December 27, 2026.
	</p>

	<h3>Learning from the first SLAM</h3>
	<p>
		To bring back what boards used, Claude read the first SLAM's code, README and GitHub issues.
	</p>
	<p>
		We transcribed the 2018 Spatial Data Science Conference talk, which is public on CARTO's YouTube
		channel, with Deepgram. Deepgram is an online speech-to-text service, so the talk's audio was sent
		to Deepgram. We also reviewed frames from that talk and from a 2020 BetaNYC "Open Data Journeys"
		training video. Claude summarized all of this into a list of features.
	</p>

	<h3>No AI on this site</h3>
	<p>
		Every record and count you see comes directly from open data, put together by ordinary code.
		Nothing here is generated, guessed or predicted by AI.
	</p>
	{@render up()}
</section>

<section aria-labelledby="tools-h">
	<h2 id="tools-h">Open-source tools</h2>
	<p>
		SLAM v2 is a folder of web pages and data files, hosted on GitHub Pages. The full code, and the
		record of how it changed, is public on <a href={`${GH}/tree/v2`}>GitHub</a>. It is built on:
	</p>
	<ul>
		<li><a href="https://duckdb.org/">DuckDB</a> (MIT);</li>
		<li><a href="https://svelte.dev/">Svelte and SvelteKit</a> (MIT);</li>
		<li><a href="https://maplibre.org/">MapLibre GL</a> (BSD-3-Clause);</li>
		<li>Python, for the data program, run with <a href="https://docs.astral.sh/uv/">uv</a>;</li>
		<li>the fonts <a href="https://github.com/itfoundry/Poppins">Poppins</a> (<a href={asset('/fonts/OFL-Poppins.txt')}>SIL Open Font License</a>) and <a href="https://github.com/googlefonts/roboto-classic">Roboto</a> (<a href={asset('/fonts/OFL-Roboto.txt')}>SIL Open Font License</a>), which load from SLAM itself.</li>
	</ul>
	<p>
		Street map: a <a href="https://docs.protomaps.com/">Protomaps</a> street map that BetaNYC hosts itself, the same
		one <a href="https://www.beta.nyc/boardstat/">BoardStat</a> uses, built from
		<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a> contributors data (Open Database License),
		with the Noto Sans fonts (SIL OFL 1.1). If it can't load, the map switches to
		<a href="https://openfreemap.org/">OpenFreeMap</a>, built from the same data. The street map is only a background:
		no number on SLAM comes from it.
	</p>
	{@render up()}
</section>

<style>
	/* The contents list and each section in a box, the same as on BoardStat's About. */
	.toc, section { margin: 1rem 0; padding: 1rem 1.25rem; border: 1px solid var(--line); border-radius: 6px; background: #fff; }
	section > h2 { margin-top: 0; }
	tbody th { font-weight: normal; }
	.datasets code { white-space: nowrap; }
	/* On a phone each dataset is a block: its name, who publishes it, what it is for. */
	@media (max-width: 47.99rem) {
		.datasets, .datasets :is(caption, tbody, tr, th, td) { display: block; }
		.datasets thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
		.datasets tr { padding: 0.75rem 0; border-bottom: 1px solid var(--line); }
		.datasets tbody :is(th, td) { padding: 0; border: 0; }
		.datasets td:last-child { margin-top: 0.25rem; }
	}
</style>
