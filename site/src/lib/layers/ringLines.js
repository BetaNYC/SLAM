// Distance rings (#lib/rings.js): liquor solid navy, cannabis dashed green; a shared ring has both. See ground.js.
import { RING_COLOR, ringFeatures, ringSpecs } from '../rings.js';
import { fc } from './ground.js';

export function ringLines() {
	/** @type {any} */ let map;
	/** @type {import('../rings.js').RingFt} */ let ft;
	/** What the rings were last drawn from. */
	let key = '';
	/** @type {any} */ let list;
	return {
		/** @param {any} m @param {import('./ground.js').Look} look */
		add(m, { font, ringFt }) {
			map = m;
			ft = ringFt;
			map.addSource('rings', { type: 'geojson', data: fc([]) });
			map.addLayer({ id: 'rings-casing', type: 'line', source: 'rings', paint: { 'line-color': '#fff', 'line-width': 4, 'line-opacity': 0.8 } });
			map.addLayer({ id: 'rings-liquor', type: 'line', source: 'rings', filter: ['==', ['get', 'liq'], true], paint: { 'line-color': RING_COLOR.liquor, 'line-width': 2 } });
			map.addLayer({ id: 'rings-cannabis', type: 'line', source: 'rings', filter: ['==', ['get', 'can'], true], paint: { 'line-color': RING_COLOR.cannabis, 'line-width': 2, 'line-dasharray': [3, 2] } });
			map.addLayer({ id: 'rings-label', type: 'symbol', source: 'rings', minzoom: 16, layout: { 'symbol-placement': 'line', 'symbol-spacing': 600, 'text-field': ['get', 'text'], 'text-font': font, 'text-size': 11, 'text-keep-upright': true }, paint: { 'text-color': '#1f2937', 'text-halo-color': '#fff', 'text-halo-width': 2 } });
		},
		/** The rings of the places that are on; for one school or house of worship that is open, just its own.
		 * @param {import('./ground.js').Now} now */
		update({ on, places, sel }) {
			const one = sel?.kind === 'sw' && sel.at;
			const laws = { liquor: on.rings_liquor, cannabis: on.rings_cannabis };
			const next = [on.school, on.worship, laws.liquor, laws.cannabis, one].join();
			if (next === key && places === list) return;
			key = next;
			list = places;
			const features = one ? [{ geometry: { type: 'Point', coordinates: sel?.at }, properties: sel?.props }] : places.filter((f) => on[f.properties.k]);
			map.getSource('rings').setData(ringFeatures({ features }, ringSpecs(ft, one && !laws.liquor && !laws.cannabis ? undefined : laws)));
		}
	};
}
