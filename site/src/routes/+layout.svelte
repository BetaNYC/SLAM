<script>
	import favicon from '#lib/assets/favicon.svg';
	import { version } from '$app/env';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { afterNavigate, goto } from '$app/navigation';
	import { fmtStamp } from '#lib/format.js';
	import AddressSearch from '#lib/AddressSearch.svelte';
	import TopBar from '#lib/TopBar.svelte';
	import { handOver } from '#lib/districtLink.js';
	import { areas } from '#lib/cityMap.js';
	import './app.css';

	/** @type {{children: import('svelte').Snippet, data: any}} */
	let { children, data } = $props();
	const m = $derived(data.manifest);
	// A page opened from another one gets only its data, and that can be from a newer build than this code and the files
	// it would load (#170). Then nothing of it is shown and the whole page loads: that is all from one build.
	const mixed = $derived(data.build !== version);
	$effect(() => {
		if (mixed) location.reload();
	});
	// The What's changed page ships with no SvelteKit client (csr = false in its +page.js).
	const noClient = $derived(page.route.id === '/whats-changed');
	const about = $derived(page.route.id === '/about');
	/** Pages to read, in the style guide's sizes (app.css). */
	const reading = $derived(noClient || about || page.route.id === '/glossary');
	const TABS = /** @type {const} */ ({ '/about': 'about', '/glossary': 'glossary', '/[district]': 'list' });
	const current = $derived(TABS[/** @type {keyof typeof TABS} */ (page.route.id)] ?? '');
	/** The district this page is about, if it is about one. */
	const slug = $derived(page.route.id === '/[district]' ? page.data.slug : null);
	/** The bar's menu: another district's list from a list, its map from anywhere else. @param {string | null} s */
	const pick = (s) => goto(!s ? resolve('/', {}) : resolve(slug ? '/[district]' : '/[district]/map', { district: s }));
	/** What the search found: a district opens as the menu would, an address its own page, and an address with
	 * nothing on file its spot on the map. @param {string} s @param {import('#lib/districtLink.js').Found} [at] */
	const found = (s, at) =>
		!at ? pick(s) : at.href ? goto(at.href) : handOver(s, at, () => goto(resolve('/[district]/map', { district: s })));
	// The front page's map (#152) and the district maps (#141) fill the whole window, with their own panel.
	const bare = $derived(page.route.id === '/' || page.route.id === '/[district]/map');

	// Visit counting (README, "Visit counting"; static/slam-count.js). The first page is counted by
	// slam-count.js itself, so only later client-side navigations are counted here. A change of the
	// #hash alone (the map's view, an in-page link) is not a new page.
	afterNavigate((nav) => {
		if (!nav.from || !nav.to || mixed) return; // a page that loads again is counted then
		if (nav.from.url.pathname === nav.to.url.pathname && nav.from.url.search === nav.to.url.search) return;
		/** @type {any} */ (window).slamCount?.();
	});
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

{#if mixed}
	<main></main>
{:else if bare}
	<!-- Each district's map starts over: it is made for one district. -->
	{#key page.url.pathname}{@render children()}{/key}
{:else}
<a class="skip" href="#main">Skip to content</a>
<TopBar districts={m.districts} {slug} {current} {noClient} onpick={pick}
	map={slug ? resolve('/[district]/map', { district: slug }) : `${resolve('/', {})}#map`}
	list={slug ? resolve('/[district]', { district: slug }) : `${resolve('/', {})}#list`} />
<!-- Not on About or What's changed: they are pages to read (Noel, 2026-12-26).
     A named section, so the date line sits in a landmark like the rest of the page (#53, axe "region"). -->
{#if !noClient && !about}
<section class="subbar no-print" aria-label="Find an address and data date">
	<div class="wrap">
		<AddressSearch label="Find an address or neighborhood" placeholder="Like 1650 Bedford Ave" areas={areas(m.districts)} onarea={found} />
		<p class="updated">
			Data from <a href="https://data.cityofnewyork.us/">NYC Open Data</a> and
			<a href="https://data.ny.gov/">data.ny.gov</a>, updated
			<time datetime={m.data_fetched}>{fmtStamp(m.data_fetched)}</time>.
		</p>
	</div>
</section>
{/if}

<main id="main" class="wrap" class:reading>
	{@render children()}
</main>

<footer class="site wrap">
	<p>
		{#if !about}
			Data from {Object.keys(m.sources).length} City and State open datasets, updated
			<time datetime={m.data_fetched}>{fmtStamp(m.data_fetched)}</time>. See
			<a href={resolve('/about', {})}>About</a> for every source and the
			<a href={resolve('/glossary', {})}>Glossary</a> for every term.
		{/if}
		Street map: <a href="https://protomaps.com">Protomaps</a>, or <a href="https://openfreemap.org/">OpenFreeMap</a> if it does not load, both from
		<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a> contributors data.
	</p>
	<p>
		Facts only, as published by the City and State. This page does not make legal determinations.
		Made by <a href="https://beta.nyc/">BetaNYC</a>. Not an official City of New York product.
	</p>
	<p>
		<!-- A full page load: that page runs without the SvelteKit client (whats-changed/+page.js). -->
		<a href={resolve('/whats-changed', {})} data-sveltekit-reload>What's changed</a>: new data, fixes
		and corrections, newest first.
	</p>
</footer>
{/if}

<style>
	.subbar { border-bottom: 1px solid var(--line); padding: 0.6rem 0; }
	.subbar .wrap { display: flex; flex-wrap: wrap; align-items: end; justify-content: space-between; gap: 0.25rem 1.5rem; }
	.updated { margin: 0; font-size: 0.875rem; }
</style>
