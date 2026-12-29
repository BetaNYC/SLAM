// The district map's cards: from a dot to its card, into a link, and back to the same card.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asPlace, atSpot, asRecord, asSpot, cardLink, cardOf, matesOf } from '../src/lib/cards.js';
import { CALLS, RECORDS, unpack } from '../src/lib/dotFile.js';
import { buildHash, parseHash } from '../src/lib/mapState.js';
import { load } from './helpers/siteFiles.js';

const never = () => false;
const records = [...unpack(await load('bk-cd9/dots.json'), RECORDS), ...unpack(await load('bk-cd9/past.json'), RECORDS)];
const places = (await load('data/bk-cd9/schools-worship.geojson')).features;
const calls = unpack(await load('bk-cd9/c311.json'), CALLS);
/** Out to a link and back. @param {import('../src/lib/cards.js').Sel} sel */
const round = (sel) => cardOf(parseHash(buildHash({ view: null, ...cardLink(sel, records, places, never) })), records, places, calls);

test('every record and place in a district comes back from its own link, even where several share a spot', () => {
	let shared = 0;
	for (const f of records) {
		const back = round(asRecord(f));
		assert.equal(back?.props, f.properties, f.properties.rid);
		shared += Number(atSpot(records, f.geometry.coordinates).length > 1);
	}
	for (const f of places) assert.equal(round(asPlace(f))?.props, f.properties);
	assert.ok(shared > 0, 'some do share a spot');
});

test('a 311 spot and a searched address come back too', () => {
	const at = calls[7].geometry.coordinates;
	assert.deepEqual(round(asSpot(calls, at)), asSpot(calls, at));
	assert.deepEqual(round({ kind: 'address', at: [-73.95037, 40.66021], props: { label: '1 Test St', m: 29 } }), { kind: 'address', aid: undefined, props: { label: '1 Test St', m: 29 }, at: [-73.95037, 40.66021] });
});

test('a link with only an address opens its card where its first record is, or with no place', () => {
	const r = records.find((f) => f.properties.aid);
	assert.deepEqual(cardOf(parseHash(`sel=${r.properties.aid}`), records, places, calls), { kind: 'address', aid: r.properties.aid, at: r.geometry.coordinates });
	assert.deepEqual(cardOf(parseHash('sel=nothing'), records, places, calls), { kind: 'address', aid: 'nothing', at: undefined });
	assert.equal(cardOf(parseHash('on=c311'), records, places, calls), null);
});

test('near someone, the link says the address but never the place (#156)', () => {
	const r = records.find((f) => f.properties.aid);
	assert.deepEqual(cardLink(asRecord(r), records, places, () => true), { sel: r.properties.aid, pick: null, q: null, m: null });
	assert.deepEqual(cardLink({ kind: 'address', at: [-73.95, 40.66], props: { label: 'my home', m: 3 } }, records, places, () => true), { sel: null, pick: null, q: null, m: null });
	assert.equal(cardLink({ kind: 'address', aid: r.properties.aid, at: [-73.95, 40.66], props: { label: 'my home', m: 3 } }, records, places, () => true).sel, null, 'not the page of a neighbor');
	assert.deepEqual(cardLink({ kind: 'area', props: { slug: 'qn-cd1' } }, records, places, never).pick, null);
	assert.deepEqual(cardLink(null, records, places, never), { sel: null, pick: null, q: null, m: null });
});

test('under an open dot: the others at its spot that are on, and not the ones its address card lists', () => {
	const f = (/** @type {string} */ aid, source = 'liquor_active') => ({ geometry: { type: 'Point', coordinates: [-73.95, 40.66] }, properties: { source, aid } });
	const list = [f('1'), f('1'), f('2'), f('', 'dining_out'), f('3', 'liquor_inactive')];
	const on = { liquor_active: true, dining_out: true, school: true };
	const school = { geometry: { type: 'Point', coordinates: [-73.95, 40.66] }, properties: { k: 'school' } };
	assert.deepEqual(matesOf(asRecord(list[0]), on, list, [school]).map((s) => s.props), [list[2].properties, list[3].properties, school.properties]);
	assert.deepEqual(matesOf({ kind: 'address', aid: '1', at: [-73.95, 40.66] }, on, list, [school]), []);
	assert.deepEqual(matesOf(null, on, list, [school]), []);
});
