/**
 * Map state that survives Back/Forward and return visits (#75).
 *
 * - The view (zoom, center), the layers that are on, the 311 style and the selected address
 *   live in the URL hash, e.g. #v=15.20/40.70412/-73.92131&on=liquor_pending,liquor_active&c311=stacks&sel=3072409
 *   so Back from an address page lands on the same view, and a view can be shared as a link.
 *   A tilted or turned map adds its tilt and turn in whole degrees, e.g. &pitch=55&bearing=-20
 *   (#132: 3D chips); only when they are not zero, so a flat map's link is what it always was.
 * - Layer choices (not the view) are also remembered in localStorage for the next visit.
 *
 * Order on load: URL hash, then saved preferences, then MAP_DEFAULTS. Layers that came from the
 * hash are not saved until the person changes something (prefsGate, #118).
 * "Reset to default" (#114) puts MAP_DEFAULTS back, forgets the saved choices and keeps the view.
 */

export const PREFS_KEY = 'slam.map.v1';
/** One word in a link for several layers: every kind of 311 complaint, and every kind of place in "Schools
 * and worship". Links from before each kind had its own switch say only these (#141).
 * @type {Record<string, string[]>} */
export const GROUPS = { c311: ['noise', 'drinking', 'dining', 'other'], sw: ['school', 'worship', 'religious'] };
/** Every layer the map knows, in the order a link lists them. */
export const KEYS = ['liquor_active', 'liquor_pending', 'liquor_inactive', 'cannabis_retail', 'cannabis_license', 'dining_out', ...GROUPS.c311, ...GROUPS.sw, 'rings_liquor', 'rings_cannabis'];
/** What a word in a link or a saved choice stands for. `rings` was one toggle for every distance ring (#111,
 * first preview). @type {Record<string, string[]>} */
export const LEGACY_KEYS = { ...GROUPS, rings: ['rings_liquor', 'rings_cannabis'] };
/** Flat, a spot's complaints are one circle sized by count, or a dot each. `stacks` in an older link means the
 * circles: the chips it asked for now stand up when the map is in 3D. */
export const C311_MODE_KEYS = ['sized', 'dots'];
/** MapLibre's default most tilt, in degrees. */
export const MAX_PITCH = 60;

/**
 * Tilt and turn from the hash, in whole degrees: pitch 0 to MAX_PITCH, bearing -180 to 179. Zero, missing or
 * malformed comes back as 0.
 * @param {string | null} pitch @param {string | null} bearing
 */
export function parseTilt(pitch, bearing) {
	const p = Number(pitch);
	const b = Number(bearing);
	return {
		pitch: Number.isFinite(p) ? Math.round(Math.min(Math.max(p, 0), MAX_PITCH)) : 0,
		bearing: Number.isFinite(b) ? ((((Math.round(b) + 180) % 360) + 360) % 360) - 180 : 0
	};
}

/**
 * How a district's map first opens: liquor and 311 on, everything else off (Noel, 2026-12-23), written once
 * and used both for the first load and by "Reset to default" (#114), so the two cannot drift apart.
 * @type {Readonly<{on: readonly string[], c311: string}>}
 */
export const MAP_DEFAULTS = Object.freeze({
	on: Object.freeze(['liquor_active', 'liquor_pending', ...GROUPS.c311]),
	c311: 'sized'
});

/** Every key with whether it is on. @param {readonly string[]} on @returns {Record<string, boolean>} */
export const toggles = (on) => Object.fromEntries(KEYS.map((k) => [k, on.includes(k)]));

/** True when these choices are the defaults: the same layers in any order, the same 311 style.
 * @param {{on: readonly string[], c311: string | null}} prefs */
export function isDefaultPrefs(prefs) {
	const on = new Set(prefs.on);
	return on.size === MAP_DEFAULTS.on.length && MAP_DEFAULTS.on.every((k) => on.has(k)) && prefs.c311 === MAP_DEFAULTS.c311;
}

/**
 * Layer keys from a hash or saved choices: legacy keys expanded, unknown keys dropped, no repeats.
 * @param {unknown[]} keys @param {string[]} known
 * @returns {string[]}
 */
