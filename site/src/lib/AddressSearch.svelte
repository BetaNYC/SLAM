<script>
	// One address search box for every page (#59). WAI-ARIA combobox, "list autocomplete
	// with manual selection": https://www.w3.org/WAI/ARIA/apg/patterns/combobox/
	// Suggestions come from GeoSearch /v2/autocomplete in the browser (keyless). Picking one
	// opens the address page for its BIN, else the nearest page within the pipeline's
	// radius, else says nothing is on file and offers the map at that spot.
	// Nothing typed or picked is stored: no localStorage, no cookies, fetches use no-store.
	import { onDestroy } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { asset, resolve } from '$app/paths';
	import { addressHref } from '#lib/addressLink.js';
	import { findAreas } from '#lib/cityMap.js';
	import {
		DEBOUNCE_MS,
		FETCH_OPTS,
		autocompleteUrl,
		cachedLoader,
		countMessage,
		districtFor,
		makeSequencer,
		nextActive,
		locate,
		searchUrl,
		shouldQuery,
		toSuggestions
	} from './addressSearch.js';

	/**
	 * The front page (#152) gives `areas`, so a district or neighborhood can be found by name too, and
	 * `onarea`, which shows the district a pick is in instead of leaving the page. `href` is the
	 * address's own page, if it has one.
	 * @type {{label?: string, placeholder?: string, areas?: import('#lib/cityMap.js').Area[],
	 *   onarea?: ((slug: string, at?: {label: string, lon: number, lat: number, href?: string}) => void) | null}}
	 */
	let { label = 'Find an address', placeholder = 'e.g. 185 Greenwich St', areas = [], onarea = null } = $props();

	/** @typedef {import('./addressSearch.js').Suggestion & {slug?: string}} Option */

	/** @param {string} q @returns {Option[]} */
	const byName = (q) => findAreas(q, areas).map((a) => ({ slug: a.slug, label: `${a.name}: ${a.hood}`, bin: null, lon: 0, lat: 0 }));

	const LIST_ID = 'addr-search-list';
	/** @param {number} i */
	const optId = (i) => `addr-search-opt-${i}`;

	let text = $state('');
	/** @type {Option[]} */
	let options = $state([]);
	let active = $state(-1);
	let open = $state(false);
	let live = $state('');
	/** @type {{text: string, href?: string, linkText?: string} | null} */
	let result = $state(null);

	// The box lives in the header and survives page changes; start each page clean.
	afterNavigate(() => {
		text = '';
		result = null;
		options = [];
		live = '';
		close();
		picks.next();
	});

	const seq = makeSequencer();
	/** Only the newest choice may answer: a slow file must not bring an older one back. Typing on, or closing the box,
	 * drops a choice that is still on its way. */
	const picks = makeSequencer();
	onDestroy(picks.next);
	/** @type {ReturnType<typeof setTimeout> | undefined} */
	let timer;
	/** @type {AbortController | undefined} */
	let inflight;
	// The site's own static lookup files, fetched only as a pick needs them (#85) and kept for the visit.
	const load = cachedLoader((path) =>
		fetch(asset(/** @type {any} */ (path))).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
	);

	function close() {
		open = false;
		active = -1;
	}

	/** @param {string} q */
	async function suggest(q) {
		const id = seq.next();
		inflight?.abort();
		if (!shouldQuery(q)) {
			options = [];
			live = '';
			close();
			return;
		}
		inflight = new AbortController();
		const near = byName(q); // these are already here, so they do not wait for the address search
		if (near.length) {
			options = near;
			active = -1;
			open = true;
		}
		try {
			const res = await fetch(autocompleteUrl(q), { ...FETCH_OPTS, signal: inflight.signal });
			const list = [...near, ...toSuggestions(await res.json())];
			if (!seq.isCurrent(id)) return; // a newer keystroke won
			options = list;
			if (!near.length) active = -1; // names stay first in the list, so a highlighted one stays put
			open = list.length > 0;
			live = countMessage(list.length);
		} catch (err) {
			if (/** @type {Error} */ (err).name === 'AbortError' || !seq.isCurrent(id)) return;
			if (!near.length) {
				options = [];
				close();
			}
			live = 'Address suggestions are not available right now.';
		}
	}

	function oninput() {
		result = null;
		picks.next();
		clearTimeout(timer);
		timer = setTimeout(() => suggest(text), DEBOUNCE_MS);
	}

	/** @param {Option} s */
	async function pick(s) {
		const mine = picks.next();
		clearTimeout(timer);
		seq.next(); // a late suggestion response must not reopen the list
		inflight?.abort();
		text = s.label;
		close();
		options = [];
		live = '';
		result = null;
		if (s.slug) return onarea?.(s.slug);
		let where, slug = null;
		try {
			where = await locate(s, load);
			// Only "nothing on file" needs to know the district, and loads only its outline (#104).
			if (onarea || where.kind === 'none') slug = await districtFor(s.lon, s.lat, load);
		} catch {
			if (picks.isCurrent(mine)) result = { text: 'Could not load the address list. Try again.' };
			return;
		}
		if (!picks.isCurrent(mine)) return;
		if (onarea && slug) {
			const href = where.kind === 'page' ? addressHref(where.id) : where.kind === 'near' ? addressHref(where.id, { q: s.label, m: String(where.m) }) : undefined;
			onarea(slug, { label: s.label, lon: s.lon, lat: s.lat, href });
		} else if (where.kind === 'page') {
			goto(addressHref(where.id));
		} else if (where.kind === 'near') {
			goto(addressHref(where.id, { q: s.label, m: String(where.m) }));
		} else {
			result = slug
				? {
						text: `Nothing on file here yet for ${s.label}.`,
						href: `${resolve('/[district]/map', { district: slug })}/?${new URLSearchParams({ lon: s.lon.toFixed(6), lat: s.lat.toFixed(6) })}`,
						linkText: 'See this spot on the map'
					}
				: { text: `Nothing on file here yet for ${s.label}. It is outside every community district.` };
		}
	}

	/** Enter with nothing highlighted: run a full /v2/search and take its top hit. */
	async function searchTyped() {
		if (!shouldQuery(text)) return;
		const [named] = byName(text);
		if (named) return pick(named);
		const mine = picks.next();
		clearTimeout(timer);
		seq.next(); // drop any pending suggestion response
		inflight?.abort();
		try {
			const res = await fetch(searchUrl(text), FETCH_OPTS);
			const [s] = toSuggestions(await res.json());
			if (!picks.isCurrent(mine)) return;
			if (s) await pick(s);
			else result = { text: `No NYC address found for "${text.trim()}".` };
		} catch {
			if (picks.isCurrent(mine)) result = { text: 'Address search is not available right now.' };
		}
	}

	/** @param {KeyboardEvent} e */
	function onkeydown(e) {
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			if (!open && options.length) open = true;
			active = nextActive(e.key, active, options.length);
		} else if (e.key === 'Enter') {
			e.preventDefault();
			if (open && active >= 0) pick(options[active]);
			else searchTyped();
		} else if (e.key === 'Escape') {
			if (!open && !text && !result) return; // nothing here to clear: the page may close what this is in
			e.preventDefault();
			if (open) close();
			else {
				text = '';
				options = [];
				result = null;
				live = '';
			}
		} else if (e.key === 'Tab') {
			close();
		}
	}
