<script>
	// The bar on top of every page (#142): the place, which is also the way to switch places, and the
	// site's four pages. Map and List are two views of the same place: the city, or one district.
	import { asset, resolve } from '$app/paths';
	import { areas, byBorough } from '#lib/cityMap.js';

	/**
	 * `title` makes the site's name the page's heading, with these words after it for a screen reader.
	 * `noClient`: the page runs without the site's code.
	 * @type {{districts: any, slug?: string | null, current?: 'map' | 'list' | 'about' | 'glossary' | '', title?: string,
	 *   noClient?: boolean, map: string, list: string, onpick: (slug: string | null) => void}}
	 */
	let { districts, slug = null, current = '', title = '', noClient = false, map, list, onpick } = $props();
	const all = $derived(areas(districts));
	const plainMenu = $derived(
		`<select id="area" aria-label="Community district" onchange="location.href=this.value"><option value="${resolve('/', {})}">All of New York City</option>${byBorough(all)
			.map(([b, l]) => `<optgroup label="${b}">${l.map((a) => `<option value="${resolve('/[district]/map', { district: a.slug })}">${a.name}</option>`).join('')}</optgroup>`)
			.join('')}</select>`
	);
	const at = (/** @type {string} */ k) => (current === k ? 'page' : undefined);
</script>

<svelte:head>
	<noscript><style>#area { display: none !important }</style></noscript>
</svelte:head>

<header class="topbar">
	<div class="row">
		<a class="logo" href="https://beta.nyc/"><img src={asset('/betanyc-logo.svg')} alt="BetaNYC" width="77" height="26" /></a>
		{#if title}
			<h1>{#if slug}<a href={resolve('/', {})}>SLAM</a>{:else}SLAM{/if}<span class="sr-only">{`: ${title}`}</span></h1>
		{:else}
			<a class="name" href={resolve('/', {})}>SLAM</a>
		{/if}
		{#if noClient}
			<!-- Our own names only (#lib/cityMap.js). The page runs without Svelte, so the menu carries its own one line. -->
			{@html plainMenu}
		{:else}
			<select id="area" aria-label="Community district" value={slug ?? ''} onchange={(e) => onpick(e.currentTarget.value || null)}>
				<option value="">All of New York City</option>
				{#each byBorough(all) as [b, list] (b)}
					<optgroup label={b}>
						{#each list as a (a.slug)}<option value={a.slug}>{a.name}</option>{/each}
					</optgroup>
				{/each}
			</select>
		{/if}
	</div>
	<nav aria-label="Site">
		<a id="tab-map" href={map} aria-current={at('map')}>Map</a>
		<a id="tab-list" href={list} aria-current={at('list')}>List</a>
		<a href={resolve('/about', {})} aria-current={at('about')}>About</a>
		<a href={resolve('/glossary', {})} aria-current={at('glossary')}>Glossary</a>
	</nav>
</header>

<style>
	/* One blue bar (Noel, 2026-12-25): a row on a computer, two on a phone. static/plain.css has the same one. */
	header { position: relative; z-index: 9; flex: none; display: flex; align-items: center; padding: 0 calc(18px + var(--r)) 0 18px; border-bottom: 1px solid var(--blue-secondary); background: var(--blue); color: #fff; --focus: #f59e0b; font: 16px/1.4 var(--font-head); }
	header a { color: #fff; text-decoration: none; }
	header a:hover { text-decoration: underline; }
	.row { flex: 1; min-width: 0; display: flex; align-items: center; gap: 14px; min-height: 56px; }
	.logo { display: flex; align-items: center; min-height: 44px; }
	.logo img { display: block; filter: brightness(0) invert(1); }
	h1, .name { margin: 0; padding-left: 14px; border-left: 1px solid var(--blue-secondary); color: #fff; font: 700 22px/1.25 var(--font-head); }
	h1 a, a.name { display: inline-flex; align-items: center; min-height: 44px; }
	header :global(#area) { appearance: none; min-width: 0; max-width: 250px; height: 44px; padding: 0 34px 0 12px; border: 0; border-radius: 4px; font: inherit; font-weight: 700; color: var(--blue); cursor: pointer; text-overflow: ellipsis; background: #fff url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 8'%3E%3Cpath d='M1 1l5 5 5-5' fill='none' stroke='%232359a8' stroke-width='2'/%3E%3C/svg%3E") no-repeat right 12px center / 12px; }
	header :global(#area:focus-visible) { outline: 3px solid var(--focus); outline-offset: 2px; }
	nav { display: flex; }
	nav a { display: flex; align-items: center; min-height: 56px; padding: 4px 14px 0; border-bottom: 4px solid transparent; white-space: nowrap; }
	nav a[aria-current] { font-weight: 700; border-color: #fff; }
	nav a:focus-visible { outline-offset: -4px; }
	.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
	@media (max-width: 767px) {
		header { display: block; padding: 0 calc(2px + var(--r)) 0 2px; }
		.row { gap: 12px; padding: 0 10px; }
		.logo { display: none; }
		h1, .name { padding: 0; border: 0; }
		header :global(#area) { flex: 1; max-width: none; }
		nav a { min-height: 44px; padding: 4px 11px 0; }
	}
	@media print { header { display: none; } }
</style>
