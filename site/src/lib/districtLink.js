// The links a district's map writes and follows: its own, and another district's with the same choices. The words in a
// link are #lib/mapState.js's.
import { asFound, cardLink } from './cards.js';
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

/** @typedef {{label: string, lon: number, lat: number, href?: string}} Found */
/** An address on its way to another district's map: in this page's memory only, never stored, and for that one move.
 * That map puts it in its own link, unless it is near someone who tapped Near me (#156).
 * @type {{slug: string, at: Found} | null} */
let handed = null;
/** Open another district's map on an address found here. If that map does not open, the address is forgotten.
 * @param {string} slug @param {Found} at @param {() => Promise<void>} move SvelteKit's goto(), which keeps the memory */
export async function handOver(slug, at, move) {
	const mine = (handed = { slug, at });
	try {
		await move();
	} finally {
		if (handed === mine) handed = null;
	}
}
/** The address given to this district's map, once. @param {string} slug @returns {Found | null} */
export function takeOver(slug) {
	const got = handed;
	handed = null;
	return got?.slug === slug ? got.at : null;
}

/** What goes after this map's address: the view, layers, dates and open card. Near someone who tapped Near me, a link
 * never says the map is there, nor does the ?lon=&lat= of an address searched near them (#156), unless they press
 * the button that copies the link to an address they looked up (`asked`).
 * @param {any} map none yet: a link asked for shows the card's place @param {Choices} d @param {import('./cards.js').Sel | null} sel
 * @param {boolean} whole @param {string} search location.search @param {boolean} [asked] */
export function mapLink(map, d, sel, whole, search, asked = false) {
	const { lng, lat } = map?.getCenter() ?? { lng: sel?.at?.[0], lat: sel?.at?.[1] };
	const looked = searched(search);
	const hides = asked ? () => false : nearSomeone;
	return {
		search: looked && hides(...looked) ? '' : search,
		hash: buildHash({
			view: hides(lng, lat) ? null : { z: map?.getZoom() ?? 17, lat, lon: lng, pitch: map?.getPitch() ?? 0, bearing: map?.getBearing() ?? 0 },
			whole,
			on: layersOn(d),
			c311: d.dots,
			...dates(d),
			...cardLink(sel, d.records, d.places, hides)
		})
	};
}

/** What goes after a district's address to open its map on an address found on the front page. @param {Found} at */
export function foundLink(at) {
	const view = nearSomeone(at.lon, at.lat) ? null : { z: 17, lat: at.lat, lon: at.lon };
	const hash = buildHash({ view, ...cardLink(asFound(at), [], [], nearSomeone) });
	return hash ? `#${hash}` : '';
}

/** What goes after another district's address: the same dates, and the layers when they are not saved anyway.
 * @param {Choices} d @param {boolean} saved */
export function otherLink(d, saved) {
	const hash = buildHash({ view: null, on: saved ? null : layersOn(d), c311: saved ? null : d.dots, ...dates(d) });
	return hash ? `#${hash}` : '';
}
