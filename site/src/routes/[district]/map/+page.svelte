<script>
	// A district's map (#141, #142): a map that fills the window, in the same shape as the front page. Every
	// layer has its own switch in Map options, the strip at the bottom has the totals and the key, and tapping
	// anything opens a card. The link keeps the view, the layers, the dates and the open card.
	// MapLibre GL JS 6.16 API used: Map, Marker, fitBounds, easeTo, setFilter, setLayoutProperty, setStyle,
	// queryRenderedFeatures, GeoJSONSource.setData, CustomLayerInterface (https://maplibre.org/maplibre-gl-js/docs/API/).
	import { onMount, tick } from 'svelte';
	import { asset, resolve } from '$app/paths';
	import { replaceState } from '$app/navigation';
	import TopBar from '#lib/TopBar.svelte';
	import AddressSearch from '#lib/AddressSearch.svelte';
	import MapPanel from '#lib/MapPanel.svelte';
	import MonthBars from '#lib/MonthBars.svelte';
	import NearMe from '#lib/NearMe.svelte';
	import NearCard from '#lib/NearCard.svelte';
	import ReportProblem from '#lib/ReportProblem.svelte';
	import { cachedLoader, distanceM } from '#lib/addressSearch.js';
	import { chooseBasemap, grayCityStyle, basemapSwitcher, basemapNote, carryOverlays, FALLBACK_STYLE_URL, LABEL_FONT } from '#lib/basemap.js';
	import { c311DotPaint, chipView, groupColorExpr, pointSummaries, sizedRadiusExpr } from '#lib/c311Display.js';
	import { PIN, areas, bounds, middle } from '#lib/cityMap.js';
	import { columnLayer, columnsFrom, placeTags, tooTall } from '#lib/columns.js';
	import { C311_GROUPS, SOURCE_COLOR, SOURCE_HOLLOW, SW_COLOR, c311Group, fmtStamp } from '#lib/format.js';
	import { expiringDatesSoon, nycToday } from '#lib/records.js';
	import { KEYS, MAP_DEFAULTS, buildHash, clearPrefs, loadPrefs, parseHash, prefsGate, storePrefs, toggles } from '#lib/mapState.js';
	import { dayName, monthName, monthsBetween, perMonth, unfinished } from '#lib/months.js';
	import { AIM, FINDING, canCount, countHere, drawYou, nearBox, nearSomeone, whereAmI } from '#lib/nearMe.js';
	import { LICENSE_GROUPS, RING_COLOR, RING_COLOR_NOTE, RING_LAYER_NAME, RING_LIST_NOTE, RING_NOTE, RING_NO_LIQUOR_500, RING_SHARED_LINE, groupRingSpecs, ringFeatures, ringLegendText, ringSharedNote, ringSpecs } from '#lib/rings.js';
	import 'maplibre-gl/dist/maplibre-gl.css';
	import '#lib/fullmap.css';

	/** @type {{data: any}} */
	let { data } = $props();
	const m = $derived(data.manifest);
	const c = $derived(data.district.counts);
	const all = $derived(areas(m.districts));
	const by = $derived(Object.fromEntries(all.map((a) => [a.slug, a])));
	const me = $derived(by[data.slug]);
	const fmt = (/** @type {number} */ n) => n.toLocaleString('en-US');
	const EMPTY = { type: 'FeatureCollection', features: [] };

	/** The record layers: key, words in Map options, words in the key. Drawn last to first. */
	const RECORDS = [
		{ h: 'Liquor', rows: [['liquor_active', 'Active licenses', 'Liquor'], ['liquor_pending', 'Pending applications', 'Liquor, pending'], ['liquor_inactive', 'Past licenses', 'Liquor, past']] },
		{ h: 'Cannabis', rows: [['cannabis_retail', 'Registered retail dealers', 'Cannabis shop'], ['cannabis_license', 'Licenses, issued or in process', 'Cannabis license']] },
		{ h: 'Outdoor dining', rows: [['dining_out', 'Outdoor dining permits', 'Outdoor dining']] }
	];
	const RECORD_ROWS = RECORDS.flatMap((g) => g.rows);
	/** Bottom to top on the map: outdoor dining over cannabis over liquor. */
	const DRAW = ['liquor_inactive', 'liquor_pending', 'liquor_active', 'cannabis_license', 'cannabis_retail', 'dining_out'];
	const PLACES = [['school', 'Schools (K-12)', 'School', 'schools'], ['worship', 'Houses of worship', 'House of worship', 'worship'], ['religious', 'Other religious property', 'Other religious', 'religious']];
	/** The dark edge around each record dot: 5.8:1 on park green, 5.9:1 on water blue. */
	const DOT_EDGE = '#1f2937';
	const TILT = { pitch: 55, bearing: -20 };

	/** Every switch in Map options. */
	let on = $state(toggles(MAP_DEFAULTS.on));
	let dots = $state(MAP_DEFAULTS.c311);
	const months = $derived(monthsBetween(m.complaints_311.start, m.complaints_311.through));
	const part = $derived(unfinished(m.complaints_311.through));
	let from = $state(0);
	let to = $state(1e6);
	const end = $derived(Math.min(to, months.length - 1));
	const span = $derived(from === end ? monthName(months[from]) : `${monthName(months[from])} to ${monthName(months[end])}`);

	/** @type {any[]} */
	let calls = $state.raw([]);
	/** @type {any} */
	let places = $state.raw(EMPTY);
	/** @type {any} */
	let records = $state.raw(EMPTY);
	/** How many of each record have a spot on the map. @type {Record<string, number>} */
	let mapped = $state({});
	/** Active liquor licenses that come up for renewal in the next six months. */
	let expiring = $state(0);
	let loaded = $state(false);
	const inDates = $derived(calls.filter((f) => f.properties.d.slice(0, 7) >= months[from] && f.properties.d.slice(0, 7) <= months[end]));
	const shown = $derived(inDates.filter((f) => on[c311Group(f.properties.t).key]));
	const kinds = $derived(Object.fromEntries(C311_GROUPS.map((g) => [g.key, inDates.filter((f) => c311Group(f.properties.t) === g).length])));
	const bars = $derived(perMonth(months, calls.filter((f) => on[c311Group(f.properties.t).key])));
	/** Records the State lists here with no usable spot. */
	const unmapped = $derived(loaded ? c.liquor_active - (mapped.liquor_active ?? 0) + c.liquor_pending - (mapped.liquor_pending ?? 0) : 0);
	const ringsOn = $derived({ liquor: on.rings_liquor, cannabis: on.rings_cannabis });
	const sharedNote = $derived(ringSharedNote(ringSpecs(data.ring_ft, ringsOn)));

	let mounted = $state(false);
	let panelOpen = $state(true);
	let searchOpen = $state(false);
	let sheet = $state(false);
	let keyOpen = $state(true);
	let status = $state('Loading map…');
	let failed = $state(false);
	let basemapLine = $state('');
	let up = $state(false);
	let whole = $state(false);
	/** The map is too short to show the tallest column. */
	let tall = $state(false);
	/** @type {import('#lib/columns.js').Tag[]} */
	let tags = $state.raw([]);
	const searchIn = $derived(!mounted ? '' : panelOpen && !sheet ? 'panel' : searchOpen && !panelOpen ? 'map' : '');
	/** Layers from a link are shown, not saved, until the person changes something (#118). */
	let gate = prefsGate(null);

	/** What the card shows. @typedef {{kind: 'record' | 'address' | 'c311point' | 'sw' | 'area', aid?: string, props?: any, at?: [number, number]}} Sel */
	/** @type {Sel | null} */
	let sel = $state.raw(null);
	/** Same coordinates, to the 6 decimals the files and links have. @param {number[]} a @param {number[]} b */
	const same = (a, b) => Math.abs(a[0] - b[0]) < 6e-7 && Math.abs(a[1] - b[1]) < 6e-7;
	/** The complaints at the open 311 spot, for the dates and kinds that are on now. */
	const spotNow = $derived.by(() => (sel?.kind === 'c311point' && sel.at ? summary(sel.at) : null));
	/** What else is drawn at exactly the open dot's spot, under it. An address's own card lists all its records. @type {Sel[]} */
	const mates = $derived.by(() => {
		const { kind, at, aid, props } = sel ?? {};
		if (!at || (kind !== 'record' && kind !== 'sw')) return [];
		const here = (/** @type {any[]} */ list, /** @type {string} */ key) => list.filter((/** @type {any} */ f) => on[f.properties[key]] && f.properties !== props && (!aid || f.properties.aid !== aid) && same(f.geometry.coordinates, at));
		return [...here(records.features, 'source').map(asRecord), ...here(places.features, 'k').map(asPlace)];
	});
	/** Where someone is, and what is around them. In this page's memory only.
	 * @type {{here: import('#lib/nearMe.js').Here, rows: import('#lib/nearMe.js').NearRow[]} | null} */
	let near = $state.raw(null);
	let nearSay = $state('');
	/** Counts the taps on Near me: only the last one may answer. */
	let ask = 0;
	/** @type {{focus: () => void} | undefined} */
	let nearCard = $state();
	/** @type {{open: (button?: HTMLElement) => void} | undefined} */
	let report = $state();

	/** @type {HTMLElement} */ let container;
	/** @type {HTMLElement | undefined} */ let panel = $state();
	/** @type {HTMLElement | undefined} */ let card = $state();
	/** @type {HTMLElement | undefined} */ let findButton = $state();
	/** @type {HTMLElement | undefined} */ let openButton = $state();
	/** @type {any} */ let map;
	/** @type {any} */ let ml;
	/** @type {{remove: () => void} | null} */ let you = null;
	/** @type {ReturnType<typeof columnLayer> | null} */ let columns = null;
	/** @type {import('#lib/columns.js').Column[]} */ let tallest = [];
	/** The flat map's 311 circles. @type {any} */ let spots = EMPTY;
	/** The features the columns were last built from. @type {any[] | null} */ let built = null;
	/** How squeezed the columns are, 0 to 1, and when that was last worked out. */
	let squeeze = 0, squeezed = 0;
	/** @type {string[]} */ let base = [];
	/** What to focus again when the card closes. @type {Element | null} */ let cameFrom = null;
	let ready = false;
	/** Lazy layer load flags & memoization keys for paint(). */
	const MISSED = 'Those places did not load. Please try the switch again.';
	/** The first files. Whatever is asked for later waits for them, so they cannot overwrite it. @type {Promise<any>} */
	let first = Promise.resolve();
	let inactiveLoaded = false;
	let placesLoaded = false;
	/** @type {any[] | null} */ let lastShown = null;
	/** @type {string | null} */ let lastDots = null;
	let lastRingsKey = '';
	const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

	const load = cachedLoader((path) => fetch(asset(/** @type {any} */ (path))).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status} for ${path}`)))));

	onMount(() => {
		let gone = false;
		const small = matchMedia('(max-width: 767px)');
		const resized = () => (sheet = small.matches);
		resized();
		small.addEventListener('change', resized);
		panelOpen = matchMedia('(min-width: 768px) and (min-height: 600px)').matches;
		mounted = true;
		// The link first, then saved choices, then the defaults (#75).
		const link = parseHash(location.hash);
		const saved = loadPrefs(localStorage);
		gate = prefsGate(link.on);
		on = withPlaces(toggles(link.on ?? saved?.on ?? MAP_DEFAULTS.on));
		dots = link.c311 ?? saved?.c311 ?? MAP_DEFAULTS.c311;
		const month = (/** @type {string | null} */ k, /** @type {number} */ none) => (k && months.includes(k) ? months.indexOf(k) : none);
		from = month(link.from, 0);
		to = month(link.to, months.length - 1);
		if (from > to) [from, to] = [0, months.length - 1];
		const failing = (/** @type {any} */ err) => {
			console.warn('SLAM map error:', err);
			failed = true;
			status = 'The map has not loaded. The List tab has the same places as text.';
		};
		const slow = setTimeout(() => !ready && failing('slow'), 20_000);
		draw(link, () => gone).catch(failing);
		return () => {
			gone = true;
			ask++;
			clearTimeout(slow);
			small.removeEventListener('change', resized);
			map?.remove();
		};
	});

	/** A ring needs its schools and houses of worship. An older link can ask for the rings alone. @param {Record<string, boolean>} t */
	const withPlaces = (t) => ((t.rings_liquor || t.rings_cannabis) && !t.school && !t.worship ? { ...t, school: true, worship: true } : t);
	const needsPlaces = () => on.school || on.worship || on.religious || on.rings_liquor || on.rings_cannabis;

	/** Load inactive liquor points on demand (not needed on initial load unless turned on). */
	async function ensureInactive() {
		if (inactiveLoaded) return;
		const [extra] = await Promise.all([load(`${data.slug}/map-inactive.json`), first]);
		if (inactiveLoaded) return;
		inactiveLoaded = true;
		records = { type: 'FeatureCollection', features: [...records.features, ...extra.features] };
		mapped = { ...mapped, liquor_inactive: extra.features.length };
		if (ready) map.getSource('records')?.setData(records);
	}

	/** Load schools and houses of worship on demand (off by default). */
	async function ensurePlaces() {
		if (placesLoaded) return;
		const [sw] = await Promise.all([load(`data/${data.slug}/schools-worship.geojson`), first]);
		if (placesLoaded) return;
		placesLoaded = true;
		places = sw;
		if (ready) map.getSource('sw')?.setData(places);
	}

	/** @param {import('#lib/mapState.js').MapState} link @param {() => boolean} gone */
	async function draw(link, gone) {
		// Start district data fetches immediately, in parallel with MapLibre and the basemap,
		// without blocking new ml.Map() (so MapLibre's worker, sprite, tiles and fonts start early).
		const wantInactive = on.liquor_inactive || link.pick?.kind === 'rec' || !!link.sel;
		const wantPlaces = needsPlaces() || link.pick?.kind === 'sw';
		first = Promise.all([
			load(`${data.slug}/map-records.json`),
			load(`data/${data.slug}/points-311.geojson`),
			wantInactive ? load(`${data.slug}/map-inactive.json`) : Promise.resolve(null),
			wantPlaces ? load(`data/${data.slug}/schools-worship.geojson`) : Promise.resolve(null)
		]).then(([live, c311, past, sw]) => {
			if (gone()) return;
			inactiveLoaded = !!past;
			records = { type: 'FeatureCollection', features: [...live.features, ...(past?.features ?? [])] };
			mapped = Object.fromEntries(DRAW.map((k) => [k, records.features.filter((/** @type {any} */ f) => f.properties.source === k).length]));
			expiring = expiringDatesSoon(live.expiring_dates ?? [], nycToday());
			calls = c311.features;
			if (sw) {
				places = sw;
				placesLoaded = true;
			}
			// The totals and bars do not wait for the map.
			loaded = true;
		});
		first.catch(() => {}); // handled where it is awaited, below
		const [lib, { default: workerUrl }, outline, basemap] = await Promise.all([
			import('maplibre-gl'),
			import('maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'),
			// This district's own outline: all 71 together are 3.8 MB (#92).
			load(`data/lookup/outline-${data.slug}.json`),
			chooseBasemap()
		]);
		if (gone()) return;
		ml = lib;
		ml.setWorkerUrl(workerUrl);
		basemapLine = basemapNote(basemap.kind);
		const box = bounds([outline.geometry]);
		map = new ml.Map({ container, style: basemap.kind === 'city' ? grayCityStyle(basemap.style) : basemap.style, bounds: box, fitBoundsOptions: { padding: room() }, minZoom: 9, attributionControl: false });
		map.addControl(new ml.AttributionControl({ customAttribution: [], compact: false }), 'bottom-left');
		base = typeof basemap.style === 'object' ? Object.keys(basemap.style.sources) : [];
		// The City basemap can fail after start-up: swap once to OpenFreeMap, keeping our layers (#lib/basemap.js).
		const switcher = basemapSwitcher(basemap.kind, () => {
			map.setStyle(FALLBACK_STYLE_URL, { diff: false, transformStyle: carryOverlays(base, LABEL_FONT.fallback) });
			// The columns are our own layer, which a style cannot carry over.
			map.on('styledata', () => ready && map.getSource('c311') && !map.getLayer('columns') && addColumns());
			basemapLine = basemapNote('fallback');
		});
		map.on('error', (/** @type {any} */ e) => {
			console.warn('SLAM map error:', e?.error?.message ?? e);
			switcher.handle(e);
		});
		const mapLoaded = new Promise((ok) => map.once('load', ok));
		await Promise.all([first, mapLoaded]);
		await tick();
		if (gone()) return;
		if (!base.length) base = Object.keys(map.getStyle().sources);
		addLayers(outline, LABEL_FONT[basemap.kind]);
		ready = true;
		const at = searched();
		if (at) new ml.Marker({ color: PIN }).setLngLat(at).addTo(map);
		if (link.view) map.jumpTo({ center: [link.view.lon, link.view.lat], zoom: link.view.z, pitch: link.view.pitch ?? 0, bearing: link.view.bearing ?? 0 });
		else if (at) map.jumpTo({ center: at, zoom: 17 });
		whole = link.whole;
		squeeze = whole ? 1 : 0;
		paint();
		stand();
		reopen(link);
		map.on('moveend', writeState);
		map.on('pitch', stand);
		map.on('resize', stand);
		map.on('render', placeNumbers);
		map.on('click', tapped);
		map.on('mousemove', (/** @type {any} */ e) => (map.getCanvas().style.cursor = under(e.point, 4) ? 'pointer' : ''));
		writeState();
		if (near) drawNear();
		failed = false;
		status = 'Map loaded. Tap anything on it to see its details.';
		neighbors();
	}

	/** ?lon=&lat=, from an address search on another page (#59). @returns {[number, number] | null} */
	function searched() {
		const q = new URLSearchParams(location.search);
		const at = /** @type {[number, number]} */ ([Number(q.get('lon')), Number(q.get('lat'))]);
		return q.has('lon') && q.has('lat') && at.every(Number.isFinite) && Math.abs(at[0] + 74) < 1 && Math.abs(at[1] - 40.7) < 1 ? at : null;
	}

	/** The card a link was made with. @param {import('#lib/mapState.js').MapState} link */
	function reopen({ sel: aid, pick, q, m }) {
		if (pick) {
			const at = /** @type {[number, number]} */ ([pick.lon, pick.lat]);
			if (pick.kind === 'at') return select({ kind: 'address', aid: aid ?? undefined, props: q ? { label: q, m } : undefined, at }, false);
			const list = pick.kind === 'sw' ? places : pick.kind === 'rec' ? records : { features: calls };
			const here = atSpot(list, at);
			const f = here[pick.i ?? 0] ?? here[0];
			if (f) return select(pick.kind === 'sw' ? asPlace(f) : pick.kind === 'rec' ? asRecord(f) : { kind: 'c311point', aid: aid ?? undefined, at: f.geometry.coordinates }, false);
		}
		if (!aid) return;
		const f = records.features.find((/** @type {any} */ x) => x.properties.aid === aid) ?? calls.find((x) => x.properties.aid === aid);
		select({ kind: 'address', aid, at: f?.geometry.coordinates }, false);
	}

	/** @param {any} outline @param {string[]} font */
	function addLayers(outline, font) {
		const under = map.getStyle().layers.find((/** @type {any} */ l) => l.type === 'symbol')?.id;
		map.addSource('others', { type: 'geojson', data: EMPTY });
		map.addLayer({ id: 'others', type: 'fill', source: 'others', paint: { 'fill-color': '#2359a8', 'fill-opacity': 0.22 } }, under);
		map.addLayer({ id: 'others-line', type: 'line', source: 'others', paint: { 'line-color': '#fff', 'line-width': 1.6 } }, under);
		map.addSource('others-at', { type: 'geojson', data: EMPTY });
		map.addLayer({ id: 'others-name', type: 'symbol', source: 'others-at', layout: { 'text-field': ['get', 't'], 'text-font': font, 'text-size': 13 }, paint: { 'text-color': DOT_EDGE, 'text-halo-color': '#fff', 'text-halo-width': 2 } });
		map.addSource('district', { type: 'geojson', data: outline });
		map.addLayer({ id: 'district-casing', type: 'line', source: 'district', paint: { 'line-color': '#fff', 'line-width': 6, 'line-opacity': 0.85 } });
		map.addLayer({ id: 'district-line', type: 'line', source: 'district', paint: { 'line-color': '#2359a8', 'line-width': 3 } });
		// Distance rings (#lib/rings.js): liquor solid navy, cannabis dashed green; a shared ring has both.
		map.addSource('rings', { type: 'geojson', data: EMPTY });
		map.addLayer({ id: 'rings-casing', type: 'line', source: 'rings', paint: { 'line-color': '#fff', 'line-width': 4, 'line-opacity': 0.8 } });
		map.addLayer({ id: 'rings-liquor', type: 'line', source: 'rings', filter: ['==', ['get', 'liq'], true], paint: { 'line-color': RING_COLOR.liquor, 'line-width': 2 } });
		map.addLayer({ id: 'rings-cannabis', type: 'line', source: 'rings', filter: ['==', ['get', 'can'], true], paint: { 'line-color': RING_COLOR.cannabis, 'line-width': 2, 'line-dasharray': [3, 2] } });
		map.addLayer({ id: 'rings-label', type: 'symbol', source: 'rings', minzoom: 16, layout: { 'symbol-placement': 'line', 'symbol-spacing': 600, 'text-field': ['get', 'text'], 'text-font': font, 'text-size': 11, 'text-keep-upright': true }, paint: { 'text-color': '#1f2937', 'text-halo-color': '#fff', 'text-halo-width': 2 } });
		// 311 complaints on a flat map: a circle for each spot, sized by count, or a dot each.
		// generateId numbers each feature by its place in its file, so a tap finds the file's own feature (under()).
		map.addSource('c311', { type: 'geojson', data: EMPTY, generateId: true });
		map.addSource('c311-each', { type: 'geojson', data: EMPTY, generateId: true });
		map.addLayer({ id: 'c311-each', type: 'circle', source: 'c311-each', paint: c311DotPaint() });
		map.addLayer({ id: 'c311', type: 'circle', source: 'c311', paint: { 'circle-radius': sizedRadiusExpr(), 'circle-color': groupColorExpr(), 'circle-opacity': 0.8, 'circle-stroke-color': '#fff', 'circle-stroke-width': 1 } });
		map.addLayer({ id: 'c311-n', type: 'symbol', source: 'c311', filter: ['>=', ['get', 'n'], 10], layout: { 'text-field': ['to-string', ['get', 'n']], 'text-font': font, 'text-size': 11, 'text-allow-overlap': true, 'text-ignore-placement': true }, paint: { 'text-color': '#fff', 'text-halo-color': '#1f2937', 'text-halo-width': 1.2 } });
		map.addSource('sw', { type: 'geojson', data: places, generateId: true });
		map.addLayer({ id: 'sw', type: 'circle', source: 'sw', paint: { 'circle-radius': 6, 'circle-color': ['match', ['get', 'k'], 'school', SW_COLOR.school, 'worship', SW_COLOR.worship, SW_COLOR.religious], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
		// Each record is a dot with a white edge over a dark one, so it stands out on park, water and land. A
		// pending application is an open circle: a shape cue as well as color (format.js SOURCE_HOLLOW).
		const open = ['in', ['get', 'source'], ['literal', SOURCE_HOLLOW]];
		const color = ['match', ['get', 'source'], ...DRAW.flatMap((k) => [k, SOURCE_COLOR[k]]), DOT_EDGE];
		map.addSource('records', { type: 'geojson', data: records, generateId: true });
		map.addLayer({ id: 'records-edge', type: 'circle', source: 'records', paint: { 'circle-radius': 7.5, 'circle-color': DOT_EDGE } });
		map.addLayer({ id: 'records', type: 'circle', source: 'records', layout: { 'circle-sort-key': ['index-of', ['get', 'source'], ['literal', DRAW]] }, paint: { 'circle-radius': ['case', open, 4, 5], 'circle-color': ['case', open, '#fff', color], 'circle-stroke-color': ['case', open, color, '#fff'], 'circle-stroke-width': ['case', open, 2.5, 1.5] } });
		map.addSource('picked', { type: 'geojson', data: EMPTY });
		map.addLayer({ id: 'picked', type: 'circle', source: 'picked', paint: { 'circle-radius': 12, 'circle-opacity': 0, 'circle-stroke-color': DOT_EDGE, 'circle-stroke-width': 4 } });
		addColumns();
	}

	function addColumns() {
		columns = columnLayer(ml.MercatorCoordinate, 'columns', () => {
			const now = performance.now(), step = Math.min(50, now - squeezed) / 600, goal = whole ? 1 : 0;
			squeezed = now;
			if (squeeze !== goal) {
				squeeze = calm() ? goal : whole ? Math.min(1, squeeze + step) : Math.max(0, squeeze - step);
				map.triggerRepaint();
			}
			return squeeze;
		});
		built = null;
		map.addLayer(columns);
		stand();
	}

	/** The districts around this one, for their names and a way there. The simple shapes the front page uses. */
	async function neighbors() {
		const geo = await load('city-shapes.json').catch(() => null);
		if (!geo || !map?.getSource('others')) return;
		const rest = geo.features.filter((/** @type {any} */ f) => f.properties.slug !== data.slug);
		map.getSource('others').setData({ type: 'FeatureCollection', features: rest });
		map.getSource('others-at').setData({ type: 'FeatureCollection', features: rest.map((/** @type {any} */ f) => ({ type: 'Feature', properties: { t: by[f.properties.slug]?.name ?? '' }, geometry: { type: 'Point', coordinates: middle(f.geometry) } })) });
	}

	/** Put every switch and the dates on the map. */
	function paint() {
		if (!ready) return;
		const has = (/** @type {string} */ key, /** @type {readonly string[]} */ list) => ['in', ['get', key], ['literal', list.filter((k) => on[k])]];
		map.setFilter('records', has('source', DRAW));
		map.setFilter('records-edge', has('source', DRAW));
		map.setFilter('sw', has('k', PLACES.map((p) => p[0])));
		if (shown !== lastShown || dots !== lastDots) {
			if (shown !== lastShown) {
				spots = pointSummaries({ features: shown });
				map.getSource('c311').setData(spots);
			}
			map.getSource('c311-each').setData(dots === 'dots' ? { ...EMPTY, features: shown } : EMPTY);
			lastShown = shown;
			lastDots = dots;
		}
		drawRings();
		stand();
	}

	/** The rings of the places that are on; for one school or house of worship that is open, just its own. */
	function drawRings() {
		if (!ready) return;
		const one = sel?.kind === 'sw' && sel.at;
		const key = `${places.features.length}|${on.school ? 1 : 0}${on.worship ? 1 : 0}${ringsOn.liquor ? 1 : 0}${ringsOn.cannabis ? 1 : 0}|${one ? one.join(',') : ''}`;
		if (key === lastRingsKey) return;
		lastRingsKey = key;
		const features = one ? [{ geometry: { type: 'Point', coordinates: sel?.at }, properties: sel?.props }] : places.features.filter((/** @type {any} */ f) => on[f.properties.k]);
		map.getSource('rings').setData(ringFeatures({ features }, ringSpecs(data.ring_ft, one && !ringsOn.liquor && !ringsOn.cannabis ? undefined : ringsOn)));
	}

	/** Circles on a flat map, columns on a tilted one. */
	function stand() {
		if (!ready || !columns) return;
		up = chipView(map.getPitch(), up ? '3d' : 'flat') === '3d';
		if (up && built !== shown) {
			built = shown;
			const list = columnsFrom({ features: shown });
			columns.set(list);
			tallest = list.filter((x) => x.n > 50).sort((x, y) => y.n - x.n).slice(0, 60);
		}
		tall = up && tooTall(columns.most, container.clientHeight);
		const show = (/** @type {string} */ id, /** @type {boolean} */ yes) => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', yes ? 'visible' : 'none');
		show('columns', up);
		show('c311', !up && dots !== 'dots');
		show('c311-n', !up && dots !== 'dots');
		show('c311-each', !up && dots === 'dots');
		if (!up && tags.length) tags = [];
	}

	/** The numbers on the tallest columns follow the map. */
	function placeNumbers() {
		if (!up || !columns) return;
		const at = container.getBoundingClientRect();
		const off = [...document.querySelectorAll('.tools, .stage .float, .stage .card, .stage .open, #tower, aside')].map((e) => {
			const r = e.getBoundingClientRect();
			return { left: r.left - at.left, right: r.right - at.left, top: r.top - at.top, bottom: r.bottom - at.top };
		});
		const next = placeTags(tallest, columns.ends, { w: at.width - covered(), h: at.height }, off);
		if (next.length || tags.length) tags = next;
	}

	/** How much of the right side Safari's own buttons cover, in pixels. */
	const covered = () => parseFloat(getComputedStyle(container).getPropertyValue('--r')) || 0;

	/** Room around what the map shows, for whatever floats over it now. */
	function room() {
		if (!sheet) return { top: 30, left: 70, right: 30, bottom: 40 };
		return { top: 24, left: 20, right: 24 + covered(), bottom: Math.min((card?.offsetHeight ?? 0) + 76, container.offsetHeight * 0.6) };
	}

	/** The word for each card in a link. @type {Record<string, import('#lib/mapState.js').Pick['kind']>} */
	const PICK = { sw: 'sw', c311point: 'c311', record: 'rec', address: 'at' };

	/** Put the view, layers, dates and open card in the link, and save the layer choices (#75). */
	function writeState() {
		if (!ready) return;
		const { lng, lat } = map.getCenter();
		const list = KEYS.filter((k) => on[k]);
		const at = sel?.at && sel.kind !== 'area' && !nearSomeone(sel.at[0], sel.at[1]) ? sel.at : null;
		const i = at && sel?.kind !== 'c311point' && sel?.kind !== 'address' ? atSpot(sel?.kind === 'sw' ? places : records, at).findIndex((/** @type {any} */ f) => f.properties === sel?.props) : 0;
		const hash = buildHash({
			// After Near me, a link never says the map is close to that person (#156).
			view: nearSomeone(lng, lat) ? null : { z: map.getZoom(), lat, lon: lng, pitch: map.getPitch(), bearing: map.getBearing() },
			whole: up && whole,
			on: list,
			c311: dots,
			from: from ? months[from] : null,
			to: end < months.length - 1 ? months[end] : null,
			sel: sel?.aid ?? null,
			pick: at && sel ? { kind: PICK[sel.kind], lon: at[0], lat: at[1], i } : null,
			q: at && sel?.kind === 'address' ? sel.props?.label : null,
			m: at && sel?.kind === 'address' ? sel.props?.m : null
		});
		// Nor does the ?lon=&lat= of an address searched near them.
		const looked = searched();
		const search = looked && nearSomeone(...looked) ? '' : location.search;
		if (location.hash.slice(1) !== hash || search !== location.search) replaceState(`${location.pathname}${search}#${hash}`, {});
		if (gate.open) storePrefs(localStorage, { on: list, c311: dots });
	}

	/** Something in Map options changed. */
	async function changed() {
		gate.touch();
		await tick();
		paint();
		writeState();
	}

	/** Rings need their places, and places take their rings along. @param {string} k */
	async function flip(k) {
		status = '';
		if (k.startsWith('rings_') && on[k] && !on.school && !on.worship) {
			on.school = on.worship = true;
			status = 'Schools and houses of worship are on now too.';
		} else if ((k === 'school' || k === 'worship') && !on.school && !on.worship && (on.rings_liquor || on.rings_cannabis)) {
			on.rings_liquor = on.rings_cannabis = false;
			status = 'The distance rings are off now too.';
		}
		try {
			await Promise.all([on.liquor_inactive && ensureInactive(), needsPlaces() && ensurePlaces()]);
		} catch {
			// Never a switch that is on with nothing drawn.
			if (!inactiveLoaded) on.liquor_inactive = false;
			if (!placesLoaded) on.school = on.worship = on.religious = on.rings_liquor = on.rings_cannabis = false;
			status = MISSED;
		}
		changed();
	}

	/** @param {number} a @param {number} b */
	function pickMonths(a, b) {
		[from, to] = a <= b ? [a, b] : [b, a];
		changed();
	}

	/** "Reset to default" (#114): layers, 311 style and dates as the map first opens. The view stays. */
	async function reset() {
		on = toggles(MAP_DEFAULTS.on);
		dots = MAP_DEFAULTS.c311;
		[from, to] = [0, months.length - 1];
		await changed();
		clearPrefs(localStorage);
		status = '';
		await tick();
		status = 'Map options are back to how the map first opens.';
	}

	function setTilt() {
		const flat = map.getPitch() < 10;
		map.easeTo({ pitch: flat ? TILT.pitch : 0, bearing: flat ? TILT.bearing : 0, duration: calm() ? 0 : 900 });
		status = flat ? '3D: 311 complaints stand up in columns, one disk for each complaint.' : 'The map is flat: 311 complaints are circles.';
	}

	/** "See whole tower": squeeze every disk alike until the tallest column fits, and bring it on screen. */
	function setWhole() {
		whole = !whole;
		squeezed = performance.now();
		map.triggerRepaint();
		const top = tallest[0];
		if (whole && top) {
			const h = container.clientHeight;
			map.easeTo({ center: [top.lon, top.lat], offset: [0, Math.min(h * 0.25, h / 2 - 80)], duration: calm() ? 0 : 600 });
			status = `The tallest column is ${fmt(top.n)} complaints at ${top.s || 'one spot'}.`;
		} else writeState();
	}

	/** What is under a point on the map: records first, then places, then 311, then another district.
	 * @param {{x: number, y: number}} p @param {number} slop @returns {Sel | null} */
	function under(p, slop) {
		/** @param {string} id */
		const closest = (id) => {
			if (map.getLayoutProperty(id, 'visibility') === 'none') return null;
			const d = (/** @type {any} */ f) => {
				const q = map.project(f.geometry.coordinates);
				return Math.hypot(q.x - p.x, q.y - p.y);
			};
			const list = map.queryRenderedFeatures([[p.x - slop, p.y - slop], [p.x + slop, p.y + slop]], { layers: [id] });
			const hit = list.sort((/** @type {any} */ a, /** @type {any} */ b) => d(a) - d(b))[0];
			// The map draws from tiles, with coordinates up to a few meters off: use the file's own feature.
			const f = hit && { records, sw: places, c311: spots, 'c311-each': { features: shown } }[id]?.features[hit.id];
			return f && distanceM(f.geometry.coordinates[0], f.geometry.coordinates[1], hit.geometry.coordinates[0], hit.geometry.coordinates[1]) < 10 ? f : null;
		};
		const r = closest('records');
		if (r) return asRecord(r);
		const s = closest('sw');
		if (s) return asPlace(s);
		const col = up ? columns?.hit(p.x, p.y, slop) : null;
		if (col) return spot([col.lon, col.lat]);
		const n = closest('c311');
		if (n) return { kind: 'c311point', aid: n.properties.aid || undefined, at: n.geometry.coordinates };
		// Dots at one spot are drawn one on another, so a dot opens its whole spot.
		const e = closest('c311-each');
		if (e) return spot(e.geometry.coordinates);
		const o = map.queryRenderedFeatures(p, { layers: ['others'] })[0];
		return o ? { kind: 'area', props: { slug: o.properties.slug } } : null;
	}

	/** The complaints at one spot, added up. @param {number[]} at @returns {any} */
	function summary(at) {
		return pointSummaries({ features: atSpot({ features: shown }, at) }).features[0]?.properties ?? null;
	}
	/** @param {{features: any[]}} fc @param {number[]} at @returns {any[]} */
	const atSpot = (fc, at) => fc.features.filter((f) => f.geometry && same(f.geometry.coordinates, at));
	/** @param {any} at @returns {Sel} */
	const spot = (at) => ({ kind: 'c311point', aid: summary(at)?.aid || undefined, at });
	/** @param {any} f @returns {Sel} */
	const asRecord = (f) => ({ kind: 'record', aid: f.properties.aid || undefined, props: f.properties, at: f.geometry.coordinates });
	/** @param {any} f @returns {Sel} */
	const asPlace = (f) => ({ kind: 'sw', props: f.properties, at: f.geometry.coordinates });

	/** @param {any} e */
	function tapped(e) {
		const finger = e.originalEvent?.pointerType === 'touch' || matchMedia('(pointer: coarse)').matches;
		const hit = under(e.point, finger ? 14 : 5);
		if (hit) select(hit);
		else if (sel) select(null);
	}

	/** Show something in the card and ring it on the map. @param {Sel | null} next @param {boolean} [move] */
	async function select(next, move = true) {
		if (next && !sel && !near) cameFrom = document.activeElement;
		sel = next;
		if (next) {
			searchOpen = false; // the card takes its place
			if (sheet) panelOpen = false;
		}
		if (ready) {
			map.getSource('picked').setData(next?.at ? { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: next.at } } : EMPTY);
			drawRings();
		}
		await tick();
		if (next?.kind === 'area') document.getElementById('panel-h')?.focus(); // MapPanel does this for the rest
		if (ready) map.resize();
		if (move && next?.at && ready && card) {
			// Only as far as needed: a card must not cover what it is about.
			const q = map.project(next.at), at = container.getBoundingClientRect(), box = card.getBoundingClientRect();
			const x = q.x + at.left, y = q.y + at.top;
			if (x > box.left - 16 && x < box.right + 16 && y > box.top - 16 && y < box.bottom + 16) {
				const above = box.top - at.top;
				map.easeTo({ center: next.at, offset: sheet || above > 180 ? [0, above / 2 - at.height / 2] : [(box.left - at.left) / 2 - at.width / 2, 0], duration: calm() ? 0 : 400 });
			}
		}
		writeState();
	}

	/** Close the card. If it was opened from the Near me card, that card is back. */
	async function closeCard() {
		await select(null);
		if (near) nearCard?.focus();
		else goBack();
	}
	function goBack() {
		const back = /** @type {HTMLElement | null} */ (cameFrom);
		(back?.isConnected && back !== document.body && back.offsetParent ? back : (container.querySelector('canvas') ?? openButton))?.focus({ preventScroll: true });
	}

	/** Near me (#156): find someone once and count what is around them, in this district only. */
	async function findMe() {
		const n = ++ask;
		const box = async () => {
			if (!panelOpen) searchOpen = true; // the words and the search box, side by side
			await tick();
			document.getElementById('near-me')?.focus({ preventScroll: true });
		};
		if (near || sel) await closeNear(false);
		if (n !== ask) return;
		await box();
		nearSay = FINDING;
		try {
			const here = await whereAmI(load);
			const rows = here.slug === data.slug && canCount(here) ? await countHere(here, load) : [];
			if (n !== ask) return;
			nearSay = '';
			near = { here, rows };
			searchOpen = false;
			if (sheet) panelOpen = false;
			await drawNear();
			nearCard?.focus();
		} catch (err) {
			if (n !== ask) return;
			writeState(); // they may have been found, just not in the city
			await box();
			nearSay = /** @type {Error} */ (err).message;
		}
	}

	/** Put the dot on the map and move there. Someone in another district is not on this map. */
	async function drawNear() {
		you?.remove();
		you = null;
		await tick();
		if (!ready || !near) return; // the map's load handler calls this again
		map.resize();
		writeState(); // the link may already say the map is here
		if (near.here.slug !== data.slug) return;
		you = drawYou(map, ml.Marker, near.here, 'records-edge');
		map.fitBounds(nearBox(near.here), { padding: room(), maxZoom: 17, duration: calm() ? 0 : 700 });
	}

	/** @param {boolean} [focus] */
	async function closeNear(focus = true) {
		if (focus) ask++;
		near = null;
		you?.remove();
		you = null;
		if (sel) await select(null);
		await tick();
		if (focus) (document.getElementById('near-me') ?? document.querySelector('.tools .aim') ?? openButton)?.focus();
	}

	/** @param {boolean} yes */
	async function setPanel(yes) {
		panelOpen = yes;
		if (yes && sheet && (sel || near)) await closeNear(false);
		await tick();
		map?.resize();
		placeNumbers(); // none under the open options
		(yes ? panel : openButton)?.focus({ preventScroll: true });
	}
	/** @param {boolean} yes */
	async function setSearch(yes) {
		searchOpen = yes;
		if (yes && sel) await select(null);
		await tick();
		if (yes) document.getElementById('addr-search-input')?.focus({ preventScroll: true });
		else findButton?.focus({ preventScroll: true });
	}
	/** The way to the search box, wherever it is now. */
	const goFind = async () => {
		await closeNear(false);
		if (panelOpen && !sheet) document.getElementById('addr-search-input')?.focus();
		else await setSearch(true);
	};

	/** A found address or district: here, its card and place; elsewhere, that district's own map.
	 * @param {string} slug @param {{label: string, lon: number, lat: number, href?: string}} [at] */
	function found(slug, at) {
		if (slug !== data.slug) return go(slug, at);
		if (!at) return;
		// A page nearby stands in for an address with none of its own: `m` is how far away it is (#59).
		const { id: aid, m } = Object.fromEntries(at.href ? new URL(at.href, location.href).searchParams : []);
		const here = /** @type {[number, number]} */ ([at.lon, at.lat]);
		if (ready) map.jumpTo({ center: here, zoom: 17 });
		select({ kind: 'address', aid, props: aid && !m ? undefined : { label: at.label, m: +m || null }, at: here });
	}

	/** Another district's map, with the same layers and dates. A full page load: the map starts over.
	 * @param {string | null} slug @param {{lon: number, lat: number}} [at] */
	function go(slug, at) {
		if (!slug) return location.assign(resolve('/', {}));
		if (slug === data.slug) return;
		const q = at ? `?${new URLSearchParams({ lon: at.lon.toFixed(6), lat: at.lat.toFixed(6) })}` : '';
		const hash = buildHash({ view: null, on: gate.open ? null : KEYS.filter((k) => on[k]), c311: gate.open ? null : dots, from: from ? months[from] : null, to: end < months.length - 1 ? months[end] : null });
		location.assign(`${resolve('/[district]/map', { district: slug }).replace(/\/$/, '')}/${q}${hash ? `#${hash}` : ''}`);
	}

	/** @param {KeyboardEvent} e */
	function onkeydown(e) {
		if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('dialog[open]')) return;
		if (sel) closeCard();
		else if (near) closeNear();
		else if (panelOpen) setPanel(false);
		else if (searchOpen) setSearch(false);
	}

	const X = 'M5 5l14 14M19 5L5 19';
