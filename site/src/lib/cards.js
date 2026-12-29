// What a card on the district map is about, and the way from a dot to its card and back through a link.
// Plain functions, tested in tests/cards.test.js.
import { pointSummaries } from './c311Display.js';

/** @typedef {{kind: 'record' | 'address' | 'c311point' | 'sw' | 'area', aid?: string, props?: any, at?: [number, number], typed?: boolean}} Sel `typed`: an address someone looked up here. */

/** Same coordinates, to the 6 decimals the files and links have. @param {number[]} a @param {number[]} b */
export const same = (a, b) => Math.abs(a[0] - b[0]) < 6e-7 && Math.abs(a[1] - b[1]) < 6e-7;
/** @param {any[]} features @param {number[]} at @returns {any[]} */
export const atSpot = (features, at) => features.filter((f) => f.geometry && same(f.geometry.coordinates, at));
/** The complaints at one spot, added up. @param {any[]} calls @param {number[]} at @returns {any} */
export const summary = (calls, at) => pointSummaries({ features: atSpot(calls, at) }).features[0]?.properties ?? null;

/** @param {any} f a record's dot @returns {Sel} */
export const asRecord = (f) => ({ kind: 'record', aid: f.properties.aid || undefined, props: f.properties, at: f.geometry.coordinates });
/** @param {any} f a school or a house of worship @returns {Sel} */
export const asPlace = (f) => ({ kind: 'sw', props: f.properties, at: f.geometry.coordinates });
/** @param {any[]} calls @param {any} at @returns {Sel} */
export const asSpot = (calls, at) => ({ kind: 'c311point', aid: summary(calls, at)?.aid || undefined, at });

/** An address someone looked up. A page nearby stands in for one with none of its own: `m` is how far away it is (#59).
 * @param {{label: string, lon: number, lat: number, href?: string}} o @returns {Sel} */
export function asFound({ label, lon, lat, href }) {
	const { id: aid, m } = Object.fromEntries(new URLSearchParams(href?.split('?')[1]));
	return { kind: 'address', typed: true, aid, props: aid && !m ? undefined : { label, m: +m || null }, at: [lon, lat] };
}

/** What else is drawn at exactly the open dot's spot, under it. An address's own card lists all its records.
 * @param {Sel | null} sel @param {Record<string, boolean>} on @param {any[]} records @param {any[]} places @returns {Sel[]} */
export function matesOf(sel, on, records, places) {
	const { kind, at, aid, props } = sel ?? {};
	if (!at || (kind !== 'record' && kind !== 'sw')) return [];
	const here = (/** @type {any[]} */ list, /** @type {string} */ key) => list.filter((f) => on[f.properties[key]] && f.properties !== props && (!aid || f.properties.aid !== aid) && same(f.geometry.coordinates, at));
	return [...here(records, 'source').map(asRecord), ...here(places, 'k').map(asPlace)];
}

/** The word for each card in a link. @type {Record<string, import('./mapState.js').Pick['kind']>} */
const PICK = { sw: 'sw', c311point: 'c311', record: 'rec', address: 'at' };

/** The parts of a link that say which card is open. @param {Sel | null} sel @param {any[]} records @param {any[]} places
 * @param {(lon: number, lat: number) => boolean} hides is this place too close to where someone is? (#156) */
export function cardLink(sel, records, places, hides) {
	const at = sel?.at && sel.kind !== 'area' && !hides(sel.at[0], sel.at[1]) ? sel.at : null;
	const list = sel?.kind === 'sw' ? places : sel?.kind === 'record' ? records : null;
	const i = at && list ? atSpot(list, at).findIndex((f) => f.properties === sel?.props) : 0;
	return {
		sel: (at || !sel?.props?.m ? sel?.aid : null) ?? null, // never a neighbor's page without saying so
		pick: at && sel ? { kind: PICK[sel.kind], lon: at[0], lat: at[1], i } : null,
		q: at && sel?.kind === 'address' ? sel.props?.label : null,
		m: at && sel?.kind === 'address' ? sel.props?.m : null
	};
}

/** The card a link was made with, or null. @param {import('./mapState.js').MapState} link @param {any[]} records @param {any[]} places @param {any[]} calls @returns {Sel | null} */
export function cardOf({ sel: aid, pick, q, m }, records, places, calls) {
	if (pick) {
		const at = /** @type {[number, number]} */ ([pick.lon, pick.lat]);
		if (pick.kind === 'at') return { kind: 'address', aid: aid ?? undefined, props: q ? { label: q, m } : undefined, at };
		const here = atSpot(pick.kind === 'sw' ? places : pick.kind === 'rec' ? records : calls, at);
		const f = here[pick.i ?? 0] ?? here[0];
		if (f) return pick.kind === 'sw' ? asPlace(f) : pick.kind === 'rec' ? asRecord(f) : { kind: 'c311point', aid: aid ?? undefined, at: f.geometry.coordinates };
	}
	if (!aid) return null;
	const f = records.find((x) => x.properties.aid === aid) ?? calls.find((x) => x.properties.aid === aid);
	return { kind: 'address', aid, at: f?.geometry.coordinates };
}
