<script>
	// The "Near me" button, what it says, and what it does with a location (#156). The page does the finding
	// (#lib/nearMe.js); one of these shows at a time, so the id is safe to focus.
	import { AIM } from '#lib/nearMe.js';

	/** @type {{say: string, onclick: () => void}} */
	let { say, onclick } = $props();
</script>

<div class="near-me">
	<button type="button" id="near-me" {onclick} aria-describedby="near-me-note">
		<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d={AIM} /></svg>
		Near me
	</button>
	<p class="say" role="status">{say}</p>
	<p id="near-me-note">We ask for your location once. We never save it, send it, or put it in the link.</p>
</div>

<style>
	button { display: flex; align-items: center; justify-content: center; gap: 0.5rem; width: 100%; min-height: 44px; padding: 0 1rem; border: 1px solid var(--blue); border-radius: 4px; background: var(--blue); color: #fff; font: inherit; font-weight: 700; cursor: pointer; }
	svg { flex: none; }
	p { margin: 0.3rem 0 0; font-size: 13px; line-height: 1.4; }
	.say { padding: 6px 8px; border-left: 4px solid #b37c00; background: #fff4d6; color: #1b1b1b; font-size: 14px; }
	.say:empty { display: none; }
</style>
