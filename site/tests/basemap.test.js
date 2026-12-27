// The street map module (#lib/basemap.js). node --test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
	FALLBACK_STYLE_URL,
	LABEL_FONT,
	PLAIN_STYLE,
	STREETS_URL,
	STREETS_PROBES,
	backupBasemap,
	basemapNote,
	basemapSwitcher,
	carryOverlays,
	chooseBasemap,
	grayStyle,
	isStreetsError,
	isUsableStyle
} from '../src/lib/basemap.js';
import { layers, namedFlavor } from '@protomaps/basemaps';

const FOLDER = new URL('.', STREETS_URL).href;
const gray = grayStyle(layers('protomaps', namedFlavor('grayscale'), { lang: 'en' }));
const osm = { version: 8, sources: { openmaptiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } }, layers: [{ id: 'background', type: 'background' }] };

/** @param {number} status @param {any} body @returns {any} */
const res = (status, body) => ({ ok: status === 200, status, json: async () => body });
/** @param {(u: string, o: any) => Promise<any>} f @returns {any} */
const fakeFetch = (f) => (/** @type {any} */ u, /** @type {any} */ o) => f(String(u), o);
const opens = async () => ({ style: gray, tile: 'reads a tile' });
const broken = async () => { throw new Error('HTTP 503'); };
const never = () => new Promise(() => {});

test("the style: BoardStat's gray one, with its file, letters and icons in one folder, and the OpenStreetMap credit", () => {
	assert.ok(isUsableStyle(gray));
	assert.deepEqual(Object.keys(gray.sources), ['protomaps']);
	assert.equal(gray.sources.protomaps.url, `pmtiles://${STREETS_URL}`);
	assert.match(gray.sources.protomaps.attribution, /protomaps\.com.*openstreetmap\.org\/copyright/);
	assert.equal(gray.glyphs, `${FOLDER}fonts/{fontstack}/{range}.pbf`);
	assert.equal(gray.sprite, `${FOLDER}sprites/grayscale`);
	// The letters the style asks for are in BoardStat's folder (all but Devanagari, for a name in that script), and the
	// ones asked for early are the ones our own labels use.
	const fonts = new Set(JSON.stringify(gray.layers).match(/Noto Sans \w+/g));
	assert.deepEqual([...fonts].sort(), ['Noto Sans Devanagari', 'Noto Sans Italic', 'Noto Sans Medium', 'Noto Sans Regular']);
	assert.deepEqual(STREETS_PROBES.map(decodeURIComponent), [`${FOLDER}fonts/${LABEL_FONT.gray[0]}/0-255.pbf`, `${gray.sprite}.json`]);
});

