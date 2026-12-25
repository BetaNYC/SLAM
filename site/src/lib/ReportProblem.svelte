<script>
	// "Report a data problem" on a district's map (#141, from #134's feedback form): a form that goes to
	// BetaNYC's data-issue intake (#lib/feedback.js), which files it in a private list only staff read.
	import { feedbackBody, sendFeedback, FEEDBACK_COPY as FB, LIMITS } from '#lib/feedback.js';

	/** @type {{slug: string}} */
	let { slug } = $props();
	/** @type {HTMLDialogElement} */
	let dialog;
	const blank = () => ({ description: '', name: '', email: '', website: '' });
	let f = $state(blank());
	/** @type {'' | 'sending' | 'sent' | 'busy' | 'failed'} */
	let stage = $state('');

	/** Where the keyboard goes back to. Safari does not focus a button that is clicked. @type {HTMLElement | undefined} */
	let from;
	/** @param {HTMLElement} [button] */
	export function open(button) {
		from = button;
		if (stage === 'sent') stage = '';
		dialog.showModal();
	}
	/** @param {SubmitEvent} e */
	async function submit(e) {
		e.preventDefault();
		if (!f.description.trim()) return;
		stage = 'sending';
		stage = await sendFeedback(feedbackBody({ slug, ...f }));
		if (stage === 'sent') f = blank();
	}
</script>

<dialog bind:this={dialog} aria-labelledby="fb-h" class="fb" onclose={() => from?.focus()}>
	<h2 id="fb-h">{FB.title}</h2>
	{#if stage === 'sent'}
		<p role="status">{FB.sent}</p>
		<button type="button" onclick={() => dialog.close()}>{FB.close}</button>
	{:else}
		<form onsubmit={submit}>
			<p>{FB.intro}</p>
			<label for="fb-text">{FB.description}</label>
			<p id="fb-hint" class="hint">{FB.hint}</p>
			<textarea id="fb-text" aria-describedby="fb-hint" required maxlength={LIMITS.description} rows="4" bind:value={f.description}></textarea>
			<label for="fb-name">{FB.name}</label>
			<input id="fb-name" maxlength={LIMITS.name} autocomplete="name" bind:value={f.name} />
			<label for="fb-email">{FB.email}</label>
			<input id="fb-email" type="email" maxlength={LIMITS.email} autocomplete="email" bind:value={f.email} />
			<!-- Honeypot: people never see or reach it; the endpoint drops any report that fills it. -->
			<div class="hp" aria-hidden="true">
				<label for="fb-website">Website</label>
				<input id="fb-website" tabindex="-1" autocomplete="off" bind:value={f.website} />
			</div>
			<p class="hint">{FB.privacy}</p>
			<p role="status" class="msg">{stage === 'sending' ? FB.sending : stage === 'busy' || stage === 'failed' ? FB.failed : ''}</p>
			<div class="buttons">
				<button type="submit" disabled={stage === 'sending'}>{FB.send}</button>
				<button type="button" class="secondary" onclick={() => dialog.close()}>{FB.cancel}</button>
			</div>
		</form>
	{/if}
</dialog>

<style>
	.fb { width: min(30rem, calc(100vw - 2rem - var(--r))); max-height: calc(100dvh - 1.5rem); border: 0; border-top: 4px solid var(--blue); border-radius: 4px; padding: 1rem 1.25rem; color: var(--ink); }
	@media (max-width: 767px) { .fb { margin-left: 1rem; } }
	.fb::backdrop { background: rgba(0, 0, 0, 0.4); }
	h2 { margin: 0 0 0.5rem; font-size: 1.1rem; color: var(--blue); }
	p { margin: 0.4rem 0; }
	label { display: block; font-weight: 600; margin: 0.6rem 0 0.2rem; }
	textarea, input { width: 100%; min-height: 44px; font: inherit; font-size: 16px; padding: 0.4rem; border: 1px solid var(--line); border-radius: 3px; }
	textarea:focus-visible { outline: 3px solid var(--focus); outline-offset: 2px; }
	button { min-height: 44px; padding: 0 1rem; border: 1px solid var(--blue); border-radius: 3px; background: var(--blue); color: #fff; font: inherit; cursor: pointer; }
	.secondary { background: #fff; color: var(--blue); }
	.buttons { display: flex; gap: 0.5rem; }
	.msg:empty { display: none; }
	.hint { font-size: 0.9rem; margin: 0.2rem 0 0.3rem; }
	.hp { position: absolute; left: -10000px; width: 1px; height: 1px; overflow: hidden; }
</style>
