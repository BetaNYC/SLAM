// Liquor licenses with no location (#92): listed, never dropped. node --test, on the built data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { renderFile } from './helpers/renderSvelte.js';

const F = 'static/data/no-location.json';
const read = (/** @type {string} */ f) => JSON.parse(readFileSync(f, 'utf8'));

test('built data: every license with no location is listed, counted, and on no district list', { skip: !existsSync(F) }, async () => {
	const rows = read(F).rows;
	const m = read('static/data/manifest.json');
	for (const [k, s] of Object.entries(/** @type {Record<string, any>} */ (m.no_location.stats))) {
		assert.equal(rows.filter((/** @type {any} */ r) => r.source === k).length, s.listed, k);
		assert.equal(s.no_point + s.outside_city, s.placed_by_address_file + (s.in_airport_zip ?? 0) + s.listed, k);
	}
	const ids = new Set(rows.map((/** @type {any} */ r) => r.source + r.rid));
	for (const d of Object.keys(m.districts)) {
		const L = read(`static/data/${d}/list.json`);
		for (const k of Object.keys(m.no_location.stats)) for (const r of L[k]) assert.ok(!ids.has(k + r.rid), `${d} ${r.rid}`);
	}
	const html = await renderFile('src/routes/no-location/+page.svelte', { data: { rows, manifest: m } });
	assert.match(html, /they have no location in SLAM/);
	for (const r of rows.filter((/** @type {any} */ r) => r.source === 'liquor_active')) assert.ok(html.includes(r.rid), r.rid);
});
