<script>
	// The one address page (#84): /address/?id=<id>. Prerendered once as a shell; the browser reads
	// the id and fetches static/data/address/<id>.json (the file the map side panel also uses).
	// Old /address/<id>/ links reach this page through static/404.html. Logic: #lib/addressPage.js.
	import { onNavigate } from '$app/navigation';
	import { asset, resolve } from '$app/paths';
	import { page } from '$app/state';
	import { tick } from 'svelte';
	import { loadAddress, readAddressQuery, validId } from '#lib/addressPage.js';
	import { OLD, fresh, otherBuild } from '#lib/siteData.js';
	import AddressView from './AddressView.svelte';

	/** @type {{data: any}} */
	let { data } = $props();
	const m = $derived(data.manifest);

	// The query string does not exist while prerendering, so it is read once mounted in the browser
	// (effects never run during prerendering).
	let mounted = $state(false);
	$effect(() => {
		mounted = true;
	});
	const query = $derived(mounted ? readAddressQuery(page.url.searchParams) : null);
	const raw = $derived(query?.raw); // only a new address loads again, not a link to a part of this page (#148)

	/** @typedef {{kind: 'loading'} | {kind: 'none'} | {kind: 'missing', id: string} | {kind: 'error', message: string} | {kind: 'ok', a: any}} View */
	let view = $state(/** @type {View} */ ({ kind: 'loading' }));
	let attempt = $state(0);

	$effect(() => {
		const want = raw;
		void attempt;
		if (want === undefined) return;
		if (!want) {
			view = { kind: 'none' };
			return;
		}
		let stale = false;
		view = { kind: 'loading' };
		const ask = (again = false) => loadAddress((url) => (again ? fetch(fresh(String(url)), { cache: 'reload' }) : fetch(url)), validId(want), (p) => asset(/** @type {any} */ (p)));
		ask().then(async (r) => {
			if (r.kind === 'ok' && otherBuild(r.a)) r = await ask(true);
			if (r.kind === 'ok' && otherBuild(r.a)) r = { kind: 'error', message: OLD };
			if (stale) return;
			view = r.kind === 'missing' ? { kind: 'missing', id: want } : r;
			// A shared link to a section (#health, #sw, ...) can only scroll once the section exists.
			if (r.kind !== 'ok') return;
			await tick();
			let target = null;
			if (location.hash.length > 1) {
				try {
					target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
				} catch {
					target = null; // a malformed #hash: ignore it (code review nit 4)
				}
			}
			if (target) {
				target.closest('details')?.setAttribute('open', ''); // a link to a folded part (#148)
				target.scrollIntoView();
			} else {
				// Tell screen-reader users the address has loaded (code review nit 6).
				const h1 = document.querySelector('main h1');
				if (h1 instanceof HTMLElement) {
					h1.setAttribute('tabindex', '-1');
					h1.focus();
				}
			}
		});
		return () => (stale = true);
	});

	// The next page may have no title of its own (it did not load), and visits are counted by path and title: the street
	// is out of the title before this page is left, whatever comes next.
	let leaving = $state(false);
	onNavigate(async ({ to }) => {
		leaving = to?.route.id !== page.route.id;
		await tick();
	});
	const title = $derived(
		leaving ? 'Address'
			: view.kind === 'ok' ? view.a.street
			: view.kind === 'missing' ? 'Address not found'
			: view.kind === 'error' ? 'Address could not load'
			: 'Address'
	);
</script>

<svelte:head><title>{title} — SLAM</title></svelte:head>

{#if view.kind === 'ok'}
	{#key view.a.id}
		<AddressView a={view.a} manifest={m} sw={data.sw} district={m.districts[view.a.district]} slug={view.a.district} near={query?.near ?? null} />
	{/key}
{:else if view.kind === 'loading'}
	<h1>Address</h1>
	<p role="status">Loading this address…</p>
	<noscript>
		<p class="note">This page needs JavaScript to show an address. Every address is also listed, without
			JavaScript, on its <a href={resolve('/', {})}>district's page</a>.</p>
	</noscript>
{:else if view.kind === 'missing'}
	<h1>This address isn't in SLAM</h1>
	<p role="status">SLAM has no address page called <code>{view.id}</code>. The link may be out of date: address
		pages change when the City's data changes.</p>
	<p>Try the <strong>Find an address</strong> box above, or pick a district from the <a href={resolve('/', {})}>district list</a>.</p>
{:else if view.kind === 'none'}
	<h1>Address</h1>
	<p>No address was chosen. Use the <strong>Find an address</strong> box above, or pick a district from the
		<a href={resolve('/', {})}>district list</a>.</p>
{:else}
	<h1>Address</h1>
	<p role="alert">{view.message}</p>
	<p><button class="btn" type="button" onclick={() => (view.kind === 'error' && view.message === OLD ? location.reload() : attempt++)}>Try again</button></p>
{/if}
