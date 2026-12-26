<script>
	// Side panel for the map (#75): what was selected, without leaving the map. An address shows a
	// summary of its page (fetched from the same static file the page uses) and a link to the page.
	import { resolve } from '$app/paths';
	import { OLD, load, sayWhy, why } from '#lib/siteData.js';
	import { addressHref } from '#lib/addressLink.js';
	import { SOURCE_SHORT, SOURCE_COLOR, GRADE_LABEL, SW_KIND, swName, c311Group, boundariesUrl, statusLabel } from '#lib/format.js';
	import DistanceNote from '#lib/DistanceNote.svelte';
	import { SOURCE_LABEL } from '#lib/format.js';
	import { toFt } from '#lib/addressGroups.js';
	import { dayName } from '#lib/months.js';
	import { RING_NOTE, ringLegendText, ringSpecs } from '#lib/rings.js';

	/**
	 * @type {{
	 *   sel: {aid?: string, kind: string, props?: any} | null,
	 *   spot?: any,
	 *   mates?: any[],
	 *   onpick?: (sel: any) => void,
	 *   oncopy?: (() => Promise<void>) | null,
	 *   ringFt: import('#lib/rings.js').RingFt,
	 *   onclose: () => void
	 * }}
	 */
	// `spot`: the 311 complaints at the open spot, for the dates and kinds on now. `mates`: what else is drawn there.
	let { sel, spot = null, mates = [], onpick = () => {}, oncopy = null, ringFt, onclose } = $props();

	/** @type {any} */
	let a = $state(null);
	let loading = $state(false);
	let error = $state('');
	/** @type {HTMLElement | undefined} */
	let heading = $state();

	let attempt = $state(0);
	$effect(() => {
		void attempt;
		const aid = sel?.aid;
		a = null;
		error = '';
		if (!aid) return;
		let stale = false;
		loading = true;
		load(`data/address/${aid}.json`)
			.then((j) => { if (!stale) a = j; })
			.catch((e) => { if (!stale) error = sayWhy(e, `Could not load this address: ${why(e)}.`); })
			.finally(() => { if (!stale) loading = false; });
		return () => (stale = true);
	});

	// Move focus to the panel's heading when something new is selected, for keyboard and screen-reader users.
	$effect(() => {
		void sel;
		heading?.focus();
	});
	// When "Loading…" is swapped for the real heading, the focused element is removed and focus falls
	// back to the page. Put it on the new heading, but only then: never pull focus from a control the
	// person has already moved to (#53).
	$effect(() => {
		void a;
		void loading;
		void error;
		const h = heading;
		if (h && (document.activeElement === document.body || document.activeElement === null)) h.focus();
	});

	/** What became of the link to a typed address. */
	let copied = $state('');
	$effect(() => {
		void sel;
		copied = '';
	});
	const copy = () =>
		oncopy?.().then(
			() => (copied = 'Link copied. Anyone with it can see this address.'),
			() => (copied = 'Your browser did not let SLAM copy the link.')
		);

	const many = (/** @type {number} */ n) => `${n.toLocaleString('en-US')} 311 complaint${n === 1 ? '' : 's'}`;
	/** Top 311 complaint types at the address, all years. */
	const top311 = $derived((a?.c311?.by_type_year ?? []).slice(0, 4));
</script>

