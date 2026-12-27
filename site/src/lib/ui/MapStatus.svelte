<script>
	// What the map is doing, for a screen reader; and for everyone when it failed, with a way to try again.
	/** @type {{status: string, failed: boolean, shown?: boolean}} */
	let { status, failed, shown = failed } = $props();
</script>

<p class="status" class:shown role="status">{status}{#if failed} <button class="btn" type="button" onclick={() => location.reload()}>Try again</button>{/if}</p>
