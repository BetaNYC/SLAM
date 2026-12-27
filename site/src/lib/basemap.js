// The street map every SLAM map uses: BetaNYC's own copy of New York City, the one BoardStat draws (#178). It is a
// Protomaps cut of OpenStreetMap in one file (nyc-<day>.pmtiles), read in parts, in Protomaps' `grayscale` colors. If it does
// not answer, OpenFreeMap; if that does not either, a plain ground, so our own layers always show.
// Docs: https://docs.protomaps.com/basemaps/maplibre (style, letters, icons), https://docs.protomaps.com/pmtiles/maplibre

/** Where the street map is, and the only place that says so. The letters (fonts/) and icons (sprites/) are beside it.
 * The name has the day of the cut: browsers keep the file for a year, so a new cut gets a new name. (README, "Street map".) VITE_STREETS_URL is for trying another copy. */
export const STREETS_URL = import.meta.env?.VITE_STREETS_URL ?? 'https://data.beta.nyc/basemap/nyc-20261103.pmtiles';
const FOLDER = STREETS_URL.slice(0, STREETS_URL.lastIndexOf('/') + 1);
const FLAVOR = 'grayscale';
/** What the page asks for before its code runs, and checks: the letters of our own labels, and the index of the icons. */
export const STREETS_PROBES = [`${FOLDER}fonts/Noto%20Sans%20Medium/0-255.pbf`, `${FOLDER}sprites/${FLAVOR}.json`];
export const STREETS_CREDIT = '<a href="https://protomaps.com">Protomaps</a> © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
export const FALLBACK_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
/** Only a ground. With no `glyphs`, MapLibre writes our labels in the reader's own fonts. */
export const PLAIN_STYLE = { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#f9faff' } }] };
export const DEFAULT_TIMEOUT_MS = 8000;

/** @typedef {'gray' | 'fallback' | 'plain'} Kind
 * @typedef {{kind: Kind, style: any, tile?: any, reason?: string}} Basemap `tile` reads one piece of our file, for MapLibre's addProtocol */

/** BoardStat's style. @param {any[]} layers Protomaps' own, from `@protomaps/basemaps` */
export const grayStyle = (layers) => ({
	version: 8,
	glyphs: `${FOLDER}fonts/{fontstack}/{range}.pbf`,
	sprite: `${FOLDER}sprites/${FLAVOR}`,
	sources: { protomaps: { type: 'vector', url: `pmtiles://${STREETS_URL}`, attribution: STREETS_CREDIT } },
	layers
});

/** The gray street map, once its file has answered with its first part, and the letters and icons are there too.
 * @param {AbortSignal} signal */
export async function openStreets(signal) {
	const [{ PMTiles, Protocol }, { layers, namedFlavor }] = await Promise.all([import('pmtiles'), import('@protomaps/basemaps')]);
	const file = new PMTiles(STREETS_URL), protocol = new Protocol();
	const probes = STREETS_PROBES.map(async (u) => {
		const r = await fetch(u, { signal });
		if (!r.ok) throw new Error(`HTTP ${r.status} from ${u}`);
	});
	await Promise.all([file.getHeader(), ...probes]); // the header is kept, so the map does not ask for it again
	protocol.add(file);
	return { style: grayStyle(layers('protomaps', namedFlavor(FLAVOR), { lang: 'en' })), tile: protocol.tile };
}

/** True if `s` looks like a usable MapLibre style. @param {any} s */
export function isUsableStyle(s) {
	return !!s && s.version === 8 && s.sources && typeof s.sources === 'object' && Array.isArray(s.layers) && s.layers.length > 0;
}

/**
 * Run `fn(signal)` with a deadline. On timeout the signal is aborted, so pending fetches stop
 * downloading, and the promise rejects.
 * @template T
 * @param {(signal: AbortSignal) => Promise<T>} fn
 * @param {number} ms
 * @returns {Promise<T>}
 */
function withDeadline(fn, ms) {
	const ac = new AbortController();
	return new Promise((res, rej) => {
		const t = setTimeout(() => {
			ac.abort();
			rej(new Error(`timed out after ${ms} ms`));
		}, ms);
		fn(ac.signal).then(
			(v) => (clearTimeout(t), res(v)),
			(e) => (clearTimeout(t), ac.abort(), rej(e))
		);
	});
}

/**
 * The first street map that answers in time.
 * @param {{ open?: (signal: AbortSignal) => Promise<{style: any, tile: any}>, fetch?: typeof fetch, timeoutMs?: number }} [opts]
 * @returns {Promise<Basemap>}
 */
export async function chooseBasemap({ open = openStreets, ...opts } = {}) {
	try {
		return { kind: 'gray', ...(await withDeadline(open, opts.timeoutMs ?? DEFAULT_TIMEOUT_MS)) };
	} catch (err) {
		return { ...(await backupBasemap(opts)), reason: /** @type {Error} */ (err).message };
	}
}

/** OpenFreeMap, or a plain ground. @param {{ fetch?: typeof fetch, timeoutMs?: number }} [opts] @returns {Promise<Basemap>} */
export async function backupBasemap({ fetch: f = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
	try {
		const style = await withDeadline(async (signal) => {
			const r = await f(FALLBACK_STYLE_URL, { signal });
			if (!r.ok) throw new Error(`HTTP ${r.status}`);
			return r.json();
		}, timeoutMs);
		if (!isUsableStyle(style)) throw new Error('not a usable MapLibre style');
		return { kind: 'fallback', style };
	} catch (err) {
		return { kind: 'plain', style: PLAIN_STYLE, reason: /** @type {Error} */ (err).message };
	}
}

/**
 * True if a MapLibre `error` event comes from our street map: a tile (the event carries `sourceId`, added by MapLibre's
 * TileManager), or its icons (an AJAXError carries `url`). Letters are not here: MapLibre draws a missing one itself.
 * @param {any} e
 */
export function isStreetsError(e) {
	return e?.sourceId === 'protomaps' || [e?.error?.url, e?.error?.message].some((s) => typeof s === 'string' && s.includes(FOLDER) && !s.includes('.pbf'));
}

/**
 * Decides, from MapLibre `error` events, when to leave our street map for the backup. Fires `onSwitch` on the first
 * error and never again: at most one switch per page view. Starting on a backup, it never fires.
 * @param {Kind} kind the basemap the map started on
 * @param {() => void} onSwitch
 */
export function basemapSwitcher(kind, onSwitch) {
	let switched = kind !== 'gray';
	return {
		/** @param {any} e @returns {boolean} true if this event caused the switch */
		handle(e) {
			if (switched || !isStreetsError(e)) return false;
			switched = true;
			onSwitch();
			return true;
		},
		get switched() {
			return switched;
		}
	};
}

/**
 * A MapLibre `transformStyle` for `map.setStyle(backup, { transformStyle })`: keeps
 * every source the old one did not have (our overlays: districts, points, 311, schools and
 * worship, and any added later) and the layers drawn from them, in their order and with their
 * current visibility, on top of the new basemap.
 * @param {Iterable<string>} baseSourceIds source ids that belong to the basemap being replaced
 * @param {string[]} [font] if given, the text-font every carried label switches to
 */
export function carryOverlays(baseSourceIds, font) {
	const base = new Set(baseSourceIds);
	/** @param {any} prev @param {any} next */
	return (prev, next) => {
		if (!prev) return next;
		const sources = Object.fromEntries(Object.entries(prev.sources ?? {}).filter(([id]) => !base.has(id)));
		let layers = (prev.layers ?? []).filter((/** @type {any} */ l) => l.source && l.source in sources);
		// Each basemap serves its own fonts, so carried labels must ask the new one for a font it has.
		if (font) layers = layers.map((/** @type {any} */ l) => (l.layout?.['text-font'] ? { ...l, layout: { ...l.layout, 'text-font': font } } : l));
		return { ...next, sources: { ...next.sources, ...sources }, layers: [...next.layers, ...layers] };
	};
}

/** The label font each street map has. @type {Record<Kind, string[]>} */
export const LABEL_FONT = { gray: ['Noto Sans Medium'], fallback: ['Noto Sans Bold'], plain: ['Noto Sans Medium'] };

/** One sentence saying where the street map comes from. @param {Kind} kind */
export const basemapNote = (kind) =>
	({
		gray: 'Street map: Protomaps, from OpenStreetMap data.',
		fallback: "BetaNYC's street map did not load, so this map uses OpenFreeMap (OpenStreetMap data) instead.",
		plain: 'The street map could not load. The rest of the map still works.'
	})[kind];