</script>

<form class="addr-search" role="search" aria-label="Address" onsubmit={(e) => e.preventDefault()}>
	<label for="addr-search-input">{label}</label>
	<div class="box">
		<input
			id="addr-search-input"
			type="text"
			role="combobox"
			aria-autocomplete="list"
			aria-expanded={open}
			aria-controls={LIST_ID}
			aria-activedescendant={open && active >= 0 ? optId(active) : undefined}
			aria-describedby="addr-search-hint"
			autocomplete="off"
			spellcheck="false"
			{placeholder}
			bind:value={text}
			{oninput}
			{onkeydown}
			onblur={() => setTimeout(close, 150)}
		/>
		<ul id={LIST_ID} role="listbox" aria-label="Address suggestions" hidden={!open}>
			{#each options as o, i (o.label)}
				<!-- Keyboard use is on the input (aria-activedescendant), as the APG pattern says. -->
				<!-- svelte-ignore a11y_click_events_have_key_events -->
				<li
					id={optId(i)}
					role="option"
					aria-selected={i === active}
					class:active={i === active}
					onpointerdown={(e) => e.preventDefault()}
					onclick={() => pick(o)}
				>
					{o.label}
				</li>
			{/each}
		</ul>
	</div>
	<span id="addr-search-hint" class="sr-only">Type at least 2 characters for suggestions.</span>
	<div class="sr-only" role="status" aria-live="polite">{live}</div>
	<p class="result" role="status" aria-live="polite">
		{#if result}{result.text}{#if result.href}{' '}<a href={result.href}>{result.linkText}</a>{/if}{/if}
	</p>
</form>

<style>
	.addr-search { margin: 0; flex: 1 1 22rem; max-width: 32rem; }
	label { display: block; font-size: 0.85rem; font-weight: 600; }
	.box { position: relative; }
	input { width: 100%; font: inherit; padding: 0.4rem 0.55rem; border: 1px solid var(--line); border-radius: 4px; }
	ul { position: absolute; z-index: 20; left: 0; right: 0; margin: 2px 0 0; padding: 0; list-style: none; background: #fff; color: var(--ink); border: 1px solid var(--line); border-radius: 4px; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.18); }
	li { padding: 0.45rem 0.6rem; cursor: pointer; }
	li:hover, li.active { background: var(--blue-dark); color: #fff; }
	.result { margin: 0.3rem 0 0; font-size: 0.9rem; min-height: 0; }
	.result a { color: var(--blue-dark); font-weight: 600; }
	.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
</style>
