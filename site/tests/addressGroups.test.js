// The address page is grouped by place: at this address, then around it (#148).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { licenseGroups, nearbyFt, nearbyRows, whatItIs } from '../src/lib/addressGroups.js';
import { readAddress, renderAddress } from './helpers/addressView.js';

const manifest = JSON.parse(readFileSync('static/data/manifest.json', 'utf8'));
const ids = readdirSync('static/data/address').filter((f) => f !== 'index.json').map((f) => f.replace(/\.json$/, ''));
/** Visible text of the page. @param {any} a */
const text = async (a) => (await renderAddress(a)).replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');

test('waiting, licensed now, licensed before: every record in exactly one', () => {
	const r = (/** @type {string} */ source, status = '') => ({ source, status });
	const recs = [r('liquor_pending', 'Under Review'), r('liquor_active', 'Active'), r('liquor_inactive', 'Inactive'), r('cannabis_license', 'In-Process'), r('cannabis_license', 'Active'), r('cannabis_license', 'Inactive'), r('cannabis_retail', 'Registered'), r('dining_out', 'Issued'), r('dining_out', 'Expired')];
	const g = licenseGroups(recs);
	assert.deepEqual(g.waiting, [recs[0], recs[3]], 'a cannabis application still In-Process is waiting, not licensed');
	assert.deepEqual(g.now, [recs[1], recs[4], recs[6], recs[7]]);
	assert.deepEqual(g.before, [recs[2], recs[5], recs[8]]);
	for (const id of ids) {
		const { records } = readAddress(id);
		const h = licenseGroups(records);
		assert.equal(h.waiting.length + h.now.length + h.before.length, records.length, id);
	}
});

test('whatItIs: a restaurant says whether it serves liquor or only wine and beer', () => {
	assert.equal(whatItIs({ source: 'liquor_active', type: 'Restaurant', cls: '1/0340' }), 'Restaurant, serves liquor to drink there');
	assert.equal(whatItIs({ source: 'liquor_pending', type: 'Restaurant', ltype: '1', lclass: '240' }), 'Restaurant, serves wine and beer only');
	assert.equal(whatItIs({ source: 'liquor_active', type: 'Liquor Store', cls: '1/0100' }), 'Liquor Store');
	assert.equal(whatItIs({ source: 'liquor_inactive', type: 'Restaurant', cls: '1/340' }), 'Restaurant');
	assert.equal(whatItIs({ source: 'dining_out', type: 'Sidewalk' }), 'Outdoor dining, sidewalk');
});

test('nearbyRows: alike records are one row with a count, old ones apart, and none is dropped', () => {
	const bar = { source: 'liquor_active', name: 'X', type: 'Additional Bar', status: 'Active' };
	const { live, old } = nearbyRows([{ id: '1', ft: 10, street: 'A', records: [bar, { ...bar }, { source: 'liquor_inactive', name: 'X', type: 'Restaurant', status: 'Inactive' }] }, { id: '', ft: 20, street: 'B', records: [bar] }]);
	assert.deepEqual(live.map((r) => [r.street, r.ft, r.n]), [['A', 10, 2], ['B', 20, 1]]);
	assert.deepEqual(old.map((r) => [r.street, r.n]), [['A', 1]]);
	for (const id of ids) {
		const { nearby } = readAddress(id);
		const g = nearbyRows(nearby);
		assert.equal([...g.live, ...g.old].reduce((n, r) => n + r.n, 0), nearby.reduce((/** @type {number} */ n, /** @type {any} */ p) => n + p.records.length, 0), id);
	}
});

test('one distance, in feet, everywhere on the page', async () => {
	assert.equal(nearbyFt({ nearby_ft: 500 }), 500);
	assert.equal(nearbyFt({ nearby_m: 150 }), 490); // data built before #148
	for (const id of ['1002854', '3062836', '1000003']) assert.doesNotMatch(await text(readAddress(id)), /\d ?(m|meters?)\b/, id);
});

