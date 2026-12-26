// 311 complaints on a tilted map (#142): what each column is made of, and where the numbers on the tallest ones go.
// One column for a spot, one disk for a complaint, no limit. The drawing is the shared core's (core/columns.js).
import { C311_GROUPS, c311Group } from './format.js';
import { groupByPoint } from './c311Display.js';

/** @typedef {import('./core/columns.js').Column & {s: string}} Column `s`: the street. */

/** One column per spot. Its disks are sorted by kind, bottom first, so each kind is one run: [its place in
 * C311_GROUPS, how many]. @param {{features: any[]}} fc 311 complaints @returns {Column[]} */
export function columnsFrom(fc) {
	return groupByPoint(fc).map((p) => {
		const n = C311_GROUPS.map(() => 0);
		for (const it of p.items) n[C311_GROUPS.indexOf(c311Group(it.t))]++;
		return { lon: p.coords[0], lat: p.coords[1], n: p.items.length, runs: n.map((many, k) => [k, many]).filter(([, many]) => many), s: p.items.find((it) => it.s)?.s ?? '' };
	});
}

/** @typedef {{c: Column, x: number, y: number, past: boolean}} Tag */

/**
 * Where to write the number of the tallest columns on screen: at a column's top, or at the edge of the map when
 * the column goes on past it. None under `keepOff` boxes (the bar, the buttons), none on top of another.
 * @param {Column[]} tall the columns, tallest first @param {(c: Column) => {foot: number[], top: number[]} | null} ends
 * @param {{w: number, h: number}} size @param {{left: number, top: number, right: number, bottom: number}[]} keepOff
 * @returns {Tag[]}
 */
export function placeTags(tall, ends, { w, h }, keepOff, max = 5) {
	/** @type {Tag[]} */
	const out = [];
	for (const c of tall) {
		if (out.length === max) break;
		const e = ends(c);
		if (!e) continue;
		const [fx, fy] = e.foot, [tx, ty] = e.top;
		if (fy < 0 || fx < -40 || fx > w + 40) continue;
		const xAt = (/** @type {number} */ y) => fx + ((tx - fx) * (fy - y)) / Math.max(1, fy - ty);
		const y = Math.max(22, ty - 12); // a tag is 44px tall
		const x = xAt(y);
		if (y > h - 20 || y > fy || x < 24 || x > w - 24) continue;
		if (keepOff.some((b) => b.left - 40 < x && x < b.right + 40 && b.top - 16 < y && y < b.bottom + 16)) continue;
		if (out.some((o) => Math.abs(o.x - x) < 58 && Math.abs(o.y - y) < 48)) continue;
		out.push({ c, x, y, past: y > ty });
	}
	return out;
}