test('where the street map is stands in one place, and nothing asks Esri or the City for one (#178)', () => {
	const files = readdirSync('src', { recursive: true }).map(String).filter((f) => /\.(js|svelte|html|css)$/.test(f) && !f.endsWith('whats-changed.html'));
	const text = Object.fromEntries(files.map((f) => [f, readFileSync(`src/${f}`, 'utf8')]));
	assert.deepEqual(files.filter((f) => text[f].includes('nyc.pmtiles')), ['lib/basemap.js']);
	assert.equal(text['lib/basemap.js'].match(/https?:\/\/[^'"\s]*nyc\.pmtiles/g)?.length, 1);
	assert.deepEqual(files.filter((f) => /arcgis\.com\/(tiles|arcgis)|tiles\.arcgis|powered by esri|NYC OTI/i.test(text[f])), []);
});

test('chooseBasemap uses the gray street map when its file answers', async () => {
	const b = await chooseBasemap({ open: opens, fetch: fakeFetch(async () => assert.fail('no need to ask for the backup')) });
	assert.equal(b.kind, 'gray');
	assert.equal(b.style, gray);
	assert.equal(b.tile, 'reads a tile');
});

test('chooseBasemap falls back to OpenFreeMap when the file fails or takes too long', async () => {
	/** @type {string[]} */
	const asked = [];
	const f = fakeFetch(async (u) => (asked.push(u), res(200, osm)));
	const b = await chooseBasemap({ open: broken, fetch: f });
	assert.deepEqual([b.kind, b.style, b.reason], ['fallback', osm, 'HTTP 503']);
	const slow = await chooseBasemap({ open: never, fetch: f, timeoutMs: 30 });
	assert.equal(slow.kind, 'fallback');
	assert.match(slow.reason ?? '', /timed out/);
	assert.deepEqual(asked, [FALLBACK_STYLE_URL, FALLBACK_STYLE_URL]);
});

test('with no street map at all, a plain ground: on an error, no network, a bad style, or no answer in time', async () => {
	/** @type {any[]} */
	const bad = [async () => res(503, null), async () => { throw new TypeError('Failed to fetch'); }, async () => res(200, { error: { code: 499 } }), never];
	for (const f of bad) {
		const b = await chooseBasemap({ open: broken, fetch: fakeFetch(f), timeoutMs: 30 });
		assert.deepEqual([b.kind, b.style], ['plain', PLAIN_STYLE]);
	}
	assert.ok(isUsableStyle(PLAIN_STYLE));
});

test('a backup that does not answer in time is told to stop', async () => {
	/** @type {AbortSignal | undefined} */
	let signal;
	await backupBasemap({ timeoutMs: 20, fetch: fakeFetch((u, o) => ((signal = o.signal), never())) });
	assert.equal(signal?.aborted, true);
});

test('isUsableStyle accepts v8 styles and rejects error bodies', () => {
	assert.equal(isUsableStyle(osm), true);
	for (const s of [null, undefined, {}, { error: { code: 499 } }, { version: 8, sources: {}, layers: [] }, { version: 7, sources: {}, layers: [{}] }]) assert.equal(!!isUsableStyle(s), false);
});

test('basemapNote names the source of the street map', () => {
	assert.match(basemapNote('gray'), /Protomaps, from OpenStreetMap data/);
	assert.match(basemapNote('fallback'), /OpenFreeMap \(OpenStreetMap data\) instead/);
	assert.match(basemapNote('plain'), /could not load/);
});

// After start-up: the switch from our street map to the backup (QA #69, finding 1).

/** A MapLibre tile error event, shaped as TileManager fires it (ErrorEvent + evented-parent data). */
const tileError = (/** @type {string} */ sourceId, /** @type {string} */ url) => ({
	type: 'error',
	sourceId,
	error: Object.assign(new Error(`AJAXError: Failed to fetch (0): ${url}`), { url, status: 0 })
});

test('isStreetsError recognizes our tiles and icons and nothing else', () => {
	assert.equal(isStreetsError(tileError('protomaps', STREETS_URL)), true);
	assert.equal(isStreetsError({ sourceId: 'protomaps', error: new Error('Bad response code: 500') }), true);
	// An icon error comes from the style, with no sourceId, but the AJAXError carries the URL.
	assert.equal(isStreetsError({ error: Object.assign(new Error('x'), { url: `${gray.sprite}@2x.json` }) }), true);
	assert.equal(isStreetsError({ error: new Error(`AJAXError: Not Found (404): ${FOLDER}fonts/Noto Sans Medium/19968-20223.pbf`) }), false, 'a rare letter');
	assert.equal(isStreetsError(tileError('openmaptiles', 'https://tiles.openfreemap.org/planet/1/2/3.pbf')), false);
	assert.equal(isStreetsError({ error: new Error('Layer "x" already exists on this map.') }), false);
	assert.equal(isStreetsError(undefined), false);
});

test('basemapSwitcher switches once, on the first error, and never flaps', () => {
	let n = 0;
	const s = basemapSwitcher('gray', () => n++);
	assert.equal(s.handle({ error: new Error('unrelated') }), false);
	assert.equal(s.switched, false);
	assert.equal(s.handle(tileError('protomaps', STREETS_URL)), true);
	assert.equal(s.handle(tileError('protomaps', STREETS_URL)), false);
	assert.equal(n, 1);
	assert.equal(s.switched, true);
});

test('basemapSwitcher never switches a map that started on a backup', () => {
	let n = 0;
	for (const kind of /** @type {const} */ (['fallback', 'plain'])) assert.equal(basemapSwitcher(kind, () => n++).handle(tileError('protomaps', STREETS_URL)), false);
	assert.equal(n, 0);
});

test('carryOverlays keeps every overlay source and layer, in order, with its visibility', () => {
	const pts = { type: 'FeatureCollection', features: [] };
	const prev = {
		...gray,
		sources: { ...gray.sources, district: { type: 'geojson', data: pts }, points: { type: 'geojson', data: pts }, c311: { type: 'geojson', data: pts }, sw: { type: 'geojson', data: pts } },
		layers: [
			...gray.layers,
			{ id: 'district-casing', type: 'line', source: 'district' },
			{ id: 'district-line', type: 'line', source: 'district' },
			{ id: 'complaints_311', type: 'circle', source: 'c311', layout: { visibility: 'visible' } },
			{ id: 'schools_worship', type: 'circle', source: 'sw', layout: { visibility: 'none' } },
			{ id: 'liquor_pending-halo', type: 'circle', source: 'points' },
			{ id: 'liquor_pending', type: 'circle', source: 'points', layout: { visibility: 'visible' } }
		]
	};
	const out = carryOverlays(Object.keys(gray.sources))(prev, osm);
	assert.deepEqual(Object.keys(out.sources).sort(), ['c311', 'district', 'openmaptiles', 'points', 'sw']);
	assert.deepEqual(out.layers.map((/** @type {any} */ l) => l.id), ['background', 'district-casing', 'district-line', 'complaints_311', 'schools_worship', 'liquor_pending-halo', 'liquor_pending']);
	assert.equal(out.layers.find((/** @type {any} */ l) => l.id === 'schools_worship').layout.visibility, 'none');
	assert.ok(!out.layers.some((/** @type {any} */ l) => l.source === 'protomaps'), 'no layer of the old street map survives');
	assert.equal(carryOverlays([])(undefined, osm), osm);
});

test('carryOverlays can move carried labels to the font of the new street map', () => {
	const pts = { type: 'FeatureCollection', features: [] };
	const prev = {
		...gray,
		sources: { ...gray.sources, c311: { type: 'geojson', data: pts } },
		layers: [...gray.layers, { id: 'c311-dot', type: 'circle', source: 'c311' }, { id: 'c311-label', type: 'symbol', source: 'c311', layout: { 'text-font': LABEL_FONT.gray, 'text-size': 11 } }]
	};
	const out = carryOverlays(['protomaps'], LABEL_FONT.fallback)(prev, osm);
	const label = out.layers.find((/** @type {any} */ l) => l.id === 'c311-label');
	assert.deepEqual(label.layout, { 'text-font': ['Noto Sans Bold'], 'text-size': 11 });
	assert.equal(out.layers.find((/** @type {any} */ l) => l.id === 'c311-dot').layout, undefined, 'non-text layers untouched');
	assert.deepEqual(Object.keys(out.sources), ['openmaptiles', 'c311']);
	assert.deepEqual(prev.layers.at(-1)?.layout['text-font'], ['Noto Sans Medium'], 'input not mutated');
});
