// The dots: licenses, permits and applications, and schools and houses of worship. See ground.js for add and update.
// generateId numbers each feature by its place in its list, so a tap finds the list's own feature (#lib/districtView.js).
import { SOURCE_COLOR, SOURCE_HOLLOW, SW_COLOR } from '../format.js';
import { DRAW } from '../records.js';
import { DOT_EDGE, fc } from './ground.js';

/** The kinds that are on, as a map filter. @param {string} key @param {string[]} list @param {Record<string, boolean>} on */
const only = (key, list, on) => ['in', ['get', key], ['literal', list.filter((k) => on[k])]];

/** Each record is a dot with a white edge over a dark one, so it stands out on park, water and land. A pending
 * application is an open circle: a shape cue as well as color (format.js SOURCE_HOLLOW). */
export function recordDots() {
	/** @type {any} */ let map;
	/** @type {any} */ let last;
	return {
		/** @param {any} m */
		add(m) {
			map = m;
			const open = ['in', ['get', 'source'], ['literal', SOURCE_HOLLOW]];
			const color = ['match', ['get', 'source'], ...DRAW.flatMap((k) => [k, SOURCE_COLOR[k]]), DOT_EDGE];
			map.addSource('records', { type: 'geojson', data: fc([]), generateId: true });
			map.addLayer({ id: 'records-edge', type: 'circle', source: 'records', paint: { 'circle-radius': 7.5, 'circle-color': DOT_EDGE } });
			map.addLayer({ id: 'records', type: 'circle', source: 'records', layout: { 'circle-sort-key': ['index-of', ['get', 'source'], ['literal', DRAW]] }, paint: { 'circle-radius': ['case', open, 4, 5], 'circle-color': ['case', open, '#fff', color], 'circle-stroke-color': ['case', open, color, '#fff'], 'circle-stroke-width': ['case', open, 2.5, 1.5] } });
		},
		/** @param {import('./ground.js').Now} now */
		update({ on, records }) {
			if (records !== last) map.getSource('records').setData(fc((last = records)));
			map.setFilter('records', only('source', DRAW, on));
			map.setFilter('records-edge', only('source', DRAW, on));
		}
	};
}

/** Schools, houses of worship and other religious property, with the same two edges. */
export function placeDots() {
	/** @type {any} */ let map;
	/** @type {any} */ let last;
	return {
		/** @param {any} m */
		add(m) {
			map = m;
			map.addSource('sw', { type: 'geojson', data: fc([]), generateId: true });
			map.addLayer({ id: 'sw-edge', type: 'circle', source: 'sw', paint: { 'circle-radius': 9, 'circle-color': DOT_EDGE } });
			map.addLayer({ id: 'sw', type: 'circle', source: 'sw', paint: { 'circle-radius': 6, 'circle-color': ['match', ['get', 'k'], 'school', SW_COLOR.school, 'worship', SW_COLOR.worship, SW_COLOR.religious], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
		},
		/** @param {import('./ground.js').Now} now */
		update({ on, places }) {
			if (places !== last) map.getSource('sw').setData(fc((last = places)));
			for (const id of ['sw-edge', 'sw']) map.setFilter(id, only('k', ['school', 'worship', 'religious'], on));
		}
	};
}
