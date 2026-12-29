// 311 columns, months and bars on the district map (#142).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { columnsFrom, placeTags } from '../src/lib/columns.js';
import { WHOLE, diskPx, tooTall } from '../src/lib/core/columns.js';
import { dayName, monthName, monthsBetween, perMonth, pickEnd, unfinished } from '../src/lib/months.js';

const pt = (/** @type {number} */ x, /** @type {string} */ t, d = '2024-01-05', s = '') => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [x, 40.7] }, properties: { t, d, s } });

test('columns: one per spot, one disk per complaint, sorted by kind, no limit', () => {
	const many = Array.from({ length: 3437 }, () => pt(-73.9, 'Noise - Commercial'));
	const [a, b] = columnsFrom({ features: [...many, pt(-73.9, 'Smoking', '2024-01-05', '1 MAIN STREET'), pt(-73.8, 'Drinking')] });
	assert.deepEqual([a.n, a.runs, a.s], [3438, [[0, 3437], [3, 1]], '1 MAIN STREET']);
	assert.deepEqual([b.n, b.runs], [1, [[1, 1]]]);
});

test('built data: in every district the disks add up to the complaints', { skip: !existsSync('static/data/manifest.json') }, () => {
	const { districts } = JSON.parse(readFileSync('static/data/manifest.json', 'utf8'));
	for (const [slug, d] of Object.entries(districts)) {
		const cols = columnsFrom(JSON.parse(readFileSync(`static/data/${slug}/points-311.geojson`, 'utf8')));
		assert.equal(cols.reduce((n, c) => n + c.n, 0), d.counts.complaints_311, slug);
		assert.equal(cols.reduce((n, c) => n + c.runs.reduce((x, [, many]) => x + many, 0), 0), d.counts.complaints_311, slug);
	}
});

test('"See big disks" and "See whole towers" are offered only when the tallest column does not fit', () => {
	const h = 800;
	assert.equal(tooTall(Math.floor((WHOLE * h) / diskPx(h)), h), false);
	assert.equal(tooTall(3437, h), true);
	assert.ok(diskPx(200) >= 2.5 && diskPx(4000) <= 5);
});

test('number tags: at the top, or at the edge with an arrow, never under a button or on each other', () => {
	const col = (/** @type {number} */ n) => ({ lon: 0, lat: 0, n, runs: [[0, n]], s: '' });
	const [a, b, c, d] = [col(90), col(80), col(70), col(60)];
	const where = new Map([[a, { foot: [200, 500], top: [200, 300] }], [b, { foot: [210, 500], top: [210, 305] }], [c, { foot: [400, 500], top: [400, -900] }], [d, { foot: [30, 500], top: [30, 120] }]]);
	const tags = placeTags([a, b, c, d], (x) => where.get(x) ?? null, { w: 600, h: 600 }, [{ left: 0, top: 90, right: 50, bottom: 140 }]);
	assert.deepEqual(tags.map((t) => [t.c.n, Math.round(t.y), t.past]), [[90, 288, false], [70, 22, true]]);
});

test('months: picking a year or month moves only what has to, and says so, as on BoardStat (#180)', () => {
	const m = monthsBetween('2022-01-01', '2027-01-04'); // 60 months, and the first days of 2027
	const at = (/** @type {string} */ k) => m.indexOf(k);
	assert.deepEqual(pickEnd(m, [0, 60], 0, '2023-01'), { ends: [12, 60], say: '' });
	assert.deepEqual(pickEnd(m, [12, 23], 0, '2025-01'), { ends: [36, 36], say: 'End moved to Jan 2025 too, because Start cannot be after End.' });
	assert.deepEqual(pickEnd(m, [12, 23], 1, '2022-06'), { ends: [5, 5], say: 'Start moved to Jun 2022 too, because Start cannot be after End.' });
	assert.deepEqual(pickEnd(m, [0, at('2026-12')], 1, '2027-12'), { ends: [0, 60], say: 'There is no data for Dec 2027, so End is now Jan 2027.' });
	assert.equal(at('2027-02'), -1);
	assert.equal(monthsBetween('2022-01-01', '2026-12-31').at(-1), '2026-12'); // January, before the City posts any of it
});

test('months: from the first day to the last, with names, and whether the last is over', () => {
	const m = monthsBetween('2022-11-01', '2023-02-14');
	assert.deepEqual(m, ['2022-11', '2022-12', '2023-01', '2023-02']);
	assert.equal(monthName(m[0]), 'Nov 2022');
	assert.equal(dayName('2026-12-23'), 'Dec 23, 2026');
	assert.equal(dayName(''), '');
	assert.equal(unfinished('2023-02-14'), true);
	assert.equal(unfinished('2023-02-28'), false);
	assert.deepEqual(perMonth(m, [pt(0, 'x', '2022-12-31'), pt(0, 'x', '2023-01-01'), pt(0, 'x', '2023-01-31')]), [0, 1, 2, 0]);
});
