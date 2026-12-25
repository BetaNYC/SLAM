<script>
	// What is near someone on a district's own map (#156): the counts first, then the small print.
	import { NEAR_FT, NOT_KEPT, canCount, roughWords } from '#lib/nearMe.js';

	/**
	 * `rows` is empty when the reading is too rough to count, or the person is in another district (`other`:
	 * its name and its map).
	 * @type {{here: import('#lib/nearMe.js').Here, rows: import('#lib/nearMe.js').NearRow[], name: string, since: string,
	 *   other?: {name: string, href: string} | null, onpick: (aid: string, at: [number, number]) => void, onfind: () => void, onclose: () => void}}
	 */
	let { here, rows, name, since, other = null, onpick, onfind, onclose } = $props();
	/** @type {HTMLElement | undefined} */
	let card = $state();
	/** Heading and first counts on screen, however much of the page is above the map. */
	export function focus() {
		card?.focus({ preventScroll: true });
		card?.scrollIntoView({ block: 'start' });
	}
	const fmt = (/** @type {number} */ n) => n.toLocaleString('en-US');
	/** Straight-line feet to the nearest 10: a phone is not more exact than that. @param {number} ft */
	const away = (ft) => `about ${fmt(Math.max(10, Math.round(ft / 10) * 10))} feet away`;
</script>

<section class="near-card" aria-labelledby="near-h" tabindex="-1" bind:this={card}>
	<button class="x" type="button" onclick={onclose} aria-label="Close Near me">×</button>
	{#if other}
		<h2 id="near-h">You are {here.maybe ? 'probably ' : ''}in {other.name}</h2>
		<p>This map is only {name}.</p>
		<!-- A full page load: the map starts over for its own district. -->
		<p><a class="btn go" href={other.href} data-sveltekit-reload>Open {other.name}'s map</a></p>
		<p>Then tap Near me there.</p>
	{:else}
		<h2 id="near-h">Near you, {here.maybe ? 'probably ' : ''}in {name}</h2>
		{#if roughWords(here)}<p>{roughWords(here)}</p>{/if}
		{#if canCount(here)}
			<p>Within {fmt(NEAR_FT)} feet of you, about four short blocks:</p>
			<ul>
				{#each rows as r (r.words)}
					<li>
						<b>{fmt(r.n)}</b> {r.words}{#if r.words.startsWith('311')}{` since ${since}`}{/if}
						{#if r.closest}
							{@const c = r.closest}
							<span>Closest: {#if c.aid}<button type="button" onclick={() => onpick(/** @type {string} */ (c.aid), c.at)}>{c.name}</button>{:else}{c.name}{/if}, {away(c.ft)}</span>
						{/if}
					</li>
				{/each}
			</ul>
			{#if here.edge}<p>You are near the edge of {name}. Only places inside it are counted.</p>{/if}
		{:else}
			<p>That is too rough to say what is next to you. For that, find an address.</p>
			<p><button type="button" class="btn go" onclick={onfind}>Find an address</button></p>
		{/if}
	{/if}
	<p class="small">{NOT_KEPT}</p>
</section>

<style>
	.near-card { position: relative; scroll-margin-top: 8px; padding: 0.75rem 1rem; border: 1px solid var(--line); border-top: 4px solid var(--blue); background: #fff; }
	.near-card:focus-visible { outline: 3px solid var(--focus); outline-offset: -3px; }
	h2 { margin: 0 2.5rem 0.25rem 0; font-size: 1.15rem; color: var(--blue); }
	p { margin: 0.3rem 0; }
	h2 + p { margin-right: 2.5rem; }
	ul { list-style: none; margin: 0.25rem 0; padding: 0; }
	li { padding: 0.35rem 0; border-bottom: 1px solid #dfe3e8; }
	li b { color: var(--blue); }
	li span { display: block; font-size: 0.9rem; }
	li button { min-height: 28px; padding: 0; border: 0; background: none; color: var(--blue); font: inherit; font-weight: 600; text-align: left; text-decoration: underline; cursor: pointer; }
	@media (pointer: coarse) { li button { min-height: 44px; } }
	.x { position: absolute; top: 0; right: 0; width: 44px; height: 44px; border: 0; background: none; color: var(--ink); font-size: 1.5rem; line-height: 1; cursor: pointer; }
	.go { display: inline-flex; align-items: center; min-height: 44px; }
	.small { font-size: 0.85rem; }
	/* iPhone Duo, closed: Safari's own buttons sit on the page's right 84px (see the front page). */
	@media (device-width: 466px) and (min-width: 450px) and (max-width: 500px) { .near-card { margin-right: 72px; } }
</style>
