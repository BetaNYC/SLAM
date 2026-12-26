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
	import { FINDING, drawYou, whereAmI } from '#lib/nearMe.js';
	import CityCard from '#lib/city/CityCard.svelte';
	import CityList from '#lib/city/CityList.svelte';
	import CityOptions from '#lib/city/CityOptions.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import MapStatus from '#lib/ui/MapStatus.svelte';
	import MapTools from '#lib/ui/MapTools.svelte';
	import { CLOSE } from '#lib/ui/icons.js';
	import MapHead from '#lib/MapHead.svelte';
	import { cityAreas } from '#lib/layers/cityAreas.js';
	import { load, sayWhy } from '#lib/siteData.js';
	import { drawn, streetFiles, streetMap } from '#lib/streetMap.js';
	import { MEASURES, RAMP, PARK, PIN, keyWords, areas, bounds, unpackShapes } from '#lib/cityMap.js';
	import '#lib/fullmap.css';

	/** @type {{data: any}} */
	let { data } = $props();
	const m = $derived(data.manifest);
	const all = $derived(areas(m.districts));
	const by = $derived(Object.fromEntries(all.map((a) => [a.slug, a])));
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
	/** @type {ReturnType<typeof cityAreas> | undefined} */ let layers;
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
		const resized = () => {
			sheet = small.matches;
			if (sheet && picked) panelOpen = false; // the card and the options do not fit together on a phone
		};
		resized();
		small.addEventListener('change', resized);
		panelOpen = roomy.matches;
		// On a very short screen the open search box would cover the city: it starts as a button.
		searchOpen = !matchMedia('(max-width: 767px) and (max-height: 575px)').matches;
		mounted = true;
		onList = location.hash === '#list';
		k = Math.max(0, MEASURES.findIndex((x) => x.key === new URLSearchParams(location.search).get('show')));
		const noMap = (/** @type {any} */ err) => {
			failed = true;
			status = sayWhy(err, 'The map has not loaded. The List tab has the same numbers.');
		};
		const slow = setTimeout(() => !ready && noMap(null), 20_000);
		draw(() => cancelled).catch((err) => {
			console.warn('SLAM map error:', err);
			noMap(err);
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
		const [files, geo] = await Promise.all([streetFiles(), load('shapes.json').then(unpackShapes)]);
		if (cancelled()) return;
		Marker = files.ml.Marker;
		shapes = Object.fromEntries(geo.features.map((/** @type {any} */ f) => [f.properties.slug, f.geometry]));
		const street = streetMap(files, { container, bounds: bounds(Object.values(shapes)), fitBoundsOptions: { padding: room() }, minZoom: 8, maxPitch: 0, dragRotate: false }, {
			note: (line) => (basemapLine = line),
			swapped: (m) => m.once('styledata', () => layers?.hideNames())
		});
		map = street.map;
		map.touchZoomRotate.disableRotation();
		await street.styled;
		if (cancelled()) return;
		layers = cityAreas(map, geo, all);
		layers.add(street.font());
		ready = true;
		paint();
		map.on('click', (/** @type {any} */ e) => {
			const slug = layers?.at(e.point);
			if (slug) choose(slug);
		});
		map.on('mousemove', (/** @type {any} */ e) => {
			const a = by[layers?.at(e.point) ?? ''];
			map.getCanvas().style.cursor = a ? 'pointer' : '';
			map.getCanvas().title = a ? `${a.name}, ${a.hood}: ${fmt(a.n[k])} ${measure.words}` : '';
		});
		mark();
		if (picked) show(picked);
		await drawn(map, ['cd', 'cd-at']);
		if (cancelled()) return;
		failed = false;
		status = 'Map loaded.';
	}

	/** Show the count and the district that are picked now. */
	const paint = () => ready && layers?.update(k, picked);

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
		paint();
		await show(slug);
		card?.focus({ preventScroll: true });
	}

	async function closeCard() {
		picked = null;
		at = undefined;
		mark();
		paint();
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
			paint();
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
			nearSay = sayWhy(err, /** @type {Error} */ (err).message);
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

</script>

<svelte:head>
	<title>SLAM</title>
	<!-- With no JavaScript there is no map: show the list, whose links are the districts' own pages. -->
	<noscript><style>#map, #tab-map, #tab-list { display: none !important } #list { display: block !important }</style></noscript>
</svelte:head>
<MapHead files={[asset(/** @type {any} */ ('shapes.json'))]} />
<svelte:window {onhashchange} {onkeydown} />

{#snippet search()}
	<AddressSearch label="Find an address or neighborhood" placeholder="Like 1650 Bedford Ave" areas={all} onarea={choose} />
	<NearMe say={nearSay} onclick={near} />
{/snippet}

<div class="app fullmap" class:mounted>
	<a class="skip" href="#list">Skip to the list of districts</a>
	<TopBar title="what is licensed, pending and permitted in each community district" districts={m.districts} slug={picked} current={onList ? 'list' : 'map'} map="#map" list="#list" onpick={(s) => (s ? choose(s) : closeCard())} />

	<div class="under">
	<main>
		<section id="list" aria-labelledby="list-h">
			<CityList {all} manifest={m} {basemapLine} />
		</section>

		<section id="map" aria-label="Map of the city">
			<div class="stage">
				<div class="map" bind:this={container} role="region" aria-label="Map of New York City's community districts. The List tab has the same numbers as text."></div>
				<MapStatus {status} {failed} />
				<MapTools bind:findButton map={() => map} find={mounted && !searchIn && !panelOpen} onfind={() => setSearch(true)} onnear={near} />
				{#if searchIn === 'map'}
					<section class="float" aria-label="Find" bind:this={floating}>
						<button type="button" class="x" aria-label="Close search" onclick={() => setSearch(false)}><Icon d={CLOSE} /></button>
						{@render search()}
						<p>Or tap a district on the map.</p>
					</section>
				{/if}
				{#if area}
					<CityCard bind:card {area} {at} onclose={closeCard} />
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
		<CityOptions bind:panel {all} {k} {picked} manifest={m} {basemapLine} search={searchIn === 'panel' ? search : null} onshade={shadeBy} onpick={(slug) => choose(slug)} onclose={() => setPanel(false)} />
	{/if}
	</div>
</div>

<style>
	/* The full-screen map's own styles are in #lib/fullmap.css. Here: two views of one page, where #list
	   shows the list and anything else the map. */
	#list { display: none; flex: 1; min-height: 0; overflow-y: auto; background: #fff; }
	#list:target { display: block; }
	#list:target ~ :global(#map), .app:has(#list:target) :global(aside) { display: none; }
	.strip i { width: 26px; height: 14px; border: 1px solid #767676; }
	@media print {
		.app { position: static; height: auto; display: block; overflow: visible; }
		.app :global(#map), .app :global(aside) { display: none !important; }
		#list { display: block !important; overflow: visible; }
	}
</style>
