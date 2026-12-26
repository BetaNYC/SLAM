// Address search (#59): pure logic behind AddressSearch.svelte, unit-tested in
// tests/addressSearch.test.js against recorded real GeoSearch responses.
//
// GeoSearch v2 is keyless. Endpoints, the `text` parameter and the GeoJSON response
// (features[].properties.label, geometry [lon, lat]) are from the official docs source,
// https://github.com/NYCPlanning/labs-geosearch-docs (src/pages/docs.js). The BIN is PAD's
// `properties.addendum.pad.bin`, seen in every recorded response (tests/fixtures/).
// The docs ask clients to throttle typing and to expect out-of-order responses; both
// are handled in the component (a pause before asking, and `latest` in core/load.js for ordering).

import { distanceM, featureAt } from './core/shapes.js';

export const GEOSEARCH = 'https://geosearch.planninglabs.nyc/v2';
export const MIN_CHARS = 2;
export const MAX_SUGGESTIONS = 5;
export const DEBOUNCE_MS = 250;

/** Fetch options for every GeoSearch call: nothing typed is kept by the browser cache,
 * no cookies, no referrer (so GeoSearch does not learn which page you were on). */
export const FETCH_OPTS = /** @type {RequestInit} */ ({ cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });

/** @param {string} text */
export function autocompleteUrl(text) {
	return `${GEOSEARCH}/autocomplete?` + new URLSearchParams({ text: text.trim() });
}

/** Full-text search, used when Enter is pressed with no suggestion highlighted.
 * @param {string} text */
export function searchUrl(text) {
	return `${GEOSEARCH}/search?` + new URLSearchParams({ text: text.trim(), size: '1' });
}

/** @param {string} text */
export function shouldQuery(text) {
	return text.trim().length >= MIN_CHARS;
}

/** Same rule as the pipeline's transform.real_bin: 7 digits, borough 1-5, and not a
 * placeholder "million BIN" (x000000).
 * @param {unknown} b */
export function realBin(b) {
	const s = String(b ?? '').trim();
	return /^[1-5]\d{6}$/.test(s) && s.slice(1) !== '000000' ? s : null;
}

/**
 * @typedef {{label: string, bin: string | null, lon: number, lat: number}} Suggestion
 * @param {any} geojson a GeoSearch /v2/autocomplete or /v2/search response
 * @returns {Suggestion[]}
 */
export function toSuggestions(geojson) {
	/** @type {Suggestion[]} */
	const out = [];
	const seen = new Set();
	for (const f of geojson?.features ?? []) {
		const p = f?.properties ?? {};
		const c = f?.geometry?.coordinates;
		if (!p.label || !Array.isArray(c)) continue;
		const label = String(p.label).replace(/, USA$/, '');
		if (seen.has(label)) continue;
		seen.add(label);
		out.push({ label, bin: realBin(p.addendum?.pad?.bin), lon: Number(c[0]), lat: Number(c[1]) });
		if (out.length === MAX_SUGGESTIONS) break;
	}
	return out;
}

/**
 * Where a picked suggestion goes, given the lookup data for it (see `locate`):
 * {radius_m, bins: {bin: pageId}, points: [[pageId, lon, lat], ...]}.
 * 1. The page for its BIN, if there is one.
 * 2. Otherwise the nearest page point within index.radius_m.
 * 3. Otherwise nothing.
 * @param {Suggestion} s
 * @param {{radius_m: number, bins: Record<string, string>, points: [string, number, number][]}} index
 * @returns {{kind: 'page', id: string} | {kind: 'near', id: string, m: number} | {kind: 'none'}}
 */
export function resolvePick(s, index) {
	if (s.bin && index.bins[s.bin]) return { kind: 'page', id: index.bins[s.bin] };
	let best = null;
	let bestM = Infinity;
	for (const [id, lon, lat] of index.points) {
		if (Math.abs(lat - s.lat) > 0.001 || Math.abs(lon - s.lon) > 0.0015) continue; // ~110 m prefilter
		const m = distanceM(s.lon, s.lat, lon, lat);
		if (m < bestM) [best, bestM] = [id, m];
	}
	if (best !== null && bestM <= index.radius_m) return { kind: 'near', id: best, m: Math.round(bestM) };
	return { kind: 'none' };
}

