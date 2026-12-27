// The front page's map of the whole city (#152): what it can shade by, the shades, the neighborhood
// names, and the search over district names. Plain functions and data, tested in tests/cityMap.test.js.

/** What the map shades by and the table's columns. `cuts`: where each darker shade starts.
 * @type {{key: string, title: string, short: string, words: string, cuts: number[], n: (c: any) => number}[]} */
export const MEASURES = [
	{ key: 'pending', title: 'Pending liquor applications', short: 'Pending liquor', words: 'pending liquor applications', cuts: [10, 20, 40, 80], n: (c) => c.liquor_pending },
	{ key: 'active', title: 'Active liquor licenses', short: 'Active liquor', words: 'active liquor licenses', cuts: [200, 400, 800, 1200], n: (c) => c.liquor_active },
	{ key: 'cannabis', title: 'Cannabis shops and licenses', short: 'Cannabis', words: 'cannabis shops and licenses', cuts: [5, 10, 15, 20], n: (c) => c.cannabis_retail + c.cannabis_license },
	{ key: 'dining', title: 'Outdoor dining permits', short: 'Outdoor dining', words: 'outdoor dining permits', cuts: [10, 50, 100, 200], n: (c) => c.dining_out },
	{ key: 'events', title: 'Street event listings', short: 'Street events', words: 'street event listings', cuts: [25, 75, 150, 250], n: (c) => c.street_events }
];
/** Light to dark blue: darker means more. */
export const RAMP = ['#e9f1fd', '#b8d6ff', '#7eace6', '#4379c4', '#1c4685'];
/** The pin on a found address, and the line around a picked district. */
export const PIN = '#c2410c';
/** Parks and airports (Joint Interest Areas). */
export const PARK = '#d5d9de';

/** @param {number} n @param {number[]} cuts */
export const shade = (n, cuts) => RAMP[cuts.filter((c) => n >= c).length];

/** The key's words, one per shade: "under 10", "10 to 19", ..., "80 or more". @param {number[]} cuts */
export const keyWords = (cuts) =>
	RAMP.map((_, i) => (i === 0 ? `under ${cuts[0].toLocaleString('en-US')}` : i === cuts.length ? `${cuts[i - 1].toLocaleString('en-US')} or more` : `${cuts[i - 1].toLocaleString('en-US')} to ${(cuts[i] - 1).toLocaleString('en-US')}`));

/**
 * Neighborhood names: the Department of City Planning's 2020 Community District Tabulation Areas
 * (NYC Open Data xn3r-zk6y, read 2026-12-24), without the code in front and "(CD 1 Equivalent)" or
 * "(CD 2 Approximation)" behind. The areas are drawn from census tracts, so they are close to, but
 * not always the same as, the districts. They change with the census, so they are kept here.
 * @type {Record<string, string>}
 */
