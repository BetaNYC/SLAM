// Starting the street map (#170), shared by the front page and the district map: the map library, the City's
// basemap with OpenFreeMap behind it (#lib/basemap.js), and a start that does not wait for the last street name.
// MapLibre GL JS 6.16 API used: Map, setWorkerUrl, setStyle, setSprite, AttributionControl, and the events
// style.load, load, render and error (https://maplibre.org/maplibre-gl-js/docs/API/).
import libUrl from 'maplibre-gl/dist/maplibre-gl.mjs?url';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { FALLBACK_STYLE_URL, LABEL_FONT, basemapNote, basemapSwitcher, carryOverlays, chooseBasemap, grayCityStyle } from './basemap.js';

/** The library by its own address, so a page can ask for it in its first lines (MapHead.svelte). */
export const LIB_URL = libUrl;

/** The library and a basemap that answers. */
export async function streetFiles() {
	// The library starts this program itself, but only once a map is made: have it here by then.
	fetch(workerUrl).then((r) => r.blob()).catch(() => {});
	// Its styles too: only the map needs them, and in the page's own they would hold up its first words.
	const [ml, basemap] = await Promise.all([import(/* @vite-ignore */ libUrl), chooseBasemap(), import('maplibre-gl/dist/maplibre-gl.css')]);
	ml.setWorkerUrl(workerUrl);
	return { ml, basemap };
}

/**
 * A map with its streets on the way. `styled` is done when our own layers can go on: the streets fill in under them.
 * @param {{ml: any, basemap: {kind: 'city' | 'fallback', style: any}}} files
 * @param {Record<string, any>} options for maplibregl.Map
 * @param {{note: (line: string) => void, swapped?: (map: any) => void}} on `note`: where the streets come from, in
 *   words. `swapped`: the City's failed after the start and OpenFreeMap took over, with our layers carried along.
 */
export function streetMap({ ml, basemap }, options, { note, swapped }) {
	const style = basemap.kind === 'city' ? grayCityStyle(basemap.style) : basemap.style;
	// The City's road shields and marsh patterns are one 257 KB picture, which would hold up everything else.
	const { sprite } = style;
	if (sprite) delete style.sprite;
	const map = new ml.Map({ ...options, style, attributionControl: false });
	map.addControl(new ml.AttributionControl({ customAttribution: [], compact: false }), 'bottom-left');
	/** The basemap's own sources, so a swap knows which are ours. @type {string[]} */
	let base = typeof style === 'object' ? Object.keys(style.sources) : [];
	note(basemapNote(basemap.kind));
	const switcher = basemapSwitcher(basemap.kind, () => {
		map.setStyle(FALLBACK_STYLE_URL, { diff: false, transformStyle: carryOverlays(base, LABEL_FONT.fallback) });
		swapped?.(map);
		note(basemapNote('fallback'));
	});
	map.on('error', (/** @type {any} */ e) => {
		console.warn('SLAM map error:', e?.error?.message ?? e);
		switcher.handle(e);
	});
	if (sprite) map.once('load', () => !switcher.switched && map.setSprite(sprite));
	const styled = new Promise((ok) =>
		map.once('style.load', () => {
			if (!base.length) base = Object.keys(map.getStyle().sources);
			ok(undefined);
		})
	);
	return { map, styled, font: () => LABEL_FONT[switcher.switched ? 'fallback' : 'city'] };
}

/** When these sources of ours are on the screen, ready to be tapped. @param {any} map @param {string[]} sources */
export const drawn = (map, sources) =>
	new Promise((ok) => {
		const look = () => {
			if (!sources.every((s) => map.isSourceLoaded(s))) return;
			map.off('render', look);
			ok(undefined);
		};
		map.on('render', look);
		map.triggerRepaint();
	});