test('every fact in the file is on the page: IDs, dates, both LAMP links, distances', async () => {
	for (const id of ['1002854', '3062836', '1001263', '3074784']) {
		const a = readAddress(id);
		const html = await renderAddress(a);
		const t = await text(a);
		for (const r of a.records) {
			for (const k of ['name', 'legal_name', 'street2', 'rid', 'date', 'issued', 'renewed', 'effective', 'legacy_id', 'parent_id', 'aka'])
				if (r[k]) assert.ok(t.includes(String(r[k]).replace(/\s+/g, ' ')), `${id} ${k} ${r[k]}`);
			if (r.source.startsWith('liquor')) assert.ok(html.includes(`,${r.rid}"`) && html.includes('level=18'), `${id} LAMP ${r.rid}`);
		}
		for (const f of [...a.sw.near, ...(a.cannabis_sw ?? []), ...a.sw.liq.rows]) assert.ok(t.includes(`about ${f.ft} ft`), `${id} ${f.name}`);
		for (const c of a.co.records) assert.ok(t.includes(c.number) && t.includes(c.application) && t.includes(c.job), `${id} CO ${c.number}`);
		for (const r of a.restaurants) assert.ok(html.includes(`Search/${r.camis}`), `${id} ABC Eats ${r.camis}`);
		for (const c of a.c311.recent) assert.ok(t.includes(c.date), `${id} 311 ${c.date}`);
	}
});

test('links other pages and shared links use still land somewhere', async () => {
	const html = await renderAddress(readAddress('1001263')); // liquor and cannabis
	for (const id of ['sw', 'sw-cannabis', 'sw-liq', 'sw-kind', 'c311', 'health', 'co', 'rules', 'measure']) assert.equal(html.split(`id="${id}"`).length, 2, id);
	for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(html.includes(`id="${id}"`), `#${id}`);
});

test('an address that is not measured never says "None" about what is around it', async () => {
	const a = structuredClone(readAddress('1002854'));
	Object.assign(a, { nearby: [], c311_near: { n: 0, by_type: [] }, sw: { near: [], liq: { premises: 0, licenses: 0, rows: [] } }, near_unbuilt: [] });
	Object.assign(a.point, { measured: false, outside_districts: true });
	const t = await text(a);
	const around = t.slice(t.indexOf('Around this address'), t.indexOf('How to read this page'));
	assert.doesNotMatch(around, /None/);
	assert.equal(around.split('Not measured for this address').length - 1, 4);
	assert.match(t, /outside every district SLAM covers so far/);
	assert.equal(t.split('ft Not measured').length - 1, 2, 'both distance answers at the top');
});

test('across the line of a district SLAM does not cover, licenses are listed with no link to a page', { skip: !manifest.nearby_ft }, async () => {
	// Any address by such a line, not a fixed one: districts are added borough by borough (#92).
	const a = ids.map(readAddress).find((x) => x.near_unbuilt.length === 1 && x.near_unbuilt[0].all_licenses && x.nearby.some((/** @type {any} */ n) => n.id === ''));
	const p = a.nearby.find((/** @type {any} */ n) => n.id === '');
	assert.ok(p.records.length);
	const html = await renderAddress(a);
	assert.ok(html.includes(p.street) && !html.includes(`>${p.street}</a>`), p.street);
	assert.match(await text(a), /Community District \d+, which SLAM does not cover yet\. Liquor and cannabis licenses there are listed below\. Outdoor dining and 311 complaints there are left out\./);
	// Bushwick next to Queens: SLAM pulls only active liquor licenses there.
	const q = ids.map(readAddress).find((x) => x.near_unbuilt.some((/** @type {any} */ d) => !d.all_licenses));
	assert.match(await text(q), /Queens Community District \d+, which SLAM does not cover yet\. Active liquor licenses there are listed below\. Pending and old/);
});