export const HOODS = {
	'mn-cd1': 'Financial District-Tribeca',
	'mn-cd2': 'Greenwich Village-SoHo',
	'mn-cd3': 'Lower East Side-Chinatown',
	'mn-cd4': "Chelsea-Hell's Kitchen",
	'mn-cd5': 'Midtown-Flatiron-Union Square',
	'mn-cd6': 'East Midtown-Murray Hill',
	'mn-cd7': 'Upper West Side',
	'mn-cd8': 'Upper East Side-Roosevelt Island',
	'mn-cd9': 'Morningside Heights-Hamilton Heights',
	'mn-cd10': 'Harlem',
	'mn-cd11': 'East Harlem',
	'mn-cd12': 'Washington Heights-Inwood',
	'bx-cd1': 'Melrose-Mott Haven-Port Morris',
	'bx-cd2': 'Longwood-Hunts Point',
	'bx-cd3': 'Morrisania-Crotona Park East',
	'bx-cd4': 'Highbridge-Concourse',
	'bx-cd5': 'Morris Heights-Mount Hope',
	'bx-cd6': 'Tremont-Belmont-West Farms',
	'bx-cd7': 'Fordham-Bedford Park-Norwood',
	'bx-cd8': 'Riverdale-Kingsbridge-Marble Hill',
	'bx-cd9': 'Soundview-Parkchester',
	'bx-cd10': 'Co-op City-Throgs Neck',
	'bx-cd11': 'Pelham Parkway-Morris Park',
	'bx-cd12': 'Wakefield-Williamsbridge-Eastchester',
	'bk-cd1': 'Williamsburg-Greenpoint',
	'bk-cd2': 'Downtown Brooklyn-Fort Greene',
	'bk-cd3': 'Bedford-Stuyvesant',
	'bk-cd4': 'Bushwick',
	'bk-cd5': 'East New York-Cypress Hills',
	'bk-cd6': 'Park Slope-Carroll Gardens',
	'bk-cd7': 'Sunset Park-Windsor Terrace',
	'bk-cd8': 'Crown Heights (North)',
	'bk-cd9': 'Crown Heights (South)',
	'bk-cd10': 'Bay Ridge-Dyker Heights',
	'bk-cd11': 'Bensonhurst-Bath Beach',
	'bk-cd12': 'Borough Park-Kensington',
	'bk-cd13': 'Coney Island-Brighton Beach',
	'bk-cd14': 'Flatbush-Midwood',
	'bk-cd15': 'Sheepshead Bay-Gravesend (East)',
	'bk-cd16': 'Ocean Hill-Brownsville',
	'bk-cd17': 'East Flatbush',
	'bk-cd18': 'Canarsie-Flatlands',
	'qn-cd1': 'Astoria-Queensbridge',
	'qn-cd2': 'Long Island City-Sunnyside-Woodside',
	'qn-cd3': 'Jackson Heights-East Elmhurst',
	'qn-cd4': 'Elmhurst-Corona',
	'qn-cd5': 'Ridgewood-Maspeth-Middle Village',
	'qn-cd6': 'Forest Hills-Rego Park',
	'qn-cd7': 'Flushing-Murray Hill-Whitestone',
	'qn-cd8': 'Fresh Meadows-Hillcrest-Briarwood',
	'qn-cd9': 'Kew Gardens-Richmond Hill-Woodhaven',
	'qn-cd10': 'South Ozone Park-Howard Beach',
	'qn-cd11': 'Auburndale-Bayside-Douglaston',
	'qn-cd12': 'Jamaica-St. Albans-Hollis',
	'qn-cd13': 'Queens Village-Bellerose-Rosedale',
	'qn-cd14': 'The Rockaways',
	'si-cd1': 'North Shore',
	'si-cd2': 'Mid-Island',
	'si-cd3': 'South Shore'
};

/** @typedef {{slug: string, borough: string, cb: number | null, name: string, hood: string, n: number[]}} Area */

/**
 * One row per area, in the manifest's order, each with its own counts. Never added together: an
 * address near a line is in both districts.
 * @param {Record<string, any>} districts the manifest's `districts` @returns {Area[]}
 */
export const areas = (districts) =>
	Object.entries(districts).map(([slug, d]) => ({
		slug,
		borough: d.borough,
		cb: d.jia ? null : d.cb,
		name: d.jia ? d.name : `${d.borough} CD ${d.cb}`,
		hood: d.jia ? d.borough : (HOODS[slug] ?? ''),
		n: MEASURES.map((m) => m.n(d.counts))
	}));