{#snippet record(/** @type {any} */ p)}
	<div class="sel-note">
		<b>{p.name || '(no name in the source)'}</b>
		<p>{SOURCE_LABEL[p.source] ?? p.source}{#if p.type}: {p.type}{/if}</p>
		{#if p.status}<p>Status: {statusLabel(p)}</p>{/if}
		{#if p.date}<p>{p.date_label}: {dayName(p.date)}</p>{/if}
		{#if p.rid}<p>ID: {p.rid}</p>{/if}
	</div>
{/snippet}

{#snippet copyButton()}
	{#if oncopy}
		<p><button class="btn" type="button" onclick={copy}>Copy a link to this address</button></p>
		<p class="small" role="status">{copied || 'What you looked up stays out of the link until you press this.'}</p>
	{/if}
{/snippet}

{#snippet shared()}
	{#if mates.length}
		<p>Also at this spot:</p>
		<ul class="mates">
			{#each mates as x, i (i)}<li><button type="button" onclick={() => onpick(x)}>{x.kind === 'sw' ? swName({ name: x.props.n, kind: x.props.k, street: x.props.s }) : `${x.props.name || '(no name in the source)'} (${SOURCE_SHORT[x.props.source]})`}</button></li>{/each}
		</ul>
	{/if}
{/snippet}

{#if sel}
	<section class="panel" aria-labelledby="panel-h">
		<button class="close" type="button" onclick={onclose} aria-label="Close details">×</button>
		{#if sel.aid}
			{#if loading}
				<h2 id="panel-h" tabindex="-1" bind:this={heading}>Loading…</h2>
			{:else if error}
				<h2 id="panel-h" tabindex="-1" bind:this={heading}>Address</h2>
				<p>{error}</p>
				<p><button class="btn" type="button" onclick={() => (error === OLD ? location.reload() : attempt++)}>Try again</button></p>
			{:else if a}
				<h2 id="panel-h" tabindex="-1" bind:this={heading}>{a.street}</h2>
				<p class="muted">{a.city ?? ''} {a.zip ?? ''}{#if a.bin}{` · BIN ${a.bin}`}{/if}</p>
				{#if sel.kind === 'record'}{@render record(sel.props)}{@render shared()}{/if}
				{#if sel.props?.m}<p class="sel-note">You searched for {sel.props.label}. There is no page for that building, so this is the nearest address page on file, about {toFt(sel.props.m)} ft away.</p>{/if}
				<p><a class="btn" href={addressHref(a.id, sel.props?.m ? { q: sel.props.label, m: String(sel.props.m) } : undefined)}>Open the full address page</a></p>
				{@render copyButton()}
				{#if boundariesUrl(a.lon, a.lat)}<p><a class="tap" href={boundariesUrl(a.lon, a.lat)}>Districts for this address on Boundaries Map</a></p>{/if}

				{#if sel.kind === 'c311point'}<p class="sel-note">You selected {many(spot?.n ?? 0)} at this point, for the dates and kinds on the map now.{#if spot}{` ${spot.types}.`}{/if}</p>{/if}

				<h3>At this address ({a.records.length})</h3>
				<ul class="recs">
					{#each a.records as r, i (r.source + (r.rid ?? '') + i)}
						<li>
							<span class="badge" style="background:{SOURCE_COLOR[r.source] ?? '#414141'}">{SOURCE_SHORT[r.source] ?? r.source}</span>
							{r.name}{#if r.type}<span class="muted">{` · ${r.type}`}</span>{/if}{#if r.status}<span class="muted">{` · ${statusLabel(r)}`}</span>{/if}
						</li>
					{/each}
				</ul>

				<h3>311 complaints at this address, all dates ({a.c311?.n ?? 0})</h3>
				{#if top311.length}
					<ul class="plain">
						{#each top311 as t (t.type)}
							<li><span class="dot" style="background:{c311Group(t.type).color}"></span>{t.type}: {t.total}</li>
						{/each}
					</ul>
				{/if}
				{#if a.c311_near?.n}<p class="muted">{a.c311_near.n} more within about 500 ft.</p>{/if}

				{#if a.restaurants?.length}
					<h3>Health grades</h3>
					<ul class="plain">
						{#each a.restaurants as r (r.camis)}
							<li>{r.dba}: {#if r.not_inspected}not yet inspected{:else if r.latest}{GRADE_LABEL[r.latest.grade] ?? r.latest.grade}{#if r.latest.grade_date} ({r.latest.grade_date}){/if}{:else}no grade yet{/if}</li>
						{/each}
					</ul>
				{/if}

				{#if a.point?.measured !== false}
					<h3>Nearby, approximate</h3>
					<ul class="plain">
						<li>Schools, houses of worship or other religious property within about 200 ft: {a.sw?.near?.length ?? 0}</li>
						<li>Other addresses with an on-premises liquor license within about 500 ft: {a.sw?.liq?.premises ?? 0}</li>
						{#if a.cannabis_sw}
							<li>For the cannabis records here, schools within about 500 ft or houses of worship within about 200 ft: {a.cannabis_sw.length}</li>
						{/if}
					</ul>
					<DistanceNote compact />
				{/if}
			{/if}
		{:else if sel.kind === 'record'}
			<h2 id="panel-h" tabindex="-1" bind:this={heading}>{sel.props.street || '(no address)'}</h2>
			{@render record(sel.props)}
			{@render shared()}
			<p>This record has no address page.</p>
		{:else if sel.kind === 'address'}
			<h2 id="panel-h" tabindex="-1" bind:this={heading}>{sel.props?.label ?? 'This address'}</h2>
			<p>Nothing on file here yet. The map shows what is around it.</p>
			{@render copyButton()}
		{:else if sel.kind === 'sw' && sel.props}
			<h2 id="panel-h" tabindex="-1" bind:this={heading}>{swName({ name: sel.props.n, kind: sel.props.k, street: sel.props.s })}</h2>
			<p>{SW_KIND[sel.props.k] ?? ''}{#if sel.props.t}: {sel.props.t}{/if}</p>
			<p class="muted">{sel.props.s || '(no address)'}</p>
			{@render shared()}
			{#if sel.props.k !== 'religious'}
				<h3>Distance rings (approximate)</h3>
				<ul class="plain">{#each ringSpecs(ringFt).filter((r) => r.k === sel.props.k) as r (r.key)}<li>{ringLegendText(r)}</li>{/each}</ul>
				<p class="small">{RING_NOTE}</p>
			{/if}
		{:else if sel.kind === 'c311point'}
			<h2 id="panel-h" tabindex="-1" bind:this={heading}>{many(spot?.n ?? 0)} here</h2>
			{#if spot}
				<p class="muted">{spot.s || '(no address)'} · newest {spot.d}</p>
				<p>{spot.types}</p>
			{:else}
				<p>None here for the dates and kinds on the map now.</p>
			{/if}
		{/if}
	</section>
{/if}

<style>
	.panel { position: relative; border: 1px solid var(--line); padding: 0.75rem 1rem; overflow-y: auto; max-height: 70vh; background: #fff; }
	.panel h2 { font-size: 1.15rem; margin: 0 44px 0.25rem 0; }
	.panel h2:focus { outline: none; }
	.panel h3 { font-size: 1rem; margin: 0.9rem 0 0.3rem; }
	.close { position: absolute; top: -6px; right: -8px; width: 44px; height: 44px; font-size: 1.4rem; line-height: 1; background: none; border: 0; cursor: pointer; color: var(--ink); padding: 0; }
	.mates { margin: 0; padding: 0; list-style: none; }
	.mates button { min-height: 44px; padding: 0; border: 0; background: none; color: var(--blue-dark); font: inherit; font-weight: 600; text-align: left; text-decoration: underline; cursor: pointer; }
	.recs, .plain { list-style: none; padding: 0; margin: 0; font-size: 0.9rem; }
	.recs li, .plain li { padding: 0.2rem 0; border-bottom: 1px solid #f1f1f1; }
	.dot { display: inline-block; width: 0.6rem; height: 0.6rem; border-radius: 50%; margin-right: 0.35rem; }
	.sel-note { margin: 0.4rem 0; background: var(--bg-soft); padding: 0.35rem 0.5rem; font-size: 0.9rem; }
	.sel-note p { margin: 0; }
	.small { font-size: 0.85rem; }
	.panel p { margin: 0.4rem 0; }
	.panel h2 + p { margin-right: 44px; }
	.panel .btn, .tap { display: inline-flex; align-items: center; min-height: 44px; }
	@media (max-width: 52rem) { .panel { max-height: none; } }
</style>
