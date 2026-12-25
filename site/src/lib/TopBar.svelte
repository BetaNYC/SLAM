<script>
	// The bar on top of every page (#142): the place, which is also the way to switch places, and the
	// site's four pages. Map and List are two views of the same place: the city, or one district.
	import { asset, resolve } from '$app/paths';
	import { areas, byBorough } from '#lib/cityMap.js';

	/**
	 * `title` makes the site's name the page's heading, with these words after it for a screen reader.
	 * `float`: the bar sits on a full-screen map. `noClient`: the page runs without the site's code.
	 * @type {{districts: any, slug?: string | null, current?: 'map' | 'list' | 'about' | 'glossary' | '', title?: string, float?: boolean,
	 *   noClient?: boolean, map: string, list: string, onpick: (slug: string | null) => void}}
	 */
	let { districts, slug = null, current = '', title = '', float = false, noClient = false, map, list, onpick } = $props();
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

<header class="topbar" class:over={float}>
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
	header { --h: 32px; position: relative; z-index: 6; padding-right: var(--r); border-bottom: 3px solid var(--blue); background: #fff; font-size: 15px; line-height: 1.4; }
	@media (pointer: coarse) { header { --h: 44px; } }
	.row { display: flex; align-items: center; gap: 10px; padding: 6px 14px 0; }
	.logo { display: flex; align-items: center; min-height: 32px; }
	.logo img { display: block; }
	h1, .name { margin: 0; color: var(--blue); font: 700 18px/1.25 var(--font-head); }
	h1 a, .name { display: flex; align-items: center; min-height: 32px; color: var(--blue); text-decoration: none; }
	.name:hover, h1 a:hover { text-decoration: underline; }
	header :global(#area) { appearance: none; min-width: 0; max-width: 210px; height: max(36px, var(--h)); padding: 0 30px 0 10px; border: 1px solid var(--line); border-radius: 4px; font: inherit; font-weight: 700; font-size: 16px; color: var(--blue); cursor: pointer; text-overflow: ellipsis; background: var(--bg-soft) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 8'%3E%3Cpath d='M1 1l5 5 5-5' fill='none' stroke='%232359a8' stroke-width='2'/%3E%3C/svg%3E") no-repeat right 10px center / 12px; }
	header :global(#area:focus-visible) { outline: 3px solid #f59e0b; outline-offset: 2px; }
	nav { display: flex; padding: 0 6px; overflow-x: auto; scrollbar-width: none; }
	nav a { display: flex; align-items: center; min-height: max(40px, var(--h)); padding: 0 9px; font-size: 14px; white-space: nowrap; text-decoration: none; border-bottom: 3px solid transparent; }
	nav a:hover { text-decoration: underline; }
	nav a[aria-current] { font-weight: 700; border-color: var(--blue); }
	nav a:focus-visible { outline-offset: -3px; }
	.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
	.over { border: 0; box-shadow: 0 1px 5px rgba(0, 0, 0, 0.27); }
	@media (min-width: 768px) {
		.over { position: absolute; top: 10px; left: 10px; padding: 0; border-radius: 6px; }
	}
	@media (max-width: 767px) {
		.logo { display: none; }
		nav a { padding: 0 6px; }
		.row { padding: 6px 12px 0; }
	}
	@media print { header { display: none; } }
</style>
