// Near me (#156): one reading, the right district, honest words, true counts, and nothing in the link.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { canCount, countHere, nearBox, nearSomeone, roughWords, whereAmI } from '../src/lib/nearMe.js';
import { buildHash, parseHash } from '../src/lib/mapState.js';

const load = async (/** @type {string} */ f) => JSON.parse(readFileSync(`static/${f}`, 'utf8'));
/** @param {number} latitude @param {number} longitude @param {number} [accuracy] */
const at = (latitude, longitude, accuracy = 12) => /** @type {any} */ ({ getCurrentPosition: (/** @type {any} */ ok) => ok({ coords: { latitude, longitude, accuracy } }) });
const no = (/** @type {number} */ code) => /** @type {any} */ ({ getCurrentPosition: (/** @type {any} */ _, /** @type {any} */ fail) => fail({ code }) });
/** Flat-earth feet, a second way to measure. @param {number[]} a @param {number[]} b */
const feet = (a, b) => (Math.hypot((a[0] - b[0]) * Math.cos((a[1] * Math.PI) / 180), a[1] - b[1]) * 111195) / 0.3048;

test('finds the district from the full outlines, parks and airports too', async () => {
	assert.equal((await whereAmI(load, at(40.66021, -73.95037))).slug, 'bk-cd9');
	assert.equal((await whereAmI(load, at(40.76443, -73.92352))).slug, 'qn-cd1');
	const { districts } = await load('data/manifest.json');
	assert.equal(districts[(await whereAmI(load, at(40.782, -73.9655))).slug].name, 'Central Park');
});

test('every way it can fail has its own words, and the search box as the way on', async () => {
	for (const [geo, words] of /** @type {[any, RegExp][]} */ ([
		[no(1), /not shared, and that is fine/],
		[no(2), /could not find its location/],
		[no(3), /took too long/],
		[at(40.71783, -74.04312), /outside New York City/],
		[undefined, /could not find its location/]
	]))
		await assert.rejects(whereAmI(load, geo), (/** @type {Error} */ e) => words.test(e.message) && /search box/.test(e.message));
	await assert.rejects(whereAmI(() => Promise.reject(new Error('HTTP 500')), at(40.66021, -73.95037)), /did not load/);
});

test('a rough reading is called rough, and a very rough one is not counted', async () => {
	assert.equal(roughWords({ m: 12 }), '');
	assert.match(roughWords({ m: 88 }), /within about 300 feet/);
	assert.match(roughWords({ m: 2500 }), /within about 1\.6 miles/);
	assert.equal(canCount({ m: 304 }), true);
	assert.equal(canCount({ m: 306 }), false);
	assert.equal((await whereAmI(load, at(40.66021, -73.95037, 12))).maybe, false);
	assert.equal((await whereAmI(load, at(40.66021, -73.95037, 2500))).maybe, true);
	const [[w, s], [e, n]] = nearBox({ lon: -73.95037, lat: 40.66021, m: 2500, slug: '', maybe: true, edge: true });
	assert.ok(w < -73.979 && e > -73.921 && s < 40.638 && n > 40.682);
});

test("the counts are the district's own files, counted a second way", async () => {
	for (const [lat, lon] of [[40.66021, -73.95037], [40.76443, -73.92352], [40.7265, -73.9815]]) {
		const o = await whereAmI(load, at(lat, lon));
		const rows = await countHere(o, load);
		const p = (await load(`data/${o.slug}/points.geojson`)).features;
		const c = (await load(`data/${o.slug}/points-311.geojson`)).features;
		const near = (/** @type {any[]} */ fs) => fs.map((f) => feet([lon, lat], f.geometry.coordinates)).filter((d) => d <= 1000).sort((a, b) => a - b);
		const want = [['liquor_active'], ['liquor_pending'], ['cannabis_retail', 'cannabis_license'], ['dining_out']].map((k) => near(p.filter((/** @type {any} */ f) => k.includes(f.properties.source)))).concat([near(c)]);
		assert.deepEqual(rows.map((r) => r.n), want.map((w) => w.length), o.slug);
		rows.forEach((r, i) => (r.closest ? assert.ok(Math.abs(r.closest.ft - want[i][0]) < 3) : assert.equal(want[i].length, 0)));
	}
});

test('no link says the map is near anyone found, not even the first of two', async () => {
	assert.equal(nearSomeone(-74.0445, 40.6892), false);
	await whereAmI(load, at(40.6413, -74.0405)).catch(() => {}); // outside every district still counts as found
	await whereAmI(load, at(40.8448, -73.8648));
	assert.equal(nearSomeone(-74.0405, 40.6413), true);
	assert.equal(nearSomeone(-73.8648, 40.8448), true);
	assert.equal(nearSomeone(-73.8648 + 0.011, 40.8448), true); // about 930 meters
	assert.equal(nearSomeone(-73.8648 + 0.013, 40.8448), false); // about 1,090 meters
	const hash = buildHash({ view: null, on: ['c311'], c311: 'dots' });
	assert.equal(hash, 'on=c311&c311=dots');
	assert.equal(parseHash(hash, ['c311']).view, null);
});
