// The front page's city map (#152): its counts, shades, names, search and thinned shapes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MEASURES, RAMP, HOODS, areas, shade, keyWords, findAreas, thinShapes, middle, bounds } from '../src/lib/cityMap.js';
import { districtAt } from '../src/lib/addressSearch.js';
import { grayCityStyle } from '../src/lib/basemap.js';

const read = (/** @type {string} */ f) => JSON.parse(readFileSync(f, 'utf8'));
const { districts } = read('static/data/manifest.json');
const all = areas(districts);

test("every count on the front page is the length of the lists on that district's own page", () => {
	for (const a of all) {
		const l = read(`static/data/${a.slug}/list.json`);
		assert.deepEqual(a.n, [l.liquor_pending.length, l.liquor_active.length, l.cannabis_retail.length + l.cannabis_license.length, l.dining_out.length, l.street_events.length], a.slug);
	}
});

test('all 59 community districts have a neighborhood name, and parks and airports are not numbered', () => {
	assert.equal(Object.keys(HOODS).length, 59);
	for (const a of all) assert.ok(a.hood, a.slug);
	for (const a of all) assert.equal(a.cb === null, districts[a.slug].jia, a.slug);
});

test('a shade starts at its cut, and the key says so', () => {
	const { cuts } = MEASURES[0];
	assert.deepEqual([0, 9, 10, 79, 80, 999].map((n) => shade(n, cuts)), [RAMP[0], RAMP[0], RAMP[1], RAMP[3], RAMP[4], RAMP[4]]);
	assert.deepEqual(keyWords(cuts), ['under 10', '10 to 19', '20 to 39', '40 to 79', '80 or more']);
	for (const m of MEASURES) assert.equal(m.cuts.length, RAMP.length - 1);
});

test('districts are found by neighborhood, by number, and by the ways people write a board', () => {
	const city = areas(Object.fromEntries(Object.keys(HOODS).map((slug) => {
		const [b, cb] = slug.split('-cd');
		return [slug, { jia: false, cb: +cb, borough: { mn: 'Manhattan', bx: 'Bronx', bk: 'Brooklyn', qn: 'Queens', si: 'Staten Island' }[b], counts: {} }];
	})));
	const top = (/** @type {string} */ q) => findAreas(q, city)[0]?.slug;
	assert.equal(top('soho'), 'mn-cd2');
	assert.equal(top('Brooklyn 9'), 'bk-cd9');
	assert.equal(top('Community Board 1, Queens'), 'qn-cd1');
	assert.equal(top('hells kitchen'), 'mn-cd4');
	assert.equal(top('harlem'), 'mn-cd10');
	assert.deepEqual(findAreas('1650 Bedford Ave', city), []);
	assert.deepEqual(findAreas('b', city), []);
});

test('thinned shapes: every area is there, neighbors still share their line, and the middle is right', () => {
	const full = read('static/data/districts.geojson');
	const thin = thinShapes(full);
	assert.deepEqual(thin.features.map((f) => f.properties.slug), full.features.map((/** @type {any} */ f) => f.properties.slug));
	for (const f of thin.features) assert.ok(f.geometry.coordinates.length, f.properties.slug);
	// a square with a hole, beside another square; the second's extra point on the shared line goes
	const sq = (/** @type {number} */ x) => [[x, 0], [x + 1, 0], [x + 1, 1], [x, 1], [x, 0]];
	const two = thinShapes({ features: [{ properties: { slug: 'a' }, geometry: { type: 'Polygon', coordinates: [sq(0)] } }, { properties: { slug: 'b' }, geometry: { type: 'MultiPolygon', coordinates: [[[...sq(1).slice(0, 4), [1.00001, 0.5], [1, 0]]]] } }] });
	assert.deepEqual(two.features.map((f) => f.geometry.coordinates[0][0]), [sq(0), sq(1)]);
	assert.deepEqual(middle(two.features[1].geometry), [1.5, 0.5]);
	assert.deepEqual(bounds(two.features.map((f) => f.geometry)), [0, 0, 2, 1]);
	// spots inside a district stay inside it
	assert.equal(districtAt(-74.0114, 40.7115, thin), 'mn-cd1');
});

test('the gray street map has only grays, and does not change the style it is given', () => {
	const style = read('tests/fixtures/city_basemap_root.json');
	const before = JSON.stringify(style);
	const gray = grayCityStyle(style);
	assert.equal(JSON.stringify(style), before);
	const colors = JSON.stringify(gray.layers).match(/#[0-9a-f]{6}\b|rgba?\([^)]*\)/gi) ?? [];
	assert.ok(colors.length > 50);
	for (const c of colors) {
		const [r, g, b] = c[0] === '#' ? [c.slice(1, 3), c.slice(3, 5), c.slice(5, 7)] : c.replace(/rgba?\(/, '').split(',');
		assert.ok(r.trim() === g.trim() && g.trim() === b.trim(), c);
	}
});
