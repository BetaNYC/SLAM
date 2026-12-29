<script>
	// 311 complaints by month, as bars (#142). Drag across them to pick months; the Start and End menus do the
	// same for the keyboard and a screen reader, so to those this is one picture with a sentence.
	import { monthName } from '#lib/months.js';

	/** @type {{months: string[], n: number[], a: number, b: number, part: boolean, onpick: (a: number, b: number) => void}} */
	let { months, n, a, b, part, onpick } = $props();
	/** Being dragged now, from and to. */
	let drag = $state.raw(/** @type {[number, number] | null} */ (null));
	/** @type {HTMLElement} */
	let bars;
	const most = $derived(Math.max(1, ...n));
	const top = $derived(n.indexOf(most));
	const lo = $derived(drag ? Math.min(...drag) : a);
	const hi = $derived(drag ? Math.max(...drag) : b);
	const span = $derived(lo === hi ? monthName(months[lo]) : `${monthName(months[lo])} to ${monthName(months[hi])}`);
	const years = $derived(months.map((k, i) => ({ k, i })).filter((x) => x.k.endsWith('-01')));
	const total = $derived(n.slice(lo, hi + 1).reduce((x, y) => x + y, 0).toLocaleString('en-US'));

	/** @param {PointerEvent} e */
	const at = (e) => {
		const r = bars.getBoundingClientRect();
		return Math.max(0, Math.min(n.length - 1, Math.floor(((e.clientX - r.left) / r.width) * n.length)));
	};
	/** @param {PointerEvent & {currentTarget: HTMLElement}} e */
	function down(e) {
		drag = [at(e), at(e)];
		e.currentTarget.setPointerCapture(e.pointerId);
	}
	function up() {
		if (drag) onpick(lo, hi);
		drag = null;
	}
</script>

<div class="months" class:early={n.length - (years.at(-1)?.i ?? 0) < 12} role="img" aria-label="{span}: {total} 311 complaints. Use the Start and End menus in Map options to change the months."
	onpointerdown={down} onpointermove={(e) => drag && (drag = [drag[0], at(e)])} onpointerup={up} onpointercancel={() => (drag = null)}>
	<div class="bars" bind:this={bars}>
		{#each n as v, i (i)}<i class:on={i >= lo && i <= hi} class:part={part && i === n.length - 1} style="height:{(v / most) * 100}%" title="{monthName(months[i])}: {v.toLocaleString('en-US')}"></i>{/each}
	</div>
	<div class="years">{#each years as y (y.k)}<span style="left:{(y.i / n.length) * 100}%">{y.k.slice(0, 4)}</span>{/each}</div>
	<p>{drag ? span : `Drag to pick months.${n[top] ? ` Most: ${most.toLocaleString('en-US')} in ${monthName(months[top])}.` : ''}`}</p>
</div>

<style>
	.months { flex: 1 1 300px; min-width: 220px; max-width: 520px; cursor: ew-resize; touch-action: none; user-select: none; -webkit-user-select: none; }
	/* Early in a year its name is wider than its bars, and goes on past them: keep the key off it. */
	.months.early { margin-right: 12px; }
	.bars { display: flex; align-items: flex-end; gap: 1px; height: 52px; border-bottom: 1px solid var(--line); }
	i { flex: 1; min-width: 1px; min-height: 1px; background: #a9b4c4; }
	i.on { background: var(--blue); }
	i.part.on { background: repeating-linear-gradient(135deg, var(--blue) 0 2px, #fff 2px 4px); }
	.years { position: relative; height: 16px; font-size: 12px; }
	.years span { position: absolute; padding-left: 3px; border-left: 1px solid var(--ink); }
	p { margin: 0; font-size: 12px; }
</style>
