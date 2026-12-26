<script>
	// A district's map (#141, #142): a map that fills the window, in the same shape as the front page. Every
	// layer has its own switch in Map options, the strip at the bottom has the totals and the key, and tapping
	// anything opens a card. The link keeps the view, the layers, the dates and the open card.
	// This page only puts the parts together: the records and counts (#lib/districtData.svelte.js), the map and its
	// layers (#lib/districtView.js, #lib/layers), the link (#lib/mapState.js, #lib/cards.js) and the panels.
	import { onMount, tick, untrack } from 'svelte';
	import { asset, resolve } from '$app/paths';
	import { goto, replaceState } from '$app/navigation';
	import TopBar from '#lib/TopBar.svelte';
	import AddressSearch from '#lib/AddressSearch.svelte';
	import MapHead from '#lib/MapHead.svelte';
	import MapPanel from '#lib/MapPanel.svelte';
	import AreaCard from '#lib/district/AreaCard.svelte';
	import MapOptions from '#lib/district/MapOptions.svelte';
	import Totals from '#lib/district/Totals.svelte';
	import NearMe from '#lib/NearMe.svelte';
	import NearCard from '#lib/NearCard.svelte';
	import ReportProblem from '#lib/ReportProblem.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import MapStatus from '#lib/ui/MapStatus.svelte';
	import MapTools from '#lib/ui/MapTools.svelte';
	import { CLOSE } from '#lib/ui/icons.js';
	import { outlineFile } from '#lib/addressSearch.js';
	import { asSpot, cardOf, matesOf, summary } from '#lib/cards.js';
	import { areas, unpackShapes } from '#lib/cityMap.js';
	import { DistrictData, MISSED } from '#lib/districtData.svelte.js';
	import { handOver, layersOn, mapLink, otherLink, searched, takeOver, typed } from '#lib/districtLink.js';
	import { calm, districtView } from '#lib/districtView.js';
	import { clearPrefs, loadPrefs, parseHash, prefsGate, storePrefs } from '#lib/mapState.js';
	import { FINDING, canCount, countHere, drawYou, nearBox, whereAmI } from '#lib/nearMe.js';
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

	/** The records, the switches and the counts. Another district is another page load. */
	const d = untrack(() => new DistrictData(data.slug, data.manifest));

	let mounted = $state(false);
	let panelOpen = $state(true);
	let searchOpen = $state(false);
	let sheet = $state(false);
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
	/** What was asked for before that: 3D, and the place of a found address. */
	const early = $state({ tilt: false, at: /** @type {[number, number] | null} */ (null) });
	/** Say what a tap did, but never over the news that the map has not loaded. @param {string} words */
	const say = (words) => void (failed || (status = words));

	onMount(() => {
		let gone = false;
		const small = matchMedia('(max-width: 767px)');
		const resized = () => {
			sheet = small.matches;
			if (sheet && (sel || near)) panelOpen = false; // the card and the options do not fit together on a phone
		};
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
		d.first.catch(failing); // said at once, not after the map library is here
		draw(link, () => gone).catch(failing);
		const at = takeOver(data.slug);
		if (at) found(data.slug, at);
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
		const drawn = view.start(data.ring_ft, now(), link, searched(location.search));
		ready = true;
		if (early.at) view.map.jumpTo({ center: early.at, zoom: 17 });
		if (early.tilt) view.tilt();
		early.tilt = false;
		const open = !sel && cardOf(link, d.records, d.places, d.calls);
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
		const { search, hash } = mapLink(view.map, d, sel, up && whole, location.search);
		if (location.hash.slice(1) !== hash || search !== location.search) replaceState(`${location.pathname}${search}#${hash}`, {});
		if (gate.open) storePrefs(localStorage, { on: layersOn(d), c311: d.dots });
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
		await d.flip(k, say);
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
		say('');
		await tick();
		say('Map options are back to how the map first opens.');
	}

	function setTilt() {
		if (ready) say(view?.tilt() ? '3D: 311 complaints stand up in columns, one disk for each complaint.' : 'The map is flat: 311 complaints are circles.');
		else early.tilt = !early.tilt;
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
		if (slug !== data.slug) {
			return at ? handOver(slug, at, () => goto(mapOf(slug))) : go(slug);
		}
		if (!at) return;
		typed.add(at.lon, at.lat);
		// A page nearby stands in for an address with none of its own: `m` is how far away it is (#59).
		const { id: aid, m } = Object.fromEntries(at.href ? new URL(at.href, location.href).searchParams : []);
		const here = /** @type {[number, number]} */ ([at.lon, at.lat]);
		if (ready) view?.map.jumpTo({ center: here, zoom: 17 });
		else early.at = here;
		select({ kind: 'address', typed: true, aid, props: aid && !m ? undefined : { label: at.label, m: +m || null }, at: here });
	}

	/** Another district's map, with the same layers and dates. @param {string} slug */
	const mapOf = (slug) => `${resolve('/[district]/map', { district: slug }).replace(/\/$/, '')}/${otherLink(d, gate.open)}`;
	/** Go there. A full page load: the map starts over. @param {string | null} slug */
	function go(slug) {
		if (!slug) return location.assign(resolve('/', {}));
		if (slug === data.slug) return;
		location.assign(mapOf(slug));
	}

	/** The link to a typed address: only when someone asks for it. */
	const copyLink = () => {
		const { hash } = mapLink(ready ? view?.map : null, d, sel, up && whole, '', true);
		return navigator.clipboard.writeText(`${location.origin}${location.pathname}#${hash}`);
	};

	/** @param {KeyboardEvent} e */
	function onkeydown(e) {
		if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('dialog[open]')) return;
		if (sel) closeCard();
		else if (near) closeNear();
		else if (panelOpen) setPanel(false);
		else if (searchOpen) setSearch(false);
	}

