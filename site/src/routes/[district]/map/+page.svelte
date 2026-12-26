<script>
	// A district's map (#141, #142): a map that fills the window, in the same shape as the front page. Every
	// layer has its own switch in Map options, the strip at the bottom has the totals and the key, and tapping
	// anything opens a card. The link keeps the view, the layers, the dates and the open card.
	// This page only puts the parts together: the records and counts (#lib/districtData.svelte.js), the map and its
	// layers (#lib/districtView.js, #lib/layers), the link (#lib/mapState.js, #lib/cards.js) and the panels.
	import { onMount, tick, untrack } from 'svelte';
	import { asset, resolve } from '$app/paths';
	import { replaceState } from '$app/navigation';
	import TopBar from '#lib/TopBar.svelte';
	import AddressSearch from '#lib/AddressSearch.svelte';
	import MapHead from '#lib/MapHead.svelte';
	import MapPanel from '#lib/MapPanel.svelte';
	import MonthBars from '#lib/MonthBars.svelte';
	import NearMe from '#lib/NearMe.svelte';
	import NearCard from '#lib/NearCard.svelte';
	import ReportProblem from '#lib/ReportProblem.svelte';
	import { outlineFile } from '#lib/addressSearch.js';
	import { asSpot, cardLink, cardOf, matesOf, summary } from '#lib/cards.js';
	import { areas, unpackShapes } from '#lib/cityMap.js';
	import { DistrictData, MISSED } from '#lib/districtData.svelte.js';
	import { calm, districtView } from '#lib/districtView.js';
	import { C311_GROUPS, SOURCE_COLOR, SOURCE_HOLLOW, SW_COLOR, fmtStamp } from '#lib/format.js';
	import { KEYS, buildHash, clearPrefs, loadPrefs, parseHash, prefsGate, storePrefs } from '#lib/mapState.js';
	import { dayName, monthName } from '#lib/months.js';
	import { AIM, FINDING, canCount, countHere, drawYou, nearBox, nearSomeone, whereAmI } from '#lib/nearMe.js';
	import { LICENSE_GROUPS, RING_COLOR, RING_COLOR_NOTE, RING_LAYER_NAME, RING_LIST_NOTE, RING_NOTE, RING_NO_LIQUOR_500, RING_SHARED_LINE, groupRingSpecs, ringLegendText, ringSharedNote, ringSpecs } from '#lib/rings.js';
	import { OLD, load, sayWhy } from '#lib/siteData.js';
	import { streetFiles } from '#lib/streetMap.js';
	import '#lib/fullmap.css';

	/** @typedef {import('#lib/cards.js').Sel} Sel */
	/** @type {{data: any}} */
	let { data } = $props();
	const m = $derived(data.manifest);
	const c = $derived(data.district.counts);
	const all = $derived(areas(m.districts));
	const by = $derived(Object.fromEntries(all.map((a) => [a.slug, a])));
	const me = $derived(by[data.slug]);
	const fmt = (/** @type {number} */ n) => n.toLocaleString('en-US');

	/** The record layers: key, words in Map options, words in the key. */
	const RECORDS = [
		{ h: 'Liquor', rows: [['liquor_active', 'Active licenses', 'Liquor'], ['liquor_pending', 'Pending applications', 'Liquor, pending'], ['liquor_inactive', 'Past licenses', 'Liquor, past']] },
		{ h: 'Cannabis', rows: [['cannabis_retail', 'Registered retail dealers', 'Cannabis shop'], ['cannabis_license', 'Licenses, issued or in process', 'Cannabis license']] },
		{ h: 'Outdoor dining', rows: [['dining_out', 'Outdoor dining permits', 'Outdoor dining']] }
	];
	const RECORD_ROWS = RECORDS.flatMap((g) => g.rows);
	const PLACES = [['school', 'Schools (K-12)', 'School', 'schools'], ['worship', 'Houses of worship', 'House of worship', 'worship'], ['religious', 'Other religious property', 'Other religious', 'religious']];

	/** The records, the switches and the counts. Another district is another page load. */
	const d = untrack(() => new DistrictData(data.slug, data.manifest));
	/** Records the State lists here with no usable spot. */
	const unmapped = $derived(d.loaded ? c.liquor_active - d.mapped.liquor_active + c.liquor_pending - d.mapped.liquor_pending : 0);
	const sharedNote = $derived(ringSharedNote(ringSpecs(data.ring_ft, { liquor: d.on.rings_liquor, cannabis: d.on.rings_cannabis })));

	let mounted = $state(false);
	let panelOpen = $state(true);
	let searchOpen = $state(false);
	let sheet = $state(false);
	let keyOpen = $state(true);
	let status = $state('Loading map…');
	let failed = $state(false);
	let basemapLine = $state('');
	/** The map is tilted, so 311 stands in columns; `tall`: too short to show the tallest one; `whole`: all of them squeezed until it fits. */
	let up = $state(false), tall = $state(false), whole = $state(false);
	/** @type {import('#lib/columns.js').Tag[]} */
	let tags = $state.raw([]);
	const searchIn = $derived(!mounted ? '' : panelOpen && !sheet ? 'panel' : searchOpen && !panelOpen ? 'map' : '');
	/** Layers from a link are shown, not saved, until the person changes something (#118). */
	let gate = prefsGate(null);

	/** What the card shows. @type {Sel | null} */
	let sel = $state.raw(null);
	/** The complaints at the open 311 spot, for the dates and kinds that are on now. */
	const spotNow = $derived.by(() => (sel?.kind === 'c311point' && sel.at ? summary(d.shown, sel.at) : null));
	const mates = $derived(matesOf(sel, d.on, d.records, d.places));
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
	/** @type {ReturnType<typeof districtView> | undefined} */ let view;
	/** The districts around this one, once they are here. @type {import('#lib/layers/ground.js').Now['others']} */ let others = null;
	/** @type {{remove: () => void} | null} */ let you = null;
	/** What to focus again when the card closes. @type {Element | null} */ let cameFrom = null;
	/** The layers are on the map. */
	let ready = false;

	onMount(() => {
		let gone = false;
		const small = matchMedia('(max-width: 767px)');
		const resized = () => (sheet = small.matches);
		resized();
		small.addEventListener('change', resized);
		panelOpen = matchMedia('(min-width: 768px) and (min-height: 600px)').matches;
		mounted = true;
		const link = parseHash(location.hash);
		gate = prefsGate(link.on);
		d.open(link, loadPrefs(localStorage));
		const failing = (/** @type {any} */ err) => {
			console.warn('SLAM map error:', err);
			failed = true;
			status = sayWhy(err, 'The map has not loaded. The List tab has the same places as text.');
		};
		const slow = setTimeout(() => !ready && failing('slow'), 20_000);
		draw(link, () => gone).catch(failing);
		return () => {
			gone = true;
			ask++;
			clearTimeout(slow);
			small.removeEventListener('change', resized);
			view?.map.remove();
		};
	});

	/** How things are now, for the map. */
	const now = () => ({ on: d.on, dots: d.dots, shown: d.shown, records: d.records, places: d.places, sel, others });

	/** @param {import('#lib/mapState.js').MapState} link @param {() => boolean} gone */
	async function draw(link, gone) {
		// The district's own files do not wait for the map, or the map for them (d.open started them).
		const [files, outline] = await Promise.all([streetFiles(), load(outlineFile(data.slug))]);
		if (gone()) return;
		view = districtView(files, container, outline, {
			note: (line) => (basemapLine = line),
			up: (yes) => (up = yes),
			tall: (yes) => (tall = yes),
			tags: (list) => (tags = list),
			room,
			width: () => container.clientWidth - covered(),
			keepOff
		});
		await Promise.all([d.first, view.styled]);
		await tick();
		if (gone()) return;
		whole = link.whole;
		const drawn = view.start(data.ring_ft, now(), link, searched());
		ready = true;
		const open = cardOf(link, d.records, d.places, d.calls);
		if (open) select(open, false);
		view.map.on('moveend', writeState);
		view.map.on('click', tapped);
		writeState();
		if (near) drawNear();
		await drawn;
		if (gone()) return;
		failed = false;
		status = 'Map loaded. Tap anything on it to see its details.';
		await view.streets; // the names of the districts around this one can wait for the streets
		const shapes = await load('shapes.json').then(unpackShapes).catch(() => null);
		if (gone() || !shapes) return;
		others = { shapes: shapes.features.filter((f) => f.properties.slug !== data.slug), name: (slug) => by[slug]?.name ?? '' };
		view.update(now());
	}

	/** ?lon=&lat=, from an address search on another page (#59). @returns {[number, number] | null} */
	function searched() {
		const q = new URLSearchParams(location.search);
		const at = /** @type {[number, number]} */ ([Number(q.get('lon')), Number(q.get('lat'))]);
		return q.has('lon') && q.has('lat') && at.every(Number.isFinite) && Math.abs(at[0] + 74) < 1 && Math.abs(at[1] - 40.7) < 1 ? at : null;
	}

	/** Boxes over the map that no number may be under. */
	function keepOff() {
		const at = container.getBoundingClientRect();
		return [...document.querySelectorAll('.tools, .stage .float, .stage .card, .stage .open, #tower, aside')].map((e) => {
			const r = e.getBoundingClientRect();
			return { left: r.left - at.left, right: r.right - at.left, top: r.top - at.top, bottom: r.bottom - at.top };
		});
	}
	/** How much of the right side Safari's own buttons cover, in pixels. */
	const covered = () => parseFloat(getComputedStyle(container).getPropertyValue('--r')) || 0;
	/** Room around what the map shows, for whatever floats over it now. */
	function room() {
		if (!sheet) return { top: 30, left: 70, right: 30, bottom: 40 };
		return { top: 24, left: 20, right: 24 + covered(), bottom: Math.min((card?.offsetHeight ?? 0) + 76, container.offsetHeight * 0.6) };
	}

	/** Put the view, layers, dates and open card in the link, and save the layer choices (#75). */
	function writeState() {
		if (!ready || !view) return;
		const { map } = view;
		const { lng, lat } = map.getCenter();
		const list = KEYS.filter((k) => d.on[k]);
		const hash = buildHash({
			// After Near me, a link never says the map is close to that person (#156).
			view: nearSomeone(lng, lat) ? null : { z: map.getZoom(), lat, lon: lng, pitch: map.getPitch(), bearing: map.getBearing() },
			whole: up && whole,
			on: list,
			c311: d.dots,
			from: d.from ? d.months[d.from] : null,
			to: d.end < d.months.length - 1 ? d.months[d.end] : null,
			...cardLink(sel, d.records, d.places, nearSomeone)
		});
		// Nor does the ?lon=&lat= of an address searched near them.
		const looked = searched();
		const search = looked && nearSomeone(...looked) ? '' : location.search;
		if (location.hash.slice(1) !== hash || search !== location.search) replaceState(`${location.pathname}${search}#${hash}`, {});
		if (gate.open) storePrefs(localStorage, { on: list, c311: d.dots });
	}

	/** Something in Map options changed. */
	async function changed() {
		gate.touch();
		await tick();
		view?.update(now());
		writeState();
	}
	/** @param {string} k */
	async function flip(k) {
		await d.flip(k, (words) => (status = words));
		changed();
	}
	/** @param {number} a @param {number} b */
	function pickMonths(a, b) {
		d.pickMonths(a, b);
		changed();
	}
	/** "Reset to default" (#114): layers, 311 style and dates as the map first opens. The view stays. */
	async function reset() {
		d.reset();
		await changed();
		clearPrefs(localStorage);
		status = '';
		await tick();
		status = 'Map options are back to how the map first opens.';
	}

	function setTilt() {
		if (ready) status = view?.tilt() ? '3D: 311 complaints stand up in columns, one disk for each complaint.' : 'The map is flat: 311 complaints are circles.';
	}
	function setWhole() {
		whole = !whole;
		const top = view?.seeWhole(whole);
		if (top) status = `The tallest column is ${fmt(top.n)} complaints at ${top.s || 'one spot'}.`;
		else writeState();
	}

	/** @param {any} e */
	function tapped(e) {
		const finger = e.originalEvent?.pointerType === 'touch' || matchMedia('(pointer: coarse)').matches;
		const hit = view?.under(e.point, finger ? 14 : 5);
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
		view?.update(now());
		await tick();
		if (next?.kind === 'area') document.getElementById('panel-h')?.focus(); // MapPanel does this for the rest
		if (ready) view?.map.resize();
		if (move && next?.at && ready && view && card) {
			// Only as far as needed: a card must not cover what it is about.
			const q = view.map.project(next.at), at = container.getBoundingClientRect(), box = card.getBoundingClientRect();
			const x = q.x + at.left, y = q.y + at.top;
			if (x > box.left - 16 && x < box.right + 16 && y > box.top - 16 && y < box.bottom + 16) {
				const above = box.top - at.top;
				view.map.easeTo({ center: next.at, offset: sheet || above > 180 ? [0, above / 2 - at.height / 2] : [(box.left - at.left) / 2 - at.width / 2, 0], duration: calm() ? 0 : 400 });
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
			nearSay = sayWhy(err, /** @type {Error} */ (err).message);
		}
	}

	/** Put the dot on the map and move there. Someone in another district is not on this map. */
	async function drawNear() {
		you?.remove();
		you = null;
		await tick();
		if (!ready || !near || !view) return; // draw() calls this again
		view.map.resize();
		writeState(); // the link may already say the map is here
		if (near.here.slug !== data.slug) return;
		you = drawYou(view.map, view.Marker, near.here, 'records-edge');
		view.map.fitBounds(nearBox(near.here), { padding: room(), maxZoom: 17, duration: calm() ? 0 : 700 });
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
		view?.map.resize();
		view?.placeNumbers(); // none under the open options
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
		if (ready) view?.map.jumpTo({ center: here, zoom: 17 });
		select({ kind: 'address', aid, props: aid && !m ? undefined : { label: at.label, m: +m || null }, at: here });
	}

	/** Another district's map, with the same layers and dates. A full page load: the map starts over.
	 * @param {string | null} slug @param {{lon: number, lat: number}} [at] */
	function go(slug, at) {
		if (!slug) return location.assign(resolve('/', {}));
		if (slug === data.slug) return;
		const q = at ? `?${new URLSearchParams({ lon: at.lon.toFixed(6), lat: at.lat.toFixed(6) })}` : '';
		const hash = buildHash({ view: null, on: gate.open ? null : KEYS.filter((k) => d.on[k]), c311: gate.open ? null : d.dots, from: d.from ? d.months[d.from] : null, to: d.end < d.months.length - 1 ? d.months[d.end] : null });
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
<MapHead files={[`${data.slug}/dots.json`, `${data.slug}/c311.json`, outlineFile(data.slug)].map((f) => asset(/** @type {any} */ (f)))} />
<!-- A link to another view of this same map, opened in this tab: the page reads its link once, so start over. -->
<svelte:window {onkeydown} onhashchange={(e) => e.oldURL.split('#')[0] === e.newURL.split('#')[0] && location.reload()} />

{#snippet icon(/** @type {string} */ d)}<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path {d} /></svg>{/snippet}

{#snippet search()}
	<AddressSearch label="Find an address or neighborhood" placeholder="Like 1650 Bedford Ave" areas={all} onarea={found} />
	<NearMe say={nearSay} onclick={findMe} />
{/snippet}

{#snippet row(/** @type {string} */ k, /** @type {string} */ words, /** @type {string} */ color, /** @type {string} */ shape, /** @type {string | number} */ n)}
	<label class="k">
		<input type="checkbox" bind:checked={d.on[k]} onchange={() => flip(k)} />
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
					<button type="button" class="tag" style="left:{t.x}px;top:{t.y}px" aria-label="{fmt(t.c.n)} complaints at {t.c.s || 'one spot'}" onclick={() => select(asSpot(d.shown, [t.c.lon, t.c.lat]))}>{fmt(t.c.n)}{t.past ? ' ↑' : ''}</button>
				{/each}
				<p class="status" class:shown={failed || status === MISSED || status === OLD} role="status">{status}{#if failed || status === OLD} <button class="btn" type="button" onclick={() => location.reload()}>Try again</button>{/if}</p>
				<div class="tools" class:four={mounted && !searchIn && !panelOpen} role="group" aria-label="Zoom, 3D and find">
					<button type="button" aria-label="Zoom in" onclick={() => view?.map.zoomIn()}>{@render icon('M12 5v14M5 12h14')}</button>
					<button type="button" aria-label="Zoom out" onclick={() => view?.map.zoomOut()}>{@render icon('M5 12h14')}</button>
					<button type="button" class="tilt" aria-pressed={up} title="Stand the 311 complaints up in columns" onclick={setTilt}>3D</button>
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
					<b>{d.loaded ? fmt(d.shown.length) : '…'}</b> 311 complaints<br />
					<span>{d.span}.{#if d.part && d.end === d.months.length - 1}{` ${monthName(d.months[d.end])} is not finished.`}{/if}<br /></span>
					<strong>{fmt(c.liquor_active)}</strong> active liquor licenses, <strong>{fmt(c.liquor_pending)}</strong> pending{#if unmapped}<span>{`. ${fmt(unmapped)} of them have no spot on the map`}</span>{/if}
				</p>
				{#if !sheet && keyOpen}<MonthBars months={d.months} n={d.bars} a={d.from} b={d.end} part={d.part} onpick={pickMonths} />{/if}
				<ul>
					{#each RECORD_ROWS.filter((r) => d.on[r[0]]) as [k, , words] (k)}<li><i class="sw" class:hollow={SOURCE_HOLLOW.includes(k)} style="--c:{SOURCE_COLOR[k]}"></i>{words}</li>{/each}
					{#each PLACES.filter((r) => d.on[r[0]]) as [k, , words] (k)}<li><i class="sw" style="--c:{SW_COLOR[k]}"></i>{words}</li>{/each}
					{#each C311_GROUPS.filter((g) => d.on[g.key]) as g (g.key)}<li><i class="sw" style="--c:{g.color}"></i>311 {g.key}</li>{/each}
					{#each LICENSE_GROUPS.filter((g) => d.on[g.ringKey]) as g (g.key)}<li><i class="sw ring" class:dashed={g.key === 'cannabis'} style="--c:{RING_COLOR[g.key]}"></i>{g.short} ring</li>{/each}
					{#if up}<li>One disk is one complaint.{#if tall}{whole ? ' Disks are squeezed so the tallest column fits.' : ' ↑ means the column goes on past the screen.'}{/if}</li>{/if}
				</ul>
				<button type="button" class="shut-key" aria-expanded={keyOpen} aria-label={keyOpen ? 'Hide the totals and key' : 'Show the totals and key'} onclick={async () => { keyOpen = !keyOpen; await tick(); view?.map.resize(); }}>{keyOpen ? 'Hide' : 'Show'}</button>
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
				<select id="from" value={d.from} onchange={(e) => pickMonths(+e.currentTarget.value, d.end)}>{#each d.months as k, i (k)}<option value={i}>{monthName(k)}</option>{/each}</select>
				<label for="to">To</label>
				<select id="to" value={d.end} onchange={(e) => pickMonths(d.from, +e.currentTarget.value)}>{#each d.months as k, i (k)}<option value={i}>{monthName(k)}</option>{/each}</select>
				<p>Dates change 311 complaints only. The data goes through {dayName(m.complaints_311.through)}.</p>
			</fieldset>
			<div class="part">
				<h2>What the map shows</h2>
				{#each RECORDS as g (g.h)}
					<fieldset data-group={g.h}>
						<legend>{g.h}</legend>
						{#each g.rows as [k, words] (k)}{@render row(k, words, SOURCE_COLOR[k], SOURCE_HOLLOW.includes(k) ? 'hollow' : '', c[k])}{/each}
						{#if g.h === 'Liquor' && d.expiring}<p>{fmt(d.expiring)} active license{d.expiring === 1 ? ' comes' : 's come'} up for renewal in the next six months.</p>{/if}
					</fieldset>
				{/each}
				<fieldset data-group="311">
					<legend>311 complaints</legend>
					{#each C311_GROUPS as g (g.key)}{@render row(g.key, g.label, g.color, '', d.loaded ? d.kinds[g.key] : '')}{/each}
					<label for="dots">On a flat map, show</label>
					<select id="dots" bind:value={d.dots} onchange={changed}>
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