export function knownKeys(keys, known) {
	/** @type {string[]} */
	const out = [];
	for (const k of keys) for (const x of typeof k === 'string' ? (Object.hasOwn(LEGACY_KEYS, k) ? LEGACY_KEYS[k] : [k]) : []) if (known.includes(x) && !out.includes(x)) out.push(x);
	return out;
}

/**
 * @typedef {{z: number, lat: number, lon: number, pitch?: number, bearing?: number}} View
 * @typedef {{kind: 'sw' | 'c311' | 'rec' | 'at', lat: number, lon: number, i?: number}} Pick the open card, by its place: a
 *   school or house of worship, a 311 spot, a record, or a searched address. `i` is which one, when several share the spot.
 * @typedef {{view: View | null, on: string[] | null, c311: string | null, sel: string | null, from: string | null, to: string | null, whole: boolean, pick: Pick | null, q: string | null, m: number | null}} MapState
 */

/**
 * Read the hash. Anything malformed is ignored, never thrown.
 * @param {string} hash  location.hash, with or without the leading #
 * @param {string[]} [known]  every layer key the page knows
 * @returns {MapState}
 */
export function parseHash(hash, known = KEYS) {
	const p = new URLSearchParams(String(hash ?? '').replace(/^#/, ''));
	/** @type {View | null} */
	let view = null;
	const v = (p.get('v') ?? '').split('/').map(Number);
	if (v.length === 3 && v.every(Number.isFinite)) {
		const [z, lat, lon] = v;
		// Only views near New York City, at sensible zooms.
		if (z >= 8 && z <= 22 && Math.abs(lat - 40.7) < 1 && Math.abs(lon + 74) < 1) {
			view = { z, lat, lon };
			// Tilt and turn ride with the view, and only when not zero (#132).
			const t = parseTilt(p.get('pitch'), p.get('bearing'));
			if (t.pitch) view.pitch = t.pitch;
			if (t.bearing) view.bearing = t.bearing;
		}
	}
	const onRaw = p.get('on');
	const on = onRaw === null ? null : knownKeys(onRaw.split(','), known);
	const c = p.get('c311');
	const sel = p.get('sel');
	const month = (/** @type {string | null} */ m) => (m && /^20\d\d-(0[1-9]|1[0-2])$/.test(m) ? m : null);
	const at = /^(sw|c311|rec|at)\/(\d\d\.\d{1,6})\/(-\d\d\.\d{1,6})(?:\/(\d{1,3}))?$/.exec(p.get('pick') ?? '');
	return {
		view,
		on,
		c311: c === 'stacks' ? 'sized' : c && C311_MODE_KEYS.includes(c) ? c : null,
		from: month(p.get('from')),
		to: month(p.get('to')),
		whole: p.get('whole') === '1',
		pick: at && Math.abs(+at[2] - 40.7) < 1 && Math.abs(+at[3] + 74) < 1 ? { kind: /** @type {Pick['kind']} */ (at[1]), lat: +at[2], lon: +at[3], ...(at[4] ? { i: +at[4] } : {}) } : null,
		// A searched address: its words, and how many meters off the page that stands in for it is (#59).
		q: p.get('q')?.slice(0, 120) || null,
		m: /^\d{1,3}$/.test(p.get('m') ?? '') ? Number(p.get('m')) : null,
		sel: sel && /^[A-Za-z0-9_-]{1,40}$/.test(sel) ? sel : null
	};
}

/** The one word for a whole group, when all of it is on. @param {readonly string[]} on @returns {string[]} */
export function packKeys(on) {
	let out = [...on];
	for (const [word, all] of Object.entries(GROUPS)) if (all.every((k) => out.includes(k))) out = out.flatMap((k) => (k === all[0] ? [word] : all.includes(k) ? [] : [k]));
	return out;
}

/**
 * Write the hash (no leading #). Commas and slashes are kept readable.
 * `on` and `c311` may be left out (null): a link that carries only a view and a selection, so the
 * map keeps the person's saved layers or the defaults (#118). An empty `on` list is different: it
 * means every layer off. `view` is null when the view would give away where someone is (#156,
 * nearSomeone in nearMe.js): the link then opens the whole district.
 * @param {{view: View | null, on?: string[] | null, c311?: string | null, sel?: string | null, from?: string | null, to?: string | null, whole?: boolean, pick?: Pick | null, q?: string | null, m?: number | null}} s
 */
export function buildHash(s) {
	const parts = [];
	if (s.view) {
		parts.push(`v=${s.view.z.toFixed(2)}/${s.view.lat.toFixed(5)}/${s.view.lon.toFixed(5)}`);
		const t = parseTilt(String(s.view.pitch ?? 0), String(s.view.bearing ?? 0));
		if (t.pitch) parts.push(`pitch=${t.pitch}`);
		if (t.bearing) parts.push(`bearing=${t.bearing}`);
		if (t.pitch && s.whole) parts.push('whole=1'); // a tilted link without it opens with big disks (#177)
	}
	if (s.on) parts.push(`on=${packKeys(s.on).join(',')}`);
	if (s.c311) parts.push(`c311=${s.c311}`);
	if (s.from) parts.push(`from=${s.from}`);
	if (s.to) parts.push(`to=${s.to}`);
	if (s.sel) parts.push(`sel=${s.sel}`);
	if (s.pick) parts.push(`pick=${s.pick.kind}/${s.pick.lat.toFixed(6)}/${s.pick.lon.toFixed(6)}${(s.pick.i ?? 0) > 0 ? `/${s.pick.i}` : ''}`);
	if (s.q) parts.push(`q=${encodeURIComponent(s.q)}`);
	if (s.m) parts.push(`m=${s.m}`);
	return parts.join('&');
}

/**
 * Saved layer choices, or null. Never throws (private mode, blocked storage, bad JSON).
 * @param {Storage | undefined} storage
 * @param {string[]} [known]
 * @returns {{on: string[], c311: string | null} | null}
 */
export function loadPrefs(storage, known = KEYS) {
	try {
		const raw = storage?.getItem(PREFS_KEY);
		if (!raw) return null;
		const o = JSON.parse(raw);
		if (!Array.isArray(o?.on)) return null;
		return {
			on: knownKeys(o.on, known),
			c311: C311_MODE_KEYS.includes(o.c311) ? o.c311 : null
		};
	} catch {
		return null;
	}
}

/**
 * @param {Storage | undefined} storage
 * @param {{on: string[], c311: string}} prefs
 */
export function savePrefs(storage, prefs) {
	try {
		storage?.setItem(PREFS_KEY, JSON.stringify({ on: prefs.on, c311: prefs.c311 }));
	} catch {
		// Storage can be full or blocked; preferences are a convenience, not required.
	}
}

/**
 * Whether the map may save layer choices yet (#118). A link that carries layers (from "See on map"
 * on an address page, or one someone shared) shows those layers without saving them, so it does
 * not replace the person's own choices. Saving starts once they change something in the Layers box
 * or press "Reset to default". A load without layers in the link saves as before.
 * @param {string[] | null} hashOn  parseHash(...).on for the link the map opened with
 */
export function prefsGate(hashOn) {
	let open = hashOn === null;
	return {
		/** True once the map may save. */
		get open() {
			return open;
		},
		/** The person changed something on the map. */
		touch() {
			open = true;
		}
	};
}

/**
 * Forget the saved layer choices: removes only SLAM's own key. Never throws.
 * @param {Storage | undefined} storage
 */
export function clearPrefs(storage) {
	try {
		storage?.removeItem(PREFS_KEY);
	} catch {
		// Blocked storage: nothing was saved there either.
	}
}

/**
 * Save choices that differ from the defaults; forget them when they match (#114). A browser that
 * has nothing saved follows the defaults, so a later change to the defaults reaches it, and a
 * reset stays reset while the map keeps writing its state on every pan and toggle.
 * @param {Storage | undefined} storage
 * @param {{on: string[], c311: string}} prefs
 */
export function storePrefs(storage, prefs) {
	if (isDefaultPrefs(prefs)) clearPrefs(storage);
	else savePrefs(storage, prefs);
}
