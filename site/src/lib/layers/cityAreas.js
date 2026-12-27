// The city map's layers: every district shaded by one count, its number, and a line around the one that is picked.
import { MEASURES, PARK, PIN, middle, shade } from '../cityMap.js';
import { fc } from './ground.js';

/** @param {any} map @param {{features: any[]}} geo the thinned shapes @param {import('../cityMap.js').Area[]} all */
export function cityAreas(map, geo, all) {
	const shapes = Object.fromEntries(geo.features.map((f) => [f.properties.slug, f.geometry]));

	/** The street map's own names wait until you zoom in, so the district numbers can be read. */
	function hideNames() {
		for (const l of map.getStyle().layers) if (l.type === 'symbol' && l.source !== 'cd-at') map.setLayerZoomRange(l.id, Math.max(l.minzoom ?? 0, 12), Math.max(l.maxzoom ?? 24, 12));
	}
	return {
		/** Also for a new street map, whose names show again. */
		hideNames,
		/** @param {string[]} font */
		add(font) {
			hideNames();
			const under = map.getStyle().layers.find((/** @type {any} */ l) => l.type === 'symbol')?.id;
			map.addSource('cd', { type: 'geojson', data: geo });
			map.addLayer({ id: 'cd', type: 'fill', source: 'cd', paint: { 'fill-color': PARK, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 11, 1, 14, 0.25] } }, under);
			map.addLayer({ id: 'cd-line', type: 'line', source: 'cd', paint: { 'line-color': '#fff', 'line-width': 1.6 } }, under);
			map.addLayer({ id: 'cd-picked', type: 'line', source: 'cd', paint: { 'line-color': PIN, 'line-width': 4 } });
			map.addSource('cd-at', { type: 'geojson', data: fc(all.filter((a) => a.cb && shapes[a.slug]).map((a) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: middle(shapes[a.slug]) }, properties: { n: `${a.cb}`, long: `${a.name}\n${a.hood}` } }))) });
			const ink = { 'text-color': '#14305e', 'text-halo-color': '#fff', 'text-halo-width': 1.8 };
			map.addLayer({ id: 'cd-number', type: 'symbol', source: 'cd-at', maxzoom: 11.6, layout: { 'text-field': ['get', 'n'], 'text-font': font, 'text-size': ['interpolate', ['linear'], ['zoom'], 8.5, 10, 10, 14, 11.5, 17], 'text-padding': 0 }, paint: ink });
			map.addLayer({ id: 'cd-name', type: 'symbol', source: 'cd-at', minzoom: 11.6, layout: { 'text-field': ['get', 'long'], 'text-font': font, 'text-size': 13, 'text-max-width': 11 }, paint: ink });
		},
		/** @param {number} k an index into MEASURES @param {string | null} picked */
		update(k, picked) {
			map.setPaintProperty('cd', 'fill-color', ['match', ['get', 'slug'], ...all.flatMap((a) => [a.slug, a.cb ? shade(a.n[k], MEASURES[k].cuts) : PARK]), PARK]);
			map.setFilter('cd-picked', ['==', ['get', 'slug'], picked ?? '']);
		},
		/** The district under a point of the screen. @param {{x: number, y: number}} p @returns {string | undefined} */
		at: (p) => map.queryRenderedFeatures(p, { layers: ['cd'] })[0]?.properties.slug
	};
}