</script>

<svelte:head><title>Map: {data.district.label} — SLAM</title></svelte:head>
<MapHead files={[`${data.slug}/dots.json`, `${data.slug}/c311.json`, outlineFile(data.slug)].map((f) => asset(/** @type {any} */ (f)))} />
<!-- A link to another view of this same map, opened in this tab: the page reads its link once, so start over. -->
<svelte:window {onkeydown} onhashchange={(e) => e.oldURL.split('#')[0] === e.newURL.split('#')[0] && location.reload()} />

{#snippet search()}
	<AddressSearch label="Find an address or neighborhood" placeholder="Like 1650 Bedford Ave" areas={all} onarea={found} />
	<NearMe say={nearSay} onclick={findMe} />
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
				<MapStatus {status} failed={failed || status === OLD} shown={failed || status === MISSED || status === OLD} />
				<MapTools bind:findButton map={() => view?.map} tilt={{ up: up || early.tilt, onclick: setTilt }} find={mounted && !searchIn && !panelOpen} onfind={() => setSearch(true)} onnear={findMe} />
				{#if searchIn === 'map'}
					<section class="float" aria-label="Find">
						<button type="button" class="x" aria-label="Close search" onclick={() => setSearch(false)}><Icon d={CLOSE} /></button>
						{@render search()}
					</section>
				{/if}
				{#if tall && searchIn !== 'map'}
					<button type="button" id="tower" onclick={setWhole}>{whole ? 'Back to big disks' : 'See whole tower'}</button>
				{/if}
				{#if sel}
					<div class="card" bind:this={card}>
						{#if sel.kind === 'area'}
							<AreaCard area={by[sel.props.slug]} here={me.name} onopen={() => go(sel?.props.slug)} onclose={closeCard} />
						{:else}
							<MapPanel {sel} spot={spotNow} {mates} ringFt={data.ring_ft} onpick={select} oncopy={sel.typed ? copyLink : null} onclose={closeCard} />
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
			<Totals {d} {c} {sheet} {up} {tall} {whole} onmonths={pickMonths} onresize={() => view?.map.resize()} />
		</section>
	</main>

	{#if panelOpen}
		<MapOptions bind:panel {d} {c} manifest={m} ringFt={data.ring_ft} bufferFt={data.sw_buffer_ft} {basemapLine} search={searchIn === 'panel' ? search : null}
			onflip={flip} onmonths={pickMonths} onchanged={changed} onreset={reset} onreport={(button) => report?.open(button)} onclose={() => setPanel(false)} />
	{/if}
	</div>
	<ReportProblem bind:this={report} slug={data.slug} />
</div>

<style>
	/* The full-screen map's own styles are in #lib/fullmap.css. */
	.card :global(:is(.near-card, .panel)) { max-height: none; margin: 0; padding: 0; border: 0; overflow: visible; }
	.card :global(:is(.near-card, .panel):focus-visible) { outline-offset: 2px; }
	.card { max-height: min(70%, 460px); }
	.tag { position: absolute; z-index: 2; min-width: 44px; height: 44px; padding: 0; border: 0; background: none; transform: translate(-50%, -50%); font-size: 13px; font-weight: 700; color: #1f2937; text-shadow: 0 0 3px #fff, 0 0 3px #fff, 0 0 3px #fff, 0 0 5px #fff; white-space: nowrap; }
	#tower { position: absolute; z-index: 3; top: 10px; left: 64px; min-height: 44px; padding: 0 12px; border: 1px solid var(--line); border-radius: 4px; background: #fff; color: var(--blue); font-weight: 700; }

	@media (min-width: 768px) and (max-height: 599px) {
		.card { max-height: calc(100% - 74px); }
	}
	@media (min-width: 768px) and (max-height: 479px) {
		#tower { left: 114px; } /* the buttons stand in two columns here */
	}
	@media (max-width: 767px) {
		/* Never as tall as the five buttons beside it. */
		.card { max-height: max(180px, min(58%, 100% - 330px)); }
		#tower { left: 10px; }
	}
	@media (max-width: 767px) and (max-height: 699px) {
		.card { max-height: max(180px, min(64%, 100% - 186px)); }
	}
	@media (max-width: 767px) and (max-height: 599px) { .card { max-height: calc(100% - 186px); } }
	@media print { .app { position: static; height: auto; } .app :global(aside), .app :global(.tools), .open { display: none; } }
</style>
