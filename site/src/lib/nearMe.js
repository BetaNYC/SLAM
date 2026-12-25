// "Near me" (#156): find someone once, when they tap, and say what is around them. Shared by the front
// page and the district map; the maps' own code only draws it. Tested in tests/nearMe.test.js and
// e2e/near-me.spec.js.
//
// The spot is private. It lives in this page's memory only: never in the link, in browser storage, or in
// a request our code makes. The district is found here, from the full outlines, by loading only the
// outlines whose box holds the spot (districtFor), so the web host can tell the district and no more.
// Geolocation API: https://developer.mozilla.org/en-US/docs/Web/API/Geolocation/getCurrentPosition
import { districtAt, districtFor, distanceM, outlineFile } from './addressSearch.js';
import { CALLS, RECORDS, unpack } from './dotFile.js';
import { FT_TO_M, circle } from './rings.js';

/** How far "near" reaches, in feet. */
export const NEAR_FT = 1000;
/** A reading better than this counts as good. */
const ROUGH_FT = 100;
/** A link never puts the map within this many meters of someone. */
const HIDE_M = 1000;

/** The button's picture, for a 24 by 24 icon. */
export const AIM = 'M12 2v4M12 18v4M2 12h4M18 12h4M18 12a6 6 0 1 1-12 0a6 6 0 1 1 12 0M12 12v.01';
export const FINDING = 'Finding you…';
const NOT_LOADED = 'That did not load. Try again.';
const OUTSIDE = "You are outside New York City's districts, so there is nothing to show near you. Type a city address in the search box instead.";
/** By GeolocationPositionError.code. @type {Record<number, string>} */
const NO = {
	1: 'Your location was not shared, and that is fine. Type an address in the search box instead. To use Near me later, allow location for this site in your browser.',
	2: 'Your device could not find its location. Try again, or type an address in the search box.',
	3: 'Finding you took too long. Try again, or type an address in the search box.'
};

/**
 * Where someone is. `m`: the device's own doubt, in meters. `maybe`: the reading is rough enough that they
 * could be in another district. `edge`: something within NEAR_FT is outside the district.
 * @typedef {{lon: number, lat: number, m: number, slug: string, maybe: boolean, edge: boolean}} Here
 */

/** Every spot found since the site was opened. A place is not less private because its card is closed, a
 * newer reading came, or another page of the site is open, so nothing is ever taken off this list.
 * @type {[number, number][]} */
const found = [];

/** Would this map view, in a link, give someone away? @param {number} lon @param {number} lat */
export const nearSomeone = (lon, lat) => found.some((p) => distanceM(lon, lat, ...p) < HIDE_M);

/** @param {{lon: number, lat: number}} o @param {number} ft @param {any} outline a GeoJSON feature */
const crosses = (o, ft, outline) => circle([o.lon, o.lat], ft).some(([x, y]) => !districtAt(x, y, { features: [outline] }));

/**
 * One reading, and the district it is in. Call it only from a tap. Fails with words to show as they are.
 * @param {(path: string) => Promise<any>} load cachedLoader (#lib/addressSearch.js)
 * @param {Geolocation} [geo]
 * @returns {Promise<Here>}
 */
export async function whereAmI(load, geo = globalThis.navigator?.geolocation) {
	if (!geo) throw new Error(NO[2]);
	const { longitude: lon, latitude: lat, accuracy: m } = await new Promise((ok, no) =>
		geo.getCurrentPosition(
			(p) => ok(p.coords),
			(e) => no(new Error(NO[e.code] ?? NO[2])),
			{ enableHighAccuracy: true, timeout: 12_000, maximumAge: 0 }
		)
	);
	found.push([lon, lat]);
	let slug, outline;
	try {
		slug = await districtFor(lon, lat, load);
		outline = slug && (await load(outlineFile(slug)));
	} catch {
		throw new Error(NOT_LOADED);
	}
	if (!slug) throw new Error(OUTSIDE);
	const o = { lon, lat, m, slug };
	return { ...o, maybe: m / FT_TO_M > ROUGH_FT && crosses(o, m / FT_TO_M, outline), edge: crosses(o, NEAR_FT, outline) };
}

/** 88 meters is "300 feet"; 2.5 kilometers is "1.6 miles". Rounded up, so it never sounds better than it is. @param {number} m */
function about(m) {
	const ft = m / FT_TO_M;
	if (ft <= 1000) return `${(Math.ceil(ft / 50) * 50).toLocaleString('en-US')} feet`;
	const miles = (Math.ceil(ft / 528) / 10).toFixed(1);
	return miles === '1.0' ? '1 mile' : `${miles} miles`;
}
/** What to say about a rough reading, or '' for a good one. @param {{m: number}} o */
export const roughWords = (o) => (o.m / FT_TO_M > ROUGH_FT ? `Your device gave a rough location. You are somewhere within about ${about(o.m)} of the dot.` : '');
/** Is this reading good enough to say what is next to someone? A phone may share only an area miles wide. @param {{m: number}} o */
export const canCount = (o) => o.m / FT_TO_M <= NEAR_FT;
export const NOT_KEPT = 'Your location is not saved and not in the link. The street map did load for this area.';

