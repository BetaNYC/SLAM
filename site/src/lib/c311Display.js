/**
 * How the district map draws 311 complaints on a flat map: one circle for each spot, its area growing with the
 * number of complaints there, in the color of the most common kind, with the count inside (#29); or, if someone
 * picks it, one small dot per complaint. On a tilted map they stand up in columns (#lib/columns.js).
 *
 * Pure functions on the points-311.geojson FeatureCollection (properties d, t, s, aid).
 */
import { C311_GROUPS, c311Group, c311ColorExpr } from './format.js';

/**
 * How the "dots" mode draws each complaint (#116). Solid, with a thin dark edge like the record
 * dots: at 70% opacity and no edge, noise and other dots came out at 2.3 to 2.5:1 on the City
 * basemap's land, under the 3:1 that WCAG 2.2 SC 1.4.11 asks of graphical objects. The fill
 * carries the contrast on land; the edge carries it on park green and water blue, where no
 * warm 311 color can. The edge stays a full 1 px at every zoom (thinner strokes are
 * anti-aliased toward the basemap and lose the edge on the darker park fields); dense blocks stay
 * readable because the dot itself shrinks when zoomed out, so the dots do not merge into a blob.
 * `radius` is [zoom, px] stops, interpolated linearly and held flat beyond the ends.
 */
export const C311_DOT = {
	edge: '#1f2937',
	edgeWidth: 1,
	opacity: 1,
	radius: /** @type {[number, number][]} */ ([
		[11, 1.75],
		[13, 2.25],
		[16, 3]
	])
};

/** MapLibre paint for the "dots" mode. */
export function c311DotPaint() {
	return {
		'circle-radius': ['interpolate', ['linear'], ['zoom'], ...C311_DOT.radius.flat()],
		'circle-color': c311ColorExpr(),
		'circle-opacity': C311_DOT.opacity,
		'circle-stroke-color': C311_DOT.edge,
		'circle-stroke-width': C311_DOT.edgeWidth
	};
}

/** Same point = same coordinates to 6 decimals (about 10 cm), as written by build.py. */
/** @param {number[]} c */
const pointKey = (c) => `${c[0].toFixed(6)},${c[1].toFixed(6)}`;

/**
 * Group complaints by point. Within a point, oldest first (then by type) so stacks are stable.
 * @param {{features: any[]}} fc
 * @returns {{coords: number[], items: any[]}[]}
 */
export function groupByPoint(fc) {
	/** @type {Map<string, {coords: number[], items: any[]}>} */
	const m = new Map();
	for (const f of fc.features) {
		const c = f.geometry?.coordinates;
		if (!c) continue;
		const k = pointKey(c);
		if (!m.has(k)) m.set(k, { coords: c, items: [] });
		/** @type {any} */ (m.get(k)).items.push(f.properties ?? {});
	}
	for (const g of m.values())
		g.items.sort((a, b) => String(a.d ?? '').localeCompare(String(b.d ?? '')) || String(a.t ?? '').localeCompare(String(b.t ?? '')));
	return [...m.values()];
}

/**
 * One feature per point: count `n`, most common group `g` (ties go to the earlier group in
 * C311_GROUPS), the address page id when every complaint there shares one, the street, the
 * newest date, and a readable breakdown by complaint type.
 * @param {{features: any[]}} fc
 */
export function pointSummaries(fc) {
	const features = groupByPoint(fc).map((p) => {
		/** @type {Record<string, number>} */
		const byGroup = {};
		/** @type {Record<string, number>} */
		const byType = {};
		for (const it of p.items) {
			const g = c311Group(it.t).key;
			byGroup[g] = (byGroup[g] ?? 0) + 1;
			byType[it.t ?? '(no type)'] = (byType[it.t ?? '(no type)'] ?? 0) + 1;
		}
		const g = C311_GROUPS.reduce((best, x) => ((byGroup[x.key] ?? 0) > (byGroup[best.key] ?? 0) ? x : best), C311_GROUPS[0]).key;
		const aids = new Set(p.items.map((it) => it.aid ?? ''));
		const types = Object.entries(byType).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t, n]) => `${t}: ${n}`).join('; ');
		return {
			type: 'Feature',
			geometry: { type: 'Point', coordinates: p.coords },
			properties: {
				n: p.items.length,
				g,
				aid: aids.size === 1 ? [...aids][0] : '',
				s: p.items.find((it) => it.s)?.s ?? '',
				d: p.items[p.items.length - 1].d ?? '',
				types
			}
		};
	});
	// Biggest first, so smaller circles draw on top and stay clickable.
	features.sort((a, b) => b.properties.n - a.properties.n);
	return { type: 'FeatureCollection', features };
}

/** MapLibre expression coloring a summary circle by its group key (property `g`). */
export function groupColorExpr() {
	/** @type {any[]} */
	const e = ['match', ['get', 'g']];
	for (const g of C311_GROUPS.slice(0, -1)) e.push(g.key, g.color);
	e.push(C311_GROUPS[C311_GROUPS.length - 1].color);
	return e;
}

/** Circle radius in pixels: area grows with the count (radius with its square root). */
export function sizedRadiusExpr() {
	return ['interpolate', ['linear'], ['sqrt', ['get', 'n']], 1, 4, 4, 9, 10, 18, 20, 28, 30, 36];
}

/** Tilt (degrees) at or above which complaints stand up in columns, and at or below which they lie flat
 * again. Two numbers, so a map held near the line does not flicker between the two. */
export const TILT_ON = 10;
export const TILT_OFF = 5;

/**
 * '3d' or 'flat' for a pitch, given what is shown now.
 * @param {number} pitch  degrees @param {'3d' | 'flat'} [now]
 * @returns {'3d' | 'flat'}
 */
export function chipView(pitch, now = 'flat') {
	if (pitch >= TILT_ON) return '3d';
	if (pitch <= TILT_OFF) return 'flat';
	return now;
}
