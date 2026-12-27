// The district and the ones around it. Each layer here has the same two functions: add(map, look) puts it on the
// map once, and update(now) shows how things are now. No layer is ever taken off a map, so there is no remove.
import { middle } from '../cityMap.js';

/** @typedef {{outline: any, font: string[], ringFt: import('../rings.js').RingFt}} Look what does not change while a map is open
 * @typedef {{on: Record<string, boolean>, dots: string, shown: any[], records: any[], places: any[], sel: import('../cards.js').Sel | null, up: boolean, others: {shapes: any[], name: (slug: string) => string} | null}} Now
 * `up`: the map is tilted, so 311 stands in columns. */

export const fc = (/** @type {any[]} */ features) => ({ type: /** @type {const} */ ('FeatureCollection'), features });
/** The dark edge around every dot and 311 circle. On the gray street map it is what makes them stand out: 9.1:1 on land,
 * 8.2:1 on parks, 5.8:1 on water. Seven of the colors alone are under 3:1 there (tests/mapPalette.test.js). */
export const DOT_EDGE = '#1f2937';
/** Show or hide. @param {any} map @param {string} id @param {boolean} yes */
export const show = (map, id, yes) => map.setLayoutProperty(id, 'visibility', yes ? 'visible' : 'none');

/** The districts around this one, for their names and a way there. The simple shapes the front page uses. */
export function neighbors() {
	/** @type {any} */ let map;
	/** @type {any} */ let last = null;
	return {
		/** @param {any} m @param {Look} look */
		add(m, { font }) {
			map = m;
			const under = map.getStyle().layers.find((/** @type {any} */ l) => l.type === 'symbol')?.id;
			map.addSource('others', { type: 'geojson', data: fc([]) });
			map.addLayer({ id: 'others', type: 'fill', source: 'others', paint: { 'fill-color': '#2359a8', 'fill-opacity': 0.22 } }, under);
			map.addLayer({ id: 'others-line', type: 'line', source: 'others', paint: { 'line-color': '#fff', 'line-width': 1.6 } }, under);
			map.addSource('others-at', { type: 'geojson', data: fc([]) });
			map.addLayer({ id: 'others-name', type: 'symbol', source: 'others-at', layout: { 'text-field': ['get', 't'], 'text-font': font, 'text-size': 13 }, paint: { 'text-color': DOT_EDGE, 'text-halo-color': '#fff', 'text-halo-width': 2 } });
		},
		/** @param {Now} now */
		update({ others }) {
			if (!others || others === last) return;
			last = others;
			map.getSource('others').setData(fc(others.shapes));
			map.getSource('others-at').setData(fc(others.shapes.map((f) => ({ type: 'Feature', properties: { t: others.name(f.properties.slug) }, geometry: { type: 'Point', coordinates: middle(f.geometry) } }))));
		}
	};
}

/** This district's own line. */
export function districtLine() {
	return {
		/** @param {any} map @param {Look} look */
		add(map, { outline }) {
			map.addSource('district', { type: 'geojson', data: outline });
			map.addLayer({ id: 'district-casing', type: 'line', source: 'district', paint: { 'line-color': '#fff', 'line-width': 6, 'line-opacity': 0.85 } });
			map.addLayer({ id: 'district-line', type: 'line', source: 'district', paint: { 'line-color': '#2359a8', 'line-width': 3 } });
		},
		update() {}
	};
}

/** A ring around the dot whose card is open. */
export function pickedRing() {
	/** @type {any} */ let map;
	/** @type {any} */ let last;
	return {
		/** @param {any} m */
		add(m) {
			map = m;
			map.addSource('picked', { type: 'geojson', data: fc([]) });
			map.addLayer({ id: 'picked', type: 'circle', source: 'picked', paint: { 'circle-radius': 12, 'circle-opacity': 0, 'circle-stroke-color': DOT_EDGE, 'circle-stroke-width': 4 } });
		},
		/** @param {Now} now */
		update({ sel }) {
			const at = sel?.at;
			if (at === last) return;
			last = at;
			map.getSource('picked').setData(at ? { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: at } } : fc([]));
		}
	};
}