/** What is counted, in order: words for one, words for more, and the lists they come from. */
const KINDS = [
	['active liquor license', 'active liquor licenses', 'liquor_active'],
	['pending liquor application', 'pending liquor applications', 'liquor_pending'],
	['cannabis shop or license', 'cannabis shops and licenses', 'cannabis_retail', 'cannabis_license'],
	['outdoor dining permit', 'outdoor dining permits', 'dining_out']
];

/** @typedef {{n: number, words: string, closest: {name: string, aid?: string, at: [number, number], ft: number} | null}} NearRow */

/**
 * How many of each are within NEAR_FT in a straight line, with the closest of each. The lists hold one
 * district's records, so nothing across the line is counted.
 * @param {{lon: number, lat: number}} o @param {any[]} points the record dots
 * @param {any[]} calls the 311 complaints @returns {NearRow[]}
 */
export function countNear(o, points, calls) {
	/** @param {any[]} features @param {string} one @param {string} many @returns {NearRow} */
	const row = (features, one, many) => {
		let n = 0, best = null, ft = Infinity;
		for (const f of features) {
			const c = f.geometry?.coordinates;
			const d = c ? distanceM(o.lon, o.lat, c[0], c[1]) / FT_TO_M : Infinity;
			if (d > NEAR_FT) continue;
			n++;
			if (d < ft) [best, ft] = [f, d];
		}
		const p = best?.properties;
		return { n, words: n === 1 ? one : many, closest: best && { name: p.name || p.s || p.street || 'no name in the source', aid: p.aid || undefined, at: best.geometry.coordinates, ft } };
	};
	return [
		...KINDS.map(([one, many, ...src]) => row(points.filter((f) => src.includes(f.properties.source)), one, many)),
		row(calls, '311 complaint', '311 complaints')
	];
}

/** Load the district's own files and count. Fails with words to show. @param {Here} o @param {(path: string) => Promise<any>} load */
export async function countHere(o, load) {
	const [dots, calls] = await Promise.all([load(`${o.slug}/dots.json`), load(`${o.slug}/c311.json`)]).catch(() => {
		throw new Error(NOT_LOADED);
	});
	return countNear(o, unpack(dots, RECORDS), unpack(calls, CALLS));
}

/** The box around what was counted, or around the whole rough circle. @param {Here} o @returns {[[number, number], [number, number]]} */
export function nearBox(o) {
	const [n, e, s, w] = circle([o.lon, o.lat], Math.max(NEAR_FT, o.m / FT_TO_M), 4);
	return [[w[0], s[1]], [e[0], n[1]]];
}

/**
 * Draw where someone is: a dot, and a circle if the reading is rough. MapLibre GL JS 6 (Marker, addSource,
 * addLayer). Gives back something to remove it with, like a pin.
 * @param {any} map @param {any} Marker @param {{lon: number, lat: number, m: number}} o @param {string} [before] a layer id to draw the circle under
 */
export function drawYou(map, Marker, o, before) {
	/** @param {any[]} features */
	const fc = (features) => ({ type: 'FeatureCollection', features });
	const ring = fc(roughWords(o) ? [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [circle([o.lon, o.lat], o.m / FT_TO_M)] } }] : []);
	if (map.getSource('you')) map.getSource('you').setData(ring);
	else {
		map.addSource('you', { type: 'geojson', data: ring });
		map.addLayer({ id: 'you', type: 'fill', source: 'you', paint: { 'fill-color': '#1d6ff2', 'fill-opacity': 0.12 } }, before);
		map.addLayer({ id: 'you-line', type: 'line', source: 'you', paint: { 'line-color': '#1d6ff2', 'line-width': 2 } }, before);
	}
	const el = document.createElement('div');
	el.className = 'you';
	el.setAttribute('role', 'img');
	el.setAttribute('aria-label', 'You are here');
	// Taps go through it to whatever is underneath.
	el.style.cssText = 'width:22px;height:22px;border-radius:50%;background:#1d6ff2;border:4px solid #fff;box-shadow:0 0 0 1px #14305e,0 2px 6px #0007;pointer-events:none';
	const dot = new Marker({ element: el }).setLngLat([o.lon, o.lat]).addTo(map);
	return {
		remove() {
			dot.remove();
			map.getSource('you')?.setData(fc([]));
		}
	};
}
