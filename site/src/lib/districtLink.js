// The links a district's map writes and follows: its own, and another district's with the same choices. The words in a
// link are #lib/mapState.js's.
import { cardLink } from './cards.js';
import { KEYS, buildHash } from './mapState.js';
import { nearSomeone } from './nearMe.js';

/** ?lon=&lat=, from an address search on another page (#59). @param {string} search location.search @returns {[number, number] | null} */
export function searched(search) {
	const q = new URLSearchParams(search);
	const at = /** @type {[number, number]} */ ([Number(q.get('lon')), Number(q.get('lat'))]);
	return q.has('lon') && q.has('lat') && at.every(Number.isFinite) && Math.abs(at[0] + 74) < 1 && Math.abs(at[1] - 40.7) < 1 ? at : null;
}

/** @typedef {{on: Record<string, boolean>, dots: string, months: string[], from: number, end: number, records: any[], places: any[]}} Choices */
/** The dates, when they are not all of them. @param {Choices} d */
const dates = (d) => ({ from: d.from ? d.months[d.from] : null, to: d.end < d.months.length - 1 ? d.months[d.end] : null });
/** The layers that are on. @param {Choices} d */
export const layersOn = (d) => KEYS.filter((k) => d.on[k]);

/** What goes after this map's address: the view, layers, dates and open card. Near someone who tapped Near me, a link
 * never says the map is there, nor does the ?lon=&lat= of an address searched near them (#156).
 * @param {any} map @param {Choices} d @param {import('./cards.js').Sel | null} sel @param {boolean} whole @param {string} search location.search */
export function mapLink(map, d, sel, whole, search) {
	const { lng, lat } = map.getCenter();
	const looked = searched(search);
	return {
		search: looked && nearSomeone(...looked) ? '' : search,
		hash: buildHash({
			view: nearSomeone(lng, lat) ? null : { z: map.getZoom(), lat, lon: lng, pitch: map.getPitch(), bearing: map.getBearing() },
			whole,
			on: layersOn(d),
			c311: d.dots,
			...dates(d),
			...cardLink(sel, d.records, d.places, nearSomeone)
		})
	};
}

/** What goes after another district's address: the same dates, and the layers when they are not saved anyway.
 * @param {Choices} d @param {boolean} saved @param {{lon: number, lat: number}} [at] a searched address there */
export function otherLink(d, saved, at) {
	const hash = buildHash({ view: null, on: saved ? null : layersOn(d), c311: saved ? null : d.dots, ...dates(d) });
	return `${at ? `?${new URLSearchParams({ lon: at.lon.toFixed(6), lat: at.lat.toFixed(6) })}` : ''}${hash ? `#${hash}` : ''}`;
}
