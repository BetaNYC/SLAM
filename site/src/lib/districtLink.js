// The links a district's map writes and follows: its own, and another district's with the same choices. The words in a
// link are #lib/mapState.js's.
import { cardLink } from './cards.js';
import { privateSpots } from './core/near.js';
import { KEYS, buildHash } from './mapState.js';
import { nearSomeone } from './nearMe.js';

/** ?lon=&lat=, from an older link to an address found on another page (#59). @param {string} search location.search @returns {[number, number] | null} */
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

/** Every address someone typed and picked, for the whole visit. It stays out of the link until they ask for one. */
export const typed = privateSpots();
/** The map's place for a link. Right on a typed address it is only told to about 50 meters. @param {number} v */
const rough = (v) => Math.round(v * 1000) / 1000;

const HANDED = 'slam.found';
/** @typedef {{label: string, lon: number, lat: number, href?: string}} Found */
/** Give an address found here to another district's map, which is another page. In this tab only, until that page has
 * read it, and not in its link. @param {string} slug @param {Found} at */
export function handOver(slug, at) {
	try {
		sessionStorage.setItem(HANDED, JSON.stringify({ slug, at }));
	} catch {
		// Blocked storage: the map opens on its whole district.
	}
}
/** The address given to this district's map, once. @param {string} slug @returns {Found | null} */
export function takeOver(slug) {
	try {
		const got = JSON.parse(sessionStorage.getItem(HANDED) ?? 'null');
		sessionStorage.removeItem(HANDED);
		return got?.slug === slug ? got.at : null;
	} catch {
		return null;
	}
}

/** What goes after this map's address: the view, layers, dates and open card. Near someone who tapped Near me, a link
 * never says the map is there, nor does the ?lon=&lat= of an address searched near them (#156). An address someone
 * typed is only in a link they ask for (`asked`).
 * @param {any} map none yet: a link asked for shows the card's place @param {Choices} d @param {import('./cards.js').Sel | null} sel
 * @param {boolean} whole @param {string} search location.search @param {boolean} [asked] */
export function mapLink(map, d, sel, whole, search, asked = false) {
	const { lng, lat } = map?.getCenter() ?? { lng: sel?.at?.[0], lat: sel?.at?.[1] };
	const looked = searched(search);
	const hides = asked ? () => false : nearSomeone;
	const place = !asked && typed.hides(lng, lat) ? { lat: rough(lat), lon: rough(lng) } : { lat, lon: lng };
	return {
		search: looked && hides(...looked) ? '' : search,
		hash: buildHash({
			view: hides(lng, lat) ? null : { z: map?.getZoom() ?? 17, ...place, pitch: map?.getPitch() ?? 0, bearing: map?.getBearing() ?? 0 },
			whole,
			on: layersOn(d),
			c311: d.dots,
			...dates(d),
			...cardLink(sel?.typed && !asked ? null : sel, d.records, d.places, hides)
		})
	};
}

/** What goes after another district's address: the same dates, and the layers when they are not saved anyway.
 * @param {Choices} d @param {boolean} saved */
export function otherLink(d, saved) {
	const hash = buildHash({ view: null, on: saved ? null : layersOn(d), c311: saved ? null : d.dots, ...dates(d) });
	return hash ? `#${hash}` : '';
}
