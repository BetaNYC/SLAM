// Starting the street map (#170), shared by the front page and the district map: the map library, BetaNYC's
// street map with OpenFreeMap behind it (#lib/basemap.js), and a start that does not wait for the last street name.
// MapLibre GL JS 6.16 API used: Map, setWorkerUrl, addProtocol, setStyle, AttributionControl, and the events
// style.load, load, render and error (https://maplibre.org/maplibre-gl-js/docs/API/).
import libUrl from 'maplibre-gl/dist/maplibre-gl.mjs?url';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { LABEL_FONT, backupBasemap, basemapNote, basemapSwitcher, carryOverlays, chooseBasemap } from './basemap.js';

/** The library and a basemap that answers. */
export async function streetFiles() {
	// The library starts this program itself, but only once a map is made: have it here by then.
	fetch(workerUrl).then((r) => r.blob()).catch(() => {});
	// Its styles too: only the map needs them, and in the page's own they would hold up its first words.
	const [ml, basemap] = await Promise.all([import(/* @vite-ignore */ libUrl), chooseBasemap(), import('maplibre-gl/dist/maplibre-gl.css')]);
	ml.setWorkerUrl(workerUrl);
	if (basemap.tile) ml.addProtocol('pmtiles', basemap.tile);
	return { ml, basemap };
}

/**
 * A map with its streets on the way. `styled` is done when our own layers can go on: the streets fill in under them.
 * @param {{ml: any, basemap: import('./basemap.js').Basemap}} files
 * @param {Record<string, any>} options for maplibregl.Map
 * @param {{note: (line: string) => void, swapped?: (map: any) => void}} on `note`: where the streets come from, in
 *   words. `swapped`: ours failed after the start and the backup took over, with our layers carried along.
 */
export function streetMap({ ml, basemap }, options, { note, swapped }) {
	let { kind } = basemap, gone = false;
	const map = new ml.Map({ ...options, style: basemap.style, attributionControl: false });
	map.addControl(new ml.AttributionControl({ customAttribution: [], compact: false }), 'bottom-left');
	map.on('remove', () => (gone = true));
	note(basemapNote(kind));
	const switcher = basemapSwitcher(kind, async () => {
		const next = await backupBasemap();
		if (gone) return;
		({ kind } = next);
		map.setStyle(next.style, { diff: false, transformStyle: carryOverlays(Object.keys(basemap.style.sources), LABEL_FONT[kind]) });
		swapped?.(map);
		note(basemapNote(kind));
	});
	map.on('error', (/** @type {any} */ e) => {
		console.warn('SLAM map error:', e?.error?.message ?? e);
		switcher.handle(e);
	});
	const styled = new Promise((ok) => map.once('style.load', ok));
	return { map, styled, font: () => LABEL_FONT[kind] };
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
