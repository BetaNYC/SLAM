// The small files (#170) hold exactly what the pipeline's own files do, and every count made from them is the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { packShapes, thinShapes, unpackShapes } from '../src/lib/cityMap.js';
import { columnsFrom } from '../src/lib/columns.js';
import { pointSummaries } from '../src/lib/c311Display.js';
import { CALLS, RECORDS, pack, unpack } from '../src/lib/dotFile.js';
import { C311_GROUPS, c311Group } from '../src/lib/format.js';
import { monthsBetween, perMonth } from '../src/lib/months.js';
import { countHere } from '../src/lib/nearMe.js';
import { LIST_PARTS, liveMapRecords, recordPoints } from '../src/lib/records.js';
import { load } from './helpers/siteFiles.js';

const read = (/** @type {string} */ f) => JSON.parse(readFileSync(`static/data/${f}`, 'utf8'));
const M = read('manifest.json');
const slugs = Object.keys(M.districts);
/** The same "random" numbers every run. */
let seed = 170;
const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const pick = (/** @type {any[]} */ list) => list[Math.floor(random() * list.length)];

test('nothing in, nothing out; and odd values come back as they were', () => {
	assert.deepEqual(unpack(pack([], CALLS), CALLS), []);
	const f = [
		{ type: 'Feature', geometry: { type: 'Point', coordinates: [-73.980022436774, 40.7] }, properties: { d: '', t: 'A "B", C', s: '', aid: '', note: null } },
		{ type: 'Feature', geometry: { type: 'Point', coordinates: [-73.980022436774, 40.7] }, properties: { d: '2025-01-01', t: 'É', s: '', aid: '1', note: 'x' } }
	];
	assert.deepEqual(unpack(JSON.parse(JSON.stringify(pack(f, CALLS))), CALLS), f);
});

test('every district: each record, complaint and list row is in the small files, unchanged and in order', async () => {
	for (const s of slugs) {
		const list = read(`${s}/list.json`);
		const dots = await load(`${s}/dots.json`);
		const live = liveMapRecords(list);
		assert.deepEqual(unpack(dots, RECORDS), live.features, s);
		assert.deepEqual(dots.expiring_dates, live.expiring_dates, s);
		assert.deepEqual(unpack(await load(`${s}/past.json`), RECORDS), recordPoints(list, ['liquor_inactive']).features, s);
		assert.deepEqual(unpack(await load(`${s}/c311.json`), CALLS), read(`${s}/points-311.geojson`).features, s);
		const parts = Object.assign({}, ...(await Promise.all(Object.keys(LIST_PARTS).map((p) => load(`${s}/list-${p}.json`)))));
		// The first tab's two lists are in the page itself.
		assert.deepEqual({ ...parts, liquor_pending: list.liquor_pending, liquor_active: list.liquor_active }, list, s);
	}
});

test('the packed shapes are the thinned shapes', async () => {
	assert.deepEqual(unpackShapes(await load('shapes.json')), thinShapes(read('districts.geojson')));
	assert.deepEqual(packShapes({ features: [] }), []);
});

test('2,100 random mixes of district, dates and kinds count the same as the pipeline\'s own file', async () => {
	const months = monthsBetween(M.complaints_311.start, M.complaints_311.through);
	let mixes = 0;
	for (const s of slugs) {
		const raw = read(`${s}/points-311.geojson`).features.map((/** @type {any} */ f) => ({ at: f.geometry.coordinates.join(), m: f.properties.d.slice(0, 7), g: c311Group(f.properties.t).key }));
		const calls = unpack(await load(`${s}/c311.json`), CALLS);
		for (let i = 0; i < 30; i++, mixes++) {
			const [from, to] = [pick(months), pick(months)].sort();
			const kinds = C311_GROUPS.map((g) => g.key).filter(() => random() < 0.6);
			const want = raw.filter((/** @type {any} */ r) => r.m >= from && r.m <= to && kinds.includes(r.g));
			const shown = calls.filter((f) => f.properties.d.slice(0, 7) >= from && f.properties.d.slice(0, 7) <= to && kinds.includes(c311Group(f.properties.t).key));
			const why = `${s} ${from} ${to} ${kinds}`;
			assert.equal(shown.length, want.length, why);
			const bars = perMonth(months, shown);
			months.forEach((m, k) => assert.equal(bars[k], want.filter((/** @type {any} */ r) => r.m === m).length, `${why} in ${m}`));
			/** @type {Record<string, number>} */
			const spots = {};
			for (const r of want) spots[r.at] = (spots[r.at] ?? 0) + 1;
			assert.deepEqual(Object.fromEntries(pointSummaries({ features: shown }).features.map((f) => [f.geometry.coordinates.join(), f.properties.n])), spots, why);
			assert.deepEqual(Object.fromEntries(columnsFrom({ features: shown }).map((c) => [`${c.lon},${c.lat}`, c.n])), spots, why);
		}
	}
	assert.ok(mixes >= 2000, `${mixes}`);
});

test('near me: 700 random spots count the same as the pipeline\'s own files', async () => {
	const FT = 0.3048;
	const KINDS = [['liquor_active'], ['liquor_pending'], ['cannabis_retail', 'cannabis_license'], ['dining_out']];
	const { distanceM } = await import('../src/lib/addressSearch.js');
	for (const slug of slugs) {
		const points = read(`${slug}/points.geojson`).features;
		if (!points.length) continue;
		const calls = read(`${slug}/points-311.geojson`).features;
		/** @type {Record<string, any>} */
		const files = { [`${slug}/dots.json`]: await load(`${slug}/dots.json`), [`${slug}/c311.json`]: await load(`${slug}/c311.json`) };
		for (let i = 0; i < 10; i++) {
			const [x, y] = pick(points).geometry.coordinates;
			const o = { lon: x + (random() - 0.5) * 0.006, lat: y + (random() - 0.5) * 0.004, m: 10, slug, maybe: false, edge: false };
			const feet = (/** @type {any[]} */ fs) => fs.map((f) => distanceM(o.lon, o.lat, f.geometry.coordinates[0], f.geometry.coordinates[1]) / FT).filter((d) => d <= 1000);
			const want = [...KINDS.map((k) => feet(points.filter((/** @type {any} */ f) => k.includes(f.properties.source)))), feet(calls)];
			const rows = await countHere(o, async (f) => files[f]);
			assert.deepEqual(rows.map((r) => [r.n, r.closest?.ft]), want.map((w) => [w.length, w.length ? Math.min(...w) : undefined]), `${slug} ${o.lon} ${o.lat}`);
		}
	}
});