</script>

<svelte:head><title>Map: {data.district.label} — SLAM</title></svelte:head>
<!-- A link to another view of this same map, opened in this tab: the page reads its link once, so start over. -->
<svelte:window {onkeydown} onhashchange={(e) => e.oldURL.split('#')[0] === e.newURL.split('#')[0] && location.reload()} />

{#snippet icon(/** @type {string} */ d)}<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path {d} /></svg>{/snippet}

{#snippet search()}
	<AddressSearch label="Find an address or neighborhood" placeholder="Like 1650 Bedford Ave" areas={all} onarea={found} />
	<NearMe say={nearSay} onclick={findMe} />
{/snippet}

{#snippet row(/** @type {string} */ k, /** @type {string} */ words, /** @type {string} */ color, /** @type {string} */ shape, /** @type {string | number} */ n)}
	<label class="k">
		<input type="checkbox" bind:checked={on[k]} onchange={() => flip(k)} />
		<i class="sw {shape}" style="--c:{color}"></i>
		<span>{words}</span>
		{#if n !== ''}<b>{typeof n === 'number' ? fmt(n) : n}</b>{/if}
	</label>
{/snippet}

<div class="app fullmap" class:mounted>
	<a class="skip" href={resolve('/[district]', { district: data.slug })}>Skip to this district as a list</a>
	<TopBar title="map of {data.district.label}" districts={m.districts} slug={data.slug} current="map"
		map={resolve('/[district]/map', { district: data.slug })} list={resolve('/[district]', { district: data.slug })} onpick={go} />

	<div class="under">
	<main>
		<section id="map" aria-label="Map of the district">
			<div class="stage">
				<div class="map" bind:this={container} role="region" aria-label="Map of {data.district.label}. The List tab has the same places as text."></div>
				{#each tags as t (t.c)}
					<button type="button" class="tag" style="left:{t.x}px;top:{t.y}px" aria-label="{fmt(t.c.n)} complaints at {t.c.s || 'one spot'}" onclick={() => select(spot([t.c.lon, t.c.lat]))}>{fmt(t.c.n)}{t.past ? ' ↑' : ''}</button>
				{/each}
				<p class="status" class:shown={failed || status === MISSED} role="status">{status}</p>
				<div class="tools" class:four={mounted && !searchIn && !panelOpen} role="group" aria-label="Zoom, 3D and find">
					<button type="button" aria-label="Zoom in" onclick={() => map?.zoomIn()}>{@render icon('M12 5v14M5 12h14')}</button>
					<button type="button" aria-label="Zoom out" onclick={() => map?.zoomOut()}>{@render icon('M5 12h14')}</button>
					<button type="button" class="tilt" aria-pressed={up} title="Stand the 311 complaints up in columns" onclick={() => ready && setTilt()}>3D</button>
					{#if mounted && !searchIn && !panelOpen}
						<button type="button" class="find" bind:this={findButton} aria-label="Find an address or neighborhood" title="Find an address or neighborhood" onclick={() => setSearch(true)}>{@render icon('M16.5 10a6.5 6.5 0 1 1-13 0a6.5 6.5 0 1 1 13 0M15 15l6 6')}</button>
						<button type="button" class="aim" aria-label="Near me" title="Near me" onclick={findMe}>{@render icon(AIM)}</button>
					{/if}
				</div>
				{#if searchIn === 'map'}
					<section class="float" aria-label="Find">
						<button type="button" class="x" aria-label="Close search" onclick={() => setSearch(false)}>{@render icon(X)}</button>
						{@render search()}
					</section>
				{/if}
				{#if tall && searchIn !== 'map'}
					<button type="button" id="tower" onclick={setWhole}>{whole ? 'Back to big disks' : 'See whole tower'}</button>
				{/if}
				{#if sel}
					<div class="card" bind:this={card}>
						{#if sel.kind === 'area'}
							{@const o = by[sel.props.slug]}
							<section class="panel" aria-labelledby="panel-h">
								<button class="close" type="button" onclick={closeCard} aria-label="Close details">×</button>
								<h2 id="panel-h" tabindex="-1">{o.name}</h2>
								<p>{o.hood}{#if !o.cb}. Not in any community district.{/if}</p>
								<p>This map is only {me.name}.</p>
								<button type="button" class="go" onclick={() => go(o.slug)}>Open {o.name}'s map</button>
							</section>
						{:else}
							<MapPanel {sel} spot={spotNow} {mates} ringFt={data.ring_ft} onpick={select} onclose={closeCard} />
						{/if}
					</div>
				{:else if near}
					{@const o = near.here}
					<div class="card" bind:this={card}>
						<NearCard
							bind:this={nearCard}
							here={o}
							rows={near.rows}
							name={me.name}
							since={m.complaints_311.start}
							other={o.slug === data.slug ? null : { name: by[o.slug].name, href: resolve('/[district]/map', { district: o.slug }) }}
							onpick={(aid, at) => select({ kind: 'address', aid, at })}
							onfind={goFind}
							onclose={() => closeNear()}
						/>
					</div>
				{/if}
				{#if !panelOpen}
					<button type="button" class="open" bind:this={openButton} aria-expanded="false" onclick={() => setPanel(true)}>Map options</button>
				{/if}
			</div>
			<section class="strip" class:shut={!keyOpen} aria-label="Totals and key">
				<p>
					<b>{loaded ? fmt(shown.length) : '…'}</b> 311 complaints<br />
					<span>{span}.{#if part && end === months.length - 1}{` ${monthName(months[end])} is not finished.`}{/if}<br /></span>
					<strong>{fmt(c.liquor_active)}</strong> active liquor licenses, <strong>{fmt(c.liquor_pending)}</strong> pending{#if unmapped}<span>{`. ${fmt(unmapped)} of them have no spot on the map`}</span>{/if}
				</p>
				{#if !sheet && keyOpen}<MonthBars {months} n={bars} a={from} b={end} {part} onpick={pickMonths} />{/if}
				<ul>
					{#each RECORD_ROWS.filter((r) => on[r[0]]) as [k, , words] (k)}<li><i class="sw" class:hollow={SOURCE_HOLLOW.includes(k)} style="--c:{SOURCE_COLOR[k]}"></i>{words}</li>{/each}
					{#each PLACES.filter((r) => on[r[0]]) as [k, , words] (k)}<li><i class="sw" style="--c:{SW_COLOR[k]}"></i>{words}</li>{/each}
					{#each C311_GROUPS.filter((g) => on[g.key]) as g (g.key)}<li><i class="sw" style="--c:{g.color}"></i>311 {g.key}</li>{/each}
					{#each LICENSE_GROUPS.filter((g) => on[g.ringKey]) as g (g.key)}<li><i class="sw ring" class:dashed={g.key === 'cannabis'} style="--c:{RING_COLOR[g.key]}"></i>{g.short} ring</li>{/each}
					{#if up}<li>One disk is one complaint.{#if tall}{whole ? ' Disks are squeezed so the tallest column fits.' : ' ↑ means the column goes on past the screen.'}{/if}</li>{/if}
				</ul>
				<button type="button" class="shut-key" aria-expanded={keyOpen} aria-label={keyOpen ? 'Hide the totals and key' : 'Show the totals and key'} onclick={async () => { keyOpen = !keyOpen; await tick(); map?.resize(); }}>{keyOpen ? 'Hide' : 'Show'}</button>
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
			<fieldset class="part dates">
				<legend>Dates of 311 complaints</legend>
				<label for="from">From</label>
				<select id="from" value={from} onchange={(e) => pickMonths(+e.currentTarget.value, end)}>{#each months as k, i (k)}<option value={i}>{monthName(k)}</option>{/each}</select>
				<label for="to">To</label>
				<select id="to" value={end} onchange={(e) => pickMonths(from, +e.currentTarget.value)}>{#each months as k, i (k)}<option value={i}>{monthName(k)}</option>{/each}</select>
				<p>Dates change 311 complaints only. The data goes through {dayName(m.complaints_311.through)}.</p>
			</fieldset>
			<div class="part">
				<h2>What the map shows</h2>
				{#each RECORDS as g (g.h)}
					<fieldset data-group={g.h}>
						<legend>{g.h}</legend>
						{#each g.rows as [k, words] (k)}{@render row(k, words, SOURCE_COLOR[k], SOURCE_HOLLOW.includes(k) ? 'hollow' : '', c[k])}{/each}
						{#if g.h === 'Liquor' && expiring}<p>{fmt(expiring)} active license{expiring === 1 ? ' comes' : 's come'} up for renewal in the next six months.</p>{/if}
					</fieldset>
				{/each}
				<fieldset data-group="311">
					<legend>311 complaints</legend>
					{#each C311_GROUPS as g (g.key)}{@render row(g.key, g.label, g.color, '', loaded ? kinds[g.key] : '')}{/each}
					<label for="dots">On a flat map, show</label>
					<select id="dots" bind:value={dots} onchange={changed}>
						<option value="sized">A circle for each spot, bigger for more</option>
						<option value="dots">A dot for each complaint</option>
					</select>
				</fieldset>
				<fieldset data-group="places">
					<legend>Schools and worship</legend>
					{#each PLACES as [k, words, , count] (k)}{@render row(k, words, SW_COLOR[k], '', c[count])}{/each}
				</fieldset>
				<fieldset data-group="rings">
					<legend>{RING_LAYER_NAME}</legend>
					{#each LICENSE_GROUPS as g (g.key)}
						{@render row(g.ringKey, `${g.short} rings`, RING_COLOR[g.key], g.key === 'cannabis' ? 'ring dashed' : 'ring', '')}
						<ul class="rules">{#each groupRingSpecs(data.ring_ft, g.key) as r (r.key)}<li>{ringLegendText(r)}</li>{/each}</ul>
					{/each}
					<p>{sharedNote} {RING_NOTE} Tap one school or house of worship to see only its rings.</p>
				</fieldset>
				<button type="button" class="plain" onclick={reset}>Reset to default</button>
			</div>
			<div class="part"><button type="button" class="plain" onclick={(e) => report?.open(e.currentTarget)}>Report a data problem</button></div>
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
					just outside the line, within about {data.sw_buffer_ft} feet; the counts are for inside it.
					{RING_NO_LIQUOR_500} {RING_LIST_NOTE}
				</p>
				<p>
					Street events have no spot in the City's data, so they are only on the List. An address near a
					district line is in both districts, so do not add districts together.
				</p>
				<p>
					SLAM's files for this district, updated <time datetime={m.data_fetched}>{fmtStamp(m.data_fetched)}</time>, from:
					{#each ['liquor_active', 'liquor_pending', 'liquor_inactive', 'cannabis_retail', 'cannabis_license', 'dining_out', 'complaints_311', 'schools', 'worship'] as k, i (k)}{i ? '; ' : ''}<a href={m.sources[k].url}>{m.sources[k].name}</a>{/each}.
					BetaNYC modified this data: records are placed on the map, sorted into districts and grouped. Facts
					only: SLAM does not make legal determinations, and it is not an official City or State record.
				</p>
				<p>{basemapLine} Address search: the City's <a href="https://geosearch.planninglabs.nyc/">GeoSearch</a>; what you type is sent there.</p>
			</details>
		</aside>
	{/if}
	</div>
	<ReportProblem bind:this={report} slug={data.slug} />
</div>

<style>
	/* The full-screen map's own styles are in #lib/fullmap.css. */
	.tilt { font-weight: 700; }
	.tools .tilt[aria-pressed='true'] { background: var(--blue); color: #fff; }
	.card :global(:is(.near-card, .panel)) { max-height: none; margin: 0; padding: 0; border: 0; overflow: visible; }
	.card :global(:is(.near-card, .panel):focus-visible) { outline-offset: 2px; }
	.card { max-height: min(70%, 460px); }
	.panel { position: relative; }
	.panel h2 { margin: 0 44px 4px 0; font-size: 1.15rem; }
	.panel p { margin: 4px 0; }
	.panel h2 + p { margin-right: 44px; }
	.close { position: absolute; top: -6px; right: -8px; width: 44px; height: 44px; padding: 0; border: 0; background: none; font-size: 1.4rem; line-height: 1; }
	.panel .go { margin-top: 8px; border: 0; }
	.tag { position: absolute; z-index: 2; min-width: 44px; height: 44px; padding: 0; border: 0; background: none; transform: translate(-50%, -50%); font-size: 13px; font-weight: 700; color: #1f2937; text-shadow: 0 0 3px #fff, 0 0 3px #fff, 0 0 3px #fff, 0 0 5px #fff; white-space: nowrap; }
	#tower { position: absolute; z-index: 3; top: 10px; left: 64px; min-height: 44px; padding: 0 12px; border: 1px solid var(--line); border-radius: 4px; background: #fff; color: var(--blue); font-weight: 700; }

	.strip strong { color: var(--blue); }
	/* With the options open beside a small map, the key needs the room more than the bars do. */
	@media (min-width: 768px) and (max-width: 1150px) { .app:has(aside) .strip :global(.months) { display: none; } }
	.sw { flex: none; width: 14px; height: 14px; border: 1.5px solid #fff; border-radius: 50%; box-shadow: 0 0 0 1px #767676; background: var(--c); }
	.sw.hollow, .sw.ring { border: 3px solid var(--c); background: #fff; }
	.sw.ring { border-width: 2px; }
	.sw.dashed { border-style: dashed; }

	fieldset { min-width: 0; margin: 0; padding: 0; border: 0; }
	fieldset.part { padding: 12px 0; border-bottom: 1px solid #7f9fd0; }
	legend { padding: 8px 0 2px; font: 700 14px var(--font-head); }
	.part > h2, .dates legend { font-size: 15px; }
	.dates { display: grid; grid-template-columns: 44px 1fr; align-items: center; gap: 6px; }
	.dates label { margin: 0; font: inherit; font-weight: 600; }
	.dates p { grid-column: 1 / -1; font-size: 13px; }
	.k { display: flex; align-items: center; gap: 9px; min-height: max(32px, var(--h)); cursor: pointer; }
	.k input { flex: none; width: 20px; height: 20px; margin: 0; accent-color: #14305e; }
	.k b { margin-left: auto; font-variant-numeric: tabular-nums; }
	fieldset > label[for] { display: block; margin: 6px 0 4px; font-weight: 600; }
	.rules { margin: 0 0 6px; padding: 0 0 0 48px; font-size: 13px; }
	fieldset > p { margin: 6px 0; font-size: 13px; }
	.plain { width: 100%; min-height: 44px; margin-top: 10px; border: 1px solid #fff; border-radius: 4px; background: transparent; color: #fff; font-weight: 700; }
	.plain:hover { background: #fff; color: var(--blue); }

	@media (min-width: 768px) and (max-height: 599px) {
		.card { max-height: calc(100% - 74px); }
	}
	@media (max-width: 767px) {
		/* Never as tall as the five buttons beside it. */
		.card { max-height: max(180px, min(58%, 100% - 330px)); }
		#tower { left: 10px; }
		.strip p { min-height: 0; }
	}
	@media (max-width: 767px) and (max-height: 699px) {
		/* Three buttons beside find and Near me: two rows, so an open card has room. */
		.tools.four button:nth-child(1) { grid-area: 1 / 2; }
		.tools.four button:nth-child(2) { grid-area: 2 / 2; }
		.tools.four .tilt { grid-area: 1 / 3; }
		.tools.four .find { grid-area: 1 / 1; }
		.tools.four .aim { grid-area: 2 / 1; }
		.card { max-height: max(180px, min(64%, 100% - 186px)); }
	}
	@media (max-width: 767px) and (max-height: 599px) { .card { max-height: calc(100% - 186px); } }
	@media print { .app { position: static; height: auto; } .app :global(aside), .tools, .open { display: none; } }
</style>
