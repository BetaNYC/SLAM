<script>
	// The front page (#152): a map of the whole city, one number and one shade per community district,
	// with the same numbers in a list. The map and list are two views of one page: the List tab is a
	// plain link to #list, so it works before the page's code loads, and without it.
	// Neither view ever adds districts together: an address near a line counts in both.
	// MapLibre GL JS 6.16 API used: Map, Marker, fitBounds, setPaintProperty, setFilter,
	// setLayerZoomRange, queryRenderedFeatures (https://maplibre.org/maplibre-gl-js/docs/API/).
	import { onMount, tick } from 'svelte';
	import { asset, resolve } from '$app/paths';
	import { replaceState } from '$app/navigation';
	import TopBar from '#lib/TopBar.svelte';
	import AddressSearch from '#lib/AddressSearch.svelte';
	import NearMe from '#lib/NearMe.svelte';
	import { cachedLoader } from '#lib/addressSearch.js';
	import { AIM, FINDING, NOT_KEPT, drawYou, roughWords, whereAmI } from '#lib/nearMe.js';
	import { fmtStamp } from '#lib/format.js';
	import { scrollRegion } from '#lib/scrollRegion.js';
	import { chooseBasemap, grayCityStyle, basemapSwitcher, carryOverlays, basemapNote, FALLBACK_STYLE_URL, LABEL_FONT } from '#lib/basemap.js';
	import { MEASURES, RAMP, PARK, PIN, shade, keyWords, areas, inBorough, middle, bounds } from '#lib/cityMap.js';
	import 'maplibre-gl/dist/maplibre-gl.css';
	import '#lib/fullmap.css';

	/** @type {{data: any}} */
	let { data } = $props();
	const m = $derived(data.manifest);
	const all = $derived(areas(m.districts));
	const by = $derived(Object.fromEntries(all.map((a) => [a.slug, a])));
	const boroughs = $derived([...new Set(all.map((a) => a.borough))]);
	const nDistricts = $derived(all.filter((a) => a.cb).length);
	const inBoro = (/** @type {string} */ b) => inBorough(all, b);
	const fmt = (/** @type {number} */ n) => n.toLocaleString('en-US');

	/** Which count shades the map: an index into MEASURES. */
	let k = $state(0);
	const measure = $derived(MEASURES[k]);
	/** @type {string | null} */
	let picked = $state(null);
	/** How the district was picked, if not by name: an address (`label`), or where someone is (`m`, `maybe`: #lib/nearMe.js Here).
	 * @typedef {{lon: number, lat: number, label?: string, href?: string, m?: number, maybe?: boolean}} Spot */
	/** @type {Spot | undefined} */
	let at = $state();
	const area = $derived(picked ? by[picked] : null);
	/** @type {number | null} */
	let sortBy = $state(null);
	const rows = $derived(sortBy === null ? boroughs.flatMap(inBoro) : all.toSorted((x, y) => y.n[/** @type {number} */ (sortBy)] - x.n[/** @type {number} */ (sortBy)]));

	let mounted = $state(false);
	let onList = $state(false);
	let panelOpen = $state(true);
	/** The search box floats on the map while the options panel is closed. Closed, it leaves a button. */
	let searchOpen = $state(true);
	let sheet = $state(false);
	let keyOpen = $state(true);
	let status = $state('Loading map…');
	let failed = $state(false);
	let basemapLine = $state('');
	const searchIn = $derived(!mounted ? '' : panelOpen && !sheet ? 'panel' : searchOpen && !panelOpen ? 'map' : '');

	/** @type {HTMLElement} */ let container;
	/** @type {HTMLElement | undefined} */ let card = $state();
	/** @type {HTMLElement | undefined} */ let floating = $state();
	/** @type {HTMLElement | undefined} */ let findButton = $state();
	/** @type {HTMLElement | undefined} */ let panel = $state();
	/** @type {HTMLElement | undefined} */ let openButton = $state();
	/** @type {any} */ let map;
	/** @type {any} */ let Marker;
	/** @type {any} */ let pin;
	/** @type {Record<string, any>} */ let shapes = {};
	let ready = false;
	/** What to focus again when the card closes. @type {Element | null} */
	let cameFrom = null;

	onMount(() => {
		let cancelled = false;
		const small = matchMedia('(max-width: 767px)');
		const roomy = matchMedia('(min-width: 768px) and (min-height: 600px)');
		const resized = () => (sheet = small.matches);
		resized();
		small.addEventListener('change', resized);
		panelOpen = roomy.matches;
		// On a very short screen the open search box would cover the city: it starts as a button.
		searchOpen = !matchMedia('(max-width: 767px) and (max-height: 575px)').matches;
		mounted = true;
		onList = location.hash === '#list';
		k = Math.max(0, MEASURES.findIndex((x) => x.key === new URLSearchParams(location.search).get('show')));
		const noMap = () => {
			failed = true;
			status = 'The map has not loaded. The List tab has the same numbers.';
		};
		const slow = setTimeout(() => !ready && noMap(), 20_000);
		draw(() => cancelled).catch((err) => {
			console.warn('SLAM map error:', err);
			noMap();
		});
		return () => {
			cancelled = true;
			ask++;
			clearTimeout(slow);
			small.removeEventListener('change', resized);
			map?.remove();
		};
	});

	/** @param {() => boolean} cancelled */
	async function draw(cancelled) {
		const [ml, { default: workerUrl }, geo, basemap] = await Promise.all([
			import('maplibre-gl'),
			import('maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'),
			fetch(asset(/** @type {any} */ ('city-shapes.json'))).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status} for the district shapes`)))),
			chooseBasemap()
		]);
		if (cancelled()) return;
		ml.setWorkerUrl(workerUrl);
		Marker = ml.Marker;
		shapes = Object.fromEntries(geo.features.map((/** @type {any} */ f) => [f.properties.slug, f.geometry]));
		basemapLine = basemapNote(basemap.kind);
		map = new ml.Map({ container, style: basemap.kind === 'city' ? grayCityStyle(basemap.style) : basemap.style, bounds: bounds(Object.values(shapes)), fitBoundsOptions: { padding: room() }, minZoom: 8, maxPitch: 0, dragRotate: false, attributionControl: false });
		map.touchZoomRotate.disableRotation();
		map.addControl(new ml.AttributionControl({ customAttribution: [], compact: false }), 'bottom-left');
		// The City basemap can fail after start-up: swap once to OpenFreeMap, keeping our layers (#lib/basemap.js).
		/** @type {string[]} */
		let base = typeof basemap.style === 'object' ? Object.keys(basemap.style.sources) : [];
		const switcher = basemapSwitcher(basemap.kind, () => {
			map.setStyle(FALLBACK_STYLE_URL, { diff: false, transformStyle: carryOverlays(base, LABEL_FONT.fallback) });
			map.once('styledata', hideNames);
			basemapLine = basemapNote('fallback');
		});
		map.on('error', (/** @type {any} */ e) => {
			console.warn('SLAM map error:', e?.error?.message ?? e);
			switcher.handle(e);
		});
		map.on('load', () => {
			if (!base.length) base = Object.keys(map.getStyle().sources);
			addLayers(geo, LABEL_FONT[basemap.kind]);
			ready = true;
			paint();
			outline();
			mark();
			if (picked) show(picked);
			failed = false;
			status = 'Map loaded.';
		});
	}

	/** The street map's own names wait until you zoom in, so the district numbers can be read. */
	function hideNames() {
		for (const l of map.getStyle().layers) if (l.type === 'symbol' && l.source !== 'cd-at') map.setLayerZoomRange(l.id, Math.max(l.minzoom ?? 0, 12), Math.max(l.maxzoom ?? 24, 12));
	}

	/** @param {any} geo @param {string[]} font */
	function addLayers(geo, font) {
		hideNames();
		const under = map.getStyle().layers.find((/** @type {any} */ l) => l.type === 'symbol')?.id;
		map.addSource('cd', { type: 'geojson', data: geo });
		map.addLayer({ id: 'cd', type: 'fill', source: 'cd', paint: { 'fill-color': PARK, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 11, 1, 14, 0.25] } }, under);
		map.addLayer({ id: 'cd-line', type: 'line', source: 'cd', paint: { 'line-color': '#fff', 'line-width': 1.6 } }, under);
		map.addLayer({ id: 'cd-picked', type: 'line', source: 'cd', paint: { 'line-color': PIN, 'line-width': 4 } });
		const features = all.filter((a) => a.cb && shapes[a.slug]).map((a) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: middle(shapes[a.slug]) }, properties: { n: `${a.cb}`, long: `${a.name}\n${a.hood}` } }));
		map.addSource('cd-at', { type: 'geojson', data: { type: 'FeatureCollection', features } });
		const ink = { 'text-color': '#14305e', 'text-halo-color': '#fff', 'text-halo-width': 1.8 };
		map.addLayer({ id: 'cd-number', type: 'symbol', source: 'cd-at', maxzoom: 11.6, layout: { 'text-field': ['get', 'n'], 'text-font': font, 'text-size': ['interpolate', ['linear'], ['zoom'], 8.5, 10, 10, 14, 11.5, 17], 'text-padding': 0 }, paint: ink });
		map.addLayer({ id: 'cd-name', type: 'symbol', source: 'cd-at', minzoom: 11.6, layout: { 'text-field': ['get', 'long'], 'text-font': font, 'text-size': 13, 'text-max-width': 11 }, paint: ink });
		const under1 = (/** @type {any} */ e) => by[map.queryRenderedFeatures(e.point, { layers: ['cd'] })[0]?.properties.slug];
		map.on('click', (/** @type {any} */ e) => {
			const a = under1(e);
			if (a) choose(a.slug);
		});
		map.on('mousemove', (/** @type {any} */ e) => {
			const a = under1(e);
			map.getCanvas().style.cursor = a ? 'pointer' : '';
			map.getCanvas().title = a ? `${a.name}, ${a.hood}: ${fmt(a.n[k])} ${measure.words}` : '';
		});
	}

	function paint() {
		if (ready) map.setPaintProperty('cd', 'fill-color', ['match', ['get', 'slug'], ...all.flatMap((a) => [a.slug, a.cb ? shade(a.n[k], measure.cuts) : PARK]), PARK]);
	}
	function outline() {
		if (ready) map.setFilter('cd-picked', ['==', ['get', 'slug'], picked ?? '']);
	}

	/** Room around what the map shows, for whatever floats over it now. */
	function room() {
		if (!sheet) return { top: 30, left: 70, right: 30, bottom: 40 };
		const edge = parseFloat(getComputedStyle(container).getPropertyValue('--r')) || 0; // what Safari's own buttons cover
		return { top: (floating?.offsetHeight ?? 0) + 24, left: 14, right: 60 + edge, bottom: Math.min((card?.offsetHeight ?? 0) + 76, container.offsetHeight * 0.7) };
	}
	/** @param {string | null} slug the district to show, or null for the whole city */
	async function show(slug) {
		await tick();
		if (!ready) return;
		map.resize();
		const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
		map.fitBounds(bounds(slug ? [shapes[slug]] : Object.values(shapes)), { padding: room(), maxZoom: 13, duration: calm ? 0 : 700 });
	}

	/** The pin on a found address, or the dot where someone is. */
	function mark() {
		pin?.remove();
		pin = null;
		if (!at || !ready) return;
		pin = at.m === undefined ? new Marker({ color: PIN }).setLngLat([at.lon, at.lat]).addTo(map) : drawYou(map, Marker, { ...at, m: at.m });
	}

	/** @param {string} slug @param {Spot} [spot] */
	async function choose(slug, spot) {
		ask++; // a location still on its way must not take this card's place
		nearSay = '';
		if (!picked) cameFrom = document.activeElement;
		picked = slug;
		at = spot;
		searchOpen = false; // the card takes its place; the button beside the zoom brings it back
		if (sheet) panelOpen = false;
		if (onList) location.hash = '#map';
		mark();
		outline();
		await show(slug);
		card?.focus({ preventScroll: true });
	}

	async function closeCard() {
		picked = null;
		at = undefined;
		mark();
		outline();
		await show(null);
		const back = /** @type {HTMLElement | null} */ (cameFrom);
		(back?.isConnected && back !== document.body && back.offsetParent ? back : (findButton ?? openButton ?? container.querySelector('canvas')))?.focus({ preventScroll: true });
	}

	/** @param {boolean} on */
	async function setPanel(on) {
		panelOpen = on;
		if (on && sheet && picked) {
			picked = null;
			at = undefined;
			mark();
			outline();
		}
		await tick();
		map?.resize();
		(on ? panel : openButton)?.focus({ preventScroll: true });
	}
	/** @param {boolean} on */
	async function setSearch(on) {
		searchOpen = on;
		await tick();
		if (on) document.getElementById('addr-search-input')?.focus({ preventScroll: true });
		else findButton?.focus({ preventScroll: true });
	}

	/** Counts the taps on Near me: only the last one may answer. */
	let ask = 0;
	let nearSay = $state('');
	const load = cachedLoader((path) => fetch(asset(/** @type {any} */ (path))).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)))));

	/** Near me (#156): find someone once and show their district's card. */
	async function near() {
		const n = ++ask;
		const box = async () => {
			if (!panelOpen) searchOpen = true; // the words and the search box, side by side
			await tick();
			document.getElementById('near-me')?.focus({ preventScroll: true });
		};
		await box();
		nearSay = FINDING;
		try {
			const here = await whereAmI(load);
			if (n === ask) choose(here.slug, here);
		} catch (err) {
			if (n !== ask) return;
			await box();
			nearSay = /** @type {Error} */ (err).message;
		}
	}

	/** @param {number} i */
	function shadeBy(i) {
		k = i;
		paint();
		const u = new URL(location.href);
		if (i) u.searchParams.set('show', MEASURES[i].key);
		else u.searchParams.delete('show');
		replaceState(/** @type {any} */ (u), {});
	}

	async function onhashchange() {
		onList = location.hash === '#list';
		await tick();
		if (!onList) map?.resize();
	}

	/** @param {KeyboardEvent} e */
	function onkeydown(e) {
		if (e.key !== 'Escape' || e.defaultPrevented || onList) return;
		if (picked) closeCard();
		else if (panelOpen) setPanel(false);
		else if (searchOpen) setSearch(false);
	}

	const X = 'M5 5l14 14M19 5L5 19';
</script>

<svelte:head>
	<title>SLAM</title>
	<!-- With no JavaScript there is no map: show the list, whose links are the districts' own pages. -->
	<noscript><style>#map, #tab-map, #tab-list { display: none !important } #list { display: block !important }</style></noscript>
</svelte:head>
<svelte:window {onhashchange} {onkeydown} />

{#snippet icon(/** @type {string} */ d)}<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path {d} /></svg>{/snippet}

{#snippet search()}
	<AddressSearch label="Find an address or neighborhood" placeholder="Like 1650 Bedford Ave" areas={all} onarea={choose} />
	<NearMe say={nearSay} onclick={near} />
{/snippet}

{#snippet sources()}
	<p>
		SLAM shows liquor licenses, cannabis licenses, outdoor dining and street events from City and State
		open data, updated <time datetime={m.data_fetched}>{fmtStamp(m.data_fetched)}</time>.
	</p>
	<p>
		Liquor: State Liquor Authority (<a href={m.sources.liquor_pending.url}>pending</a>,
		<a href={m.sources.liquor_active.url}>active</a>). Cannabis: Office of Cannabis Management
		(<a href={m.sources.cannabis_retail.url}>dealers</a>, <a href={m.sources.cannabis_license.url}>licenses</a>).
		<a href={m.sources.dining_out.url}>Dining Out NYC</a> and <a href={m.sources.street_events.url}>permitted events</a>:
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
{/snippet}

<div class="app fullmap" class:mounted>
	<a class="skip" href="#list">Skip to the list of districts</a>
	<TopBar title="what is licensed, pending and permitted in each community district" districts={m.districts} slug={picked} current={onList ? 'list' : 'map'} map="#map" list="#list" onpick={(s) => (s ? choose(s) : closeCard())} />

	<div class="under">
	<main>
		<section id="list" aria-labelledby="list-h">
			<div class="page">
				<h2 id="list-h">All {nDistricts} community districts, and the big parks and airports</h2>
				<p>Pick a heading to sort by it. Pick a name to open that district.</p>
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
				<div class="src">{@render sources()}</div>
			</div>
		</section>

		<section id="map" aria-label="Map of the city">
			<div class="stage">
				<div class="map" bind:this={container} role="region" aria-label="Map of New York City's community districts. The List tab has the same numbers as text."></div>
				<p class="status" class:shown={failed} role="status">{status}</p>
				<div class="tools" role="group" aria-label="Zoom and find">
					<button type="button" aria-label="Zoom in" onclick={() => map?.zoomIn()}>{@render icon('M12 5v14M5 12h14')}</button>
					<button type="button" aria-label="Zoom out" onclick={() => map?.zoomOut()}>{@render icon('M5 12h14')}</button>
					{#if mounted && !searchIn && !panelOpen}
						<button type="button" class="find" bind:this={findButton} aria-label="Find an address or neighborhood" title="Find an address or neighborhood" onclick={() => setSearch(true)}>{@render icon('M16.5 10a6.5 6.5 0 1 1-13 0a6.5 6.5 0 1 1 13 0M15 15l6 6')}</button>
						<button type="button" class="aim" aria-label="Near me" title="Near me" onclick={near}>{@render icon(AIM)}</button>
					{/if}
				</div>
				{#if searchIn === 'map'}
					<section class="float" aria-label="Find" bind:this={floating}>
						<button type="button" class="x" aria-label="Close search" onclick={() => setSearch(false)}>{@render icon(X)}</button>
						{@render search()}
						<p>Or tap a district on the map.</p>
					</section>
				{/if}
				{#if area}
					<section class="card" aria-labelledby="card-h" tabindex="-1" bind:this={card}>
						<button type="button" class="x" aria-label="Close" onclick={closeCard}>{@render icon(X)}</button>
						{#if at?.label}<p><b>{at.label}</b> is in:</p>{/if}
						<h2 id="card-h">{at?.m === undefined ? '' : `You are ${at.maybe ? 'probably ' : ''}in `}{area.name}</h2>
						<p>{area.hood}{#if !area.cb}. Not in any community district.{/if}</p>
						{#if at?.m !== undefined}<p>{roughWords({ m: at.m })} In the whole {area.cb ? 'district' : 'area'}:</p>{/if}
						<dl>
							{#each MEASURES as x, i (x.key)}<div><dt>{x.words}</dt><dd>{fmt(area.n[i])}</dd></div>{/each}
						</dl>
						<a class="go" href={resolve('/[district]/map', { district: area.slug })}>Open this district's map</a>
						<p class="more">
							<a href={resolve('/[district]', { district: area.slug })}>See it as a list</a>
							{#if at?.href}<a href={at.href}>What is at this address</a>{/if}
						</p>
						{#if at?.m !== undefined}<p class="kept">{NOT_KEPT}</p>{/if}
					</section>
				{/if}
				{#if !panelOpen}
					<button type="button" class="open" bind:this={openButton} aria-expanded="false" onclick={() => setPanel(true)}>Map options</button>
				{/if}
			</div>
			<section class="strip" class:shut={!keyOpen} aria-label="Key">
				<p><b>{measure.title}</b> <span>in each community district. The number on the map is the district's number.</span></p>
				<ul>
					{#each keyWords(measure.cuts) as w, i (i)}<li><i style="background:{RAMP[i]}"></i>{w}</li>{/each}
					<li><i style="background:{PARK}"></i>park or airport</li>
				</ul>
				<button type="button" class="shut-key" aria-expanded={keyOpen} aria-label={keyOpen ? 'Hide the key' : 'Show the key'} onclick={async () => { keyOpen = !keyOpen; await tick(); map?.resize(); }}>{keyOpen ? 'Hide' : 'Show'}</button>
			</section>
		</section>
	</main>

	{#if panelOpen}
		<aside aria-label="Map options" tabindex="-1" bind:this={panel}>
			<div class="top">
				<h2>Map options</h2>
				<button type="button" class="x" aria-label="Close map options" onclick={() => setPanel(false)}>{@render icon(X)}</button>
			</div>
			{#if searchIn === 'panel'}<div class="part">{@render search()}</div>{/if}
			<div class="part">
				<label for="by">Shade the map by</label>
				<select id="by" value={k} onchange={(e) => shadeBy(+e.currentTarget.value)}>
					{#each MEASURES as x, i (x.key)}<option value={i}>{x.title}</option>{/each}
				</select>
			</div>
			<h3>Pick a district</h3>
			{#each boroughs as b (b)}
				<details>
					<summary>{b}<small>{all.filter((a) => a.borough === b && a.cb).length} districts</small></summary>
					<ul>
						{#each inBoro(b) as a (a.slug)}
							<li>
								<button type="button" aria-current={a.slug === picked ? 'true' : undefined} onclick={() => choose(a.slug)}>
									{#if a.cb}<b>CD {a.cb}</b><span>{a.hood}</span>{:else}<span class="wide">{a.name}</span>{/if}<b class="n">{fmt(a.n[k])}</b>
								</button>
							</li>
						{/each}
					</ul>
				</details>
			{/each}
			<details class="about"><summary>About this map</summary>{@render sources()}</details>
		</aside>
	{/if}
	</div>
</div>

<style>
	/* The full-screen map's own styles are in #lib/fullmap.css. Here: two views of one page, where #list
	   shows the list and anything else the map. */
	#list { display: none; flex: 1; min-height: 0; overflow-y: auto; background: #fff; }
	#list:target { display: block; }
	#list:target ~ :global(#map), .app:has(#list:target) aside { display: none; }

	.card > h2, .card > p { margin: 0 36px 4px 0; }
	.card h2 { font-size: 16px; }
	dl { margin: 8px 0 10px; }
	dl div { display: grid; grid-template-columns: 46px 1fr; gap: 10px; padding: 1px 0; }
	dt { grid-area: 1 / 2; }
	dd { grid-area: 1 / 1; margin: 0; text-align: right; font-weight: 700; color: var(--blue); font-variant-numeric: tabular-nums; }
	.card > .more { display: flex; flex-wrap: wrap; gap: 0 20px; margin: 4px 0 -8px; }
	.more a { display: flex; align-items: center; min-height: 44px; }
	.card > .kept { margin: 10px 0 0; font-size: 13px; }
	.strip i { width: 26px; height: 14px; border: 1px solid #767676; }

	summary small { margin-left: auto; font-weight: 400; font-size: 13px; }
	details ul { margin: 0 0 10px; padding: 0; list-style: none; }
	details li button { display: grid; grid-template-columns: 46px 1fr auto; gap: 8px; align-items: center; width: 100%; min-height: 44px; padding: 5px 6px; border: 0; border-top: 1px solid #7f9fd0; background: none; text-align: left; font-size: 14px; line-height: 1.25; }
	.wide { grid-column: 1 / 3; }
	details li button:hover, details li button[aria-current] { background: #fff; color: #14305e; }

	.page { max-width: 900px; margin: 0 auto; padding: 20px 28px 40px; }
	.page h2 { font-size: 21px; }
	.page > p { margin: 6px 0 10px; }
	thead th { background: none; border-bottom: 2px solid var(--line); vertical-align: bottom; }
	tbody th { background: none; font-weight: 400; }
	tbody th a { display: inline-flex; align-items: center; min-height: var(--h); font-weight: 600; }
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
	@media print {
		.app { position: static; height: auto; display: block; overflow: visible; }
		.app :global(#map), aside { display: none !important; }
		#list { display: block !important; overflow: visible; }
		.page { padding: 0; }
	}
</style>
