<script>
	// The card of a neighboring district: its name, and the way to its own map. `here`: this map's district.
	/** @type {{area: import('#lib/cityMap.js').Area, here: string, onopen: () => void, onclose: () => void}} */
	let { area, here, onopen, onclose } = $props();
</script>

<section class="panel" aria-labelledby="panel-h">
	<button class="close" type="button" onclick={onclose} aria-label="Close details">×</button>
	<h2 id="panel-h" tabindex="-1">{area.name}</h2>
	<p>{area.hood}{#if !area.cb}. Not in any community district.{/if}</p>
	<p>This map is only {here}.</p>
	<button type="button" class="go" onclick={onopen}>Open {area.name}'s map</button>
</section>

<style>
	.panel { position: relative; }
	.panel h2 { margin: 0 44px 4px 0; font-size: 1.15rem; }
	.panel p { margin: 4px 0; }
	.panel h2 + p { margin-right: 44px; }
	.close { position: absolute; top: -6px; right: -8px; width: 44px; height: 44px; padding: 0; border: 0; background: none; font-size: 1.4rem; line-height: 1; }
	.panel .go { margin-top: 8px; border: 0; }
</style>