/** @param {string} s */
const words = (s) =>
	s.toLowerCase().replace(/community (board|district)|\bcb\b|\bboard\b/g, 'cd').replace(/[’']/g, '').split(/[^a-z0-9]+/).filter(Boolean);

/**
 * Areas whose name or neighborhood has every word typed, whole words first: "soho", "brooklyn 9",
 * "Community Board 9, Brooklyn".
 * @param {string} text @param {Area[]} all @param {number} [max] @returns {Area[]}
 */
export function findAreas(text, all, max = 3) {
	const w = words(text);
	if (w.join('').length < 2) return [];
	return all
		.map((a) => {
			const h = words(`${a.name} ${a.hood}`);
			return { a, rank: w.every((x) => h.includes(x)) ? 0 : w.every((x) => h.some((y) => y.startsWith(x))) ? 1 : 2 };
		})
		.filter((x) => x.rank < 2)
		.sort((x, y) => x.rank - y.rank)
		.slice(0, max)
		.map((x) => x.a);
}

/** About 10 meters: under a pixel at the closest this page zooms to by itself (13). */
const STEP = 0.0001;

/** @param {number[][]} ring one closed ring, as drawn on the city map */
function thinRing(ring) {
	/** @type {number[][]} */
	const o = [];
	for (const [x, y] of ring.slice(0, -1)) {
		const p = [Math.round(x / STEP), Math.round(y / STEP)];
		const q = o[o.length - 1];
		if (!q || q[0] !== p[0] || q[1] !== p[1]) o.push(p);
	}
	while (o.length > 1 && o[0][0] === o[o.length - 1][0] && o[0][1] === o[o.length - 1][1]) o.pop();
	// Drop points on a straight line between their neighbors.
	const k = o.filter(([x, y], i) => {
		const [a, b] = o[(i || o.length) - 1];
		const [c, d] = o[(i + 1) % o.length];
		return (x - a) * (d - y) !== (y - b) * (c - x);
	});
	return k.length < 3 ? null : [...k, k[0]].map(([x, y]) => [+(x * STEP).toFixed(4), +(y * STEP).toFixed(4)]);
}

/**
 * The district shapes, thinned from 3.8 MB to about 0.8 MB (130 KB as sent) for the city map. Every corner snaps to
 * the same grid, so two districts that share a line still share it, with no gap between them.
 * For drawing only: which district an address is in comes from the full outlines.
 * @param {{features: any[]}} districts data/districts.geojson
 */
export function thinShapes(districts) {
	return {
		type: 'FeatureCollection',
		features: districts.features.map((f) => {
			const g = f.geometry;
			const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
			const thin = polys
				.map((/** @type {number[][][]} */ [outer, ...holes]) => [thinRing(outer), ...holes.map(thinRing).filter(Boolean)])
				.filter((/** @type {any[]} */ p) => p[0]);
			return { type: 'Feature', properties: { slug: f.properties.slug }, geometry: { type: 'MultiPolygon', coordinates: thin } };
		})
	};
}

/**
 * The thinned shapes as a small file (#170): each corner is how many STEPs it is from the one before, and a ring's
 * last corner, the same as its first, is left out. 130 KB as sent becomes 49 KB.
 * @param {{features: any[]}} thin from thinShapes @returns {[string, number[][][]][]}
 */
export const packShapes = (thin) =>
	thin.features.map((f) => [
		f.properties.slug,
		f.geometry.coordinates.map((/** @type {number[][][]} */ poly) =>
			poly.map((ring) => {
				let x = 0, y = 0;
				return ring.slice(0, -1).flatMap(([lon, lat]) => {
					const [px, py] = [x, y];
					[x, y] = [Math.round(lon / STEP), Math.round(lat / STEP)];
					return [x - px, y - py];
				});
			})
		)
	]);

/** The shapes again, exactly. @param {[string, number[][][]][]} packed */
export const unpackShapes = (packed) => ({
	type: 'FeatureCollection',
	features: packed.map(([slug, polys]) => ({
		type: 'Feature',
		properties: { slug },
		geometry: {
			type: 'MultiPolygon',
			coordinates: polys.map((poly) =>
				poly.map((steps) => {
					let x = 0, y = 0;
					const ring = [];
					for (let i = 0; i < steps.length; i += 2) ring.push([+((x += steps[i]) * STEP).toFixed(4), +((y += steps[i + 1]) * STEP).toFixed(4)]);
					return [...ring, ring[0]];
				})
			)
		}
	}))
});

/** A borough's community districts by number, then its parks and airports. @param {Area[]} all @param {string} b */
export const inBorough = (all, b) => [...all.filter((a) => a.borough === b && a.cb), ...all.filter((a) => a.borough === b && !a.cb)];

/** Every borough with its areas, in order. @param {Area[]} all @returns {[string, Area[]][]} */
export const byBorough = (all) => [...new Set(all.map((a) => a.borough))].map((b) => [b, inBorough(all, b)]);

/** The middle of a shape's biggest part, for its number. @param {{coordinates: number[][][][]}} g @returns {[number, number]} */
export function middle(g) {
	let best = 0;
	/** @type {[number, number]} */
	let at = [0, 0];
	for (const [r] of g.coordinates) {
		const [x0, y0] = r[0]; // measured from a corner, so the sums stay exact
		let a = 0, x = 0, y = 0;
		for (let i = 1; i < r.length; i++) {
			const [px, py, qx, qy] = [r[i - 1][0] - x0, r[i - 1][1] - y0, r[i][0] - x0, r[i][1] - y0];
			const w = px * qy - qx * py;
			a += w;
			x += (px + qx) * w;
			y += (py + qy) * w;
		}
		if (Math.abs(a) > best) [best, at] = [Math.abs(a), [x0 + x / (3 * a), y0 + y / (3 * a)]];
	}
	return at;
}

/** West, south, east, north. @param {{coordinates: number[][][][]}[]} shapes @returns {[number, number, number, number]} */
export function bounds(shapes) {
	const c = shapes.flatMap((g) => g.coordinates.flatMap((p) => p[0]));
	const xs = c.map((p) => p[0]), ys = c.map((p) => p[1]);
	/** @param {number[]} v @param {(a: number, b: number) => number} f */
	const all = (v, f) => v.reduce((a, b) => f(a, b));
	return [all(xs, Math.min), all(ys, Math.min), all(xs, Math.max), all(ys, Math.max)];
}