// The pipeline's split lookup files (#85, pipeline/slam_pipeline/lookup.py), under static/data/:
export const LOOKUP_INDEX = 'data/lookup/index.json';
/** One file per borough: a BIN's first digit is its borough. @param {string} bin */
export const binsFile = (bin) => `data/lookup/bins-${bin[0]}.json`;
/** @param {string} slug */
export const pointsFile = (slug) => `data/lookup/points-${slug}.json`;
/** One district's outline, loaded only to place a search that finds nothing (#104). @param {string} slug */
export const outlineFile = (slug) => `data/lookup/outline-${slug}.json`;

/**
 * Districts whose page points could be within `radius_m` of the spot: the bbox of each district's
 * points (from lookup/index.json), padded by the radius.
 * @param {number} lon @param {number} lat
 * @param {{radius_m: number, districts: Record<string, {bbox: number[]}>}} index
 */
export function districtsNear(lon, lat, index) {
	const dLat = index.radius_m / 111320;
	const dLon = index.radius_m / (111320 * Math.cos((lat * Math.PI) / 180));
	return Object.entries(index.districts ?? {})
		.filter(([, d]) => d.bbox && lon >= d.bbox[0] - dLon && lon <= d.bbox[2] + dLon && lat >= d.bbox[1] - dLat && lat <= d.bbox[3] + dLat)
		.map(([slug]) => slug);
}

/**
 * Load only the lookup files a pick needs, then resolve it (#85):
 * - with a BIN: that borough's bins file; a hit ends there (one small file);
 * - otherwise lookup/index.json, then the points file of each district near the spot.
 * `load(path)` returns the parsed JSON (and should cache, as #lib/siteData.js does); it may throw.
 * @param {Suggestion} s
 * @param {(path: string) => Promise<any>} load
 * @returns {Promise<{kind: 'page', id: string} | {kind: 'near', id: string, m: number} | {kind: 'none'}>}
 */
export async function locate(s, load) {
	if (s.bin) {
		const { bins } = await load(binsFile(s.bin));
		if (bins?.[s.bin]) return { kind: 'page', id: bins[s.bin] };
	}
	const index = await load(LOOKUP_INDEX);
	const files = await Promise.all(districtsNear(s.lon, s.lat, index).map((slug) => load(pointsFile(slug))));
	return resolvePick({ ...s, bin: null }, { radius_m: index.radius_m, bins: {}, points: files.flat() });
}

/**
 * Districts whose outline's bbox (lookup/index.json `area`) holds the spot (#104).
 * @param {number} lon @param {number} lat
 * @param {{districts: Record<string, {area?: number[]}>}} index
 */
export function districtsCovering(lon, lat, index) {
	return Object.entries(index.districts ?? {})
		.filter(([, d]) => d.area && lon >= d.area[0] && lon <= d.area[2] && lat >= d.area[1] && lat <= d.area[3])
		.map(([slug]) => slug);
}

/**
 * Which district a spot is in, loading only the outlines whose bbox holds it (#104): usually one,
 * none outside every district. Before #104 this loaded every outline (districts.geojson).
 * @param {number} lon @param {number} lat
 * @param {(path: string) => Promise<any>} load
 * @returns {Promise<string | null>}
 */
export async function districtFor(lon, lat, load) {
	const index = await load(LOOKUP_INDEX);
	const features = await Promise.all(districtsCovering(lon, lat, index).map((slug) => load(outlineFile(slug))));
	return districtAt(lon, lat, { features });
}

/** Which district a point falls in, given GeoJSON features with `properties.slug`; null if none.
 * @param {number} lon @param {number} lat @param {any} districts */
export const districtAt = (lon, lat, districts) => /** @type {any} */ (featureAt(lon, lat, districts))?.properties.slug ?? null;

/**
 * Keyboard model for the WAI-ARIA combobox pattern (list autocomplete, manual selection):
 * https://www.w3.org/WAI/ARIA/apg/patterns/combobox/
 * Returns the next highlighted option index (-1 = none, focus stays in the input).
 * @param {string} key @param {number} active @param {number} count
 */
export function nextActive(key, active, count) {
	if (count === 0) return -1;
	if (key === 'ArrowDown') return active < 0 || active >= count - 1 ? 0 : active + 1;
	if (key === 'ArrowUp') return active <= 0 ? count - 1 : active - 1;
	return active;
}

/** Text for the polite live region after suggestions arrive.
 * @param {number} n */
export function countMessage(n) {
	if (n === 0) return 'No suggestions.';
	return `${n} suggestion${n === 1 ? '' : 's'}. Use up and down arrows to choose, Enter to open.`;
}
