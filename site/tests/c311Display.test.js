// Stacked chips vs sized circles vs dots for 311 complaints (#29 and the v1 "stacked chips").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { groupByPoint, pointSummaries } from '../src/lib/c311Display.js';
import * as D from '../src/lib/c311Display.js';
import { C311_GROUPS } from '../src/lib/format.js';

const pt = (x, y, props) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [x, y] }, properties: props });
const FC = {
	type: 'FeatureCollection',
	features: [
		pt(-73.9, 40.7, { d: '2025-03-01', t: 'Noise - Commercial', s: '1 MAIN ST', aid: 'a1' }),
		pt(-73.9, 40.7, { d: '2024-01-05', t: 'Drinking', s: '1 MAIN ST', aid: 'a1' }),
		pt(-73.9, 40.7, { d: '2025-01-01', t: 'Noise - Commercial', s: '1 MAIN ST', aid: 'a1' }),
		pt(-73.8, 40.6, { d: '2024-06-01', t: 'Outdoor Dining', s: '', aid: '' })
	]
};

test('groupByPoint groups by coordinates and sorts oldest first', () => {
	const g = groupByPoint(FC);
	assert.equal(g.length, 2);
	assert.deepEqual(g[0].items.map((i) => i.d), ['2024-01-05', '2025-01-01', '2025-03-01']);
});

test('pointSummaries counts, picks the most common group, keeps a shared address page', () => {
	const s = pointSummaries(FC).features;
	assert.equal(s[0].properties.n, 3); // biggest first
	assert.equal(s[0].properties.g, 'noise');
	assert.equal(s[0].properties.aid, 'a1');
	assert.equal(s[0].properties.d, '2025-03-01');
	assert.equal(s[0].properties.types, 'Noise - Commercial: 2; Drinking: 1');
	assert.equal(s[1].properties.g, 'dining');
});

test('pointSummaries leaves aid blank when complaints at one point have different pages', () => {
	const fc = { features: [pt(0, 0, { t: 'Drinking', aid: 'a' }), pt(0, 0, { t: 'Drinking', aid: 'b' })] };
	assert.equal(pointSummaries(fc).features[0].properties.aid, '');
});

test('real data: every 311 point summary adds back up to the complaint count', () => {
	for (const slug of ['mn-cd1', 'bk-cd4']) {
		const f = `static/data/${slug}/points-311.geojson`;
		if (!existsSync(f)) continue;
		const fc = JSON.parse(readFileSync(f, 'utf8'));
		const s = pointSummaries(fc).features;
		assert.equal(s.reduce((a, x) => a + x.properties.n, 0), fc.features.length, slug);
	}
});

// ---- 3D chips when the map is tilted (#132, ported from BetaNYC/crash-mapper-nyc#77)

test('tilt: 3D at TILT_ON and above, flat at TILT_OFF and below, no flicker in between', () => {
	assert.equal(D.chipView(0), 'flat');
	assert.equal(D.chipView(D.TILT_ON), '3d');
	assert.equal(D.chipView(60), '3d');
	assert.equal(D.chipView(D.TILT_OFF, '3d'), 'flat');
	const mid = (D.TILT_ON + D.TILT_OFF) / 2;
	assert.equal(D.chipView(mid, '3d'), '3d'); // tilting back down: stays up until TILT_OFF
	assert.equal(D.chipView(mid, 'flat'), 'flat'); // tilting up: stays flat until TILT_ON
	assert.deepEqual([D.TILT_ON, D.TILT_OFF], [10, 5], 'the same lines as Crash Mapper');
});
