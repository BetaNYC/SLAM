// Small files for the map's dots (#170). A GeoJSON file repeats every word of every record. A packed file
// says each spot, day and word once, and each record is a few numbers that point at them: about a third of the
// size to send. unpack() gives back exactly the features that went in, in the same order, so everything
// that counts or draws them works as it did. Tested on every district in tests/dotFile.test.js.

/** @typedef {{spot: string[], word: string[]}} Shape `spot`: properties that go with a place, like its street.
 * `word`: properties with few different values. Any other property is kept as it is. */
/** @type {Shape} */
export const CALLS = { spot: ['s', 'aid'], word: ['d', 't'] };
/** @type {Shape} */
export const RECORDS = { spot: ['aid', 'street'], word: ['source', 'status', 'type', 'date', 'date_label'] };

/** Each different row once, and for every record how far its row is from the last record's. @param {any[][]} rows */
function once(rows) {
	const seen = new Map();
	const at = rows.map((r) => {
		const k = JSON.stringify(r);
		if (!seen.has(k)) seen.set(k, seen.size);
		return seen.get(k);
	});
	const list = [...seen.keys()].map((k) => JSON.parse(k));
	return { w: rows.length ? rows[0].map((_, c) => list.map((r) => r[c])) : [], i: at.map((x, n) => (n ? x - at[n - 1] : x)) };
}
/** @param {{w: any[][], i: number[]}} o @param {(row: number, n: number) => void} each */
function every({ i }, each) {
	let at = 0;
	for (let n = 0; n < i.length; n++) each((at += i[n]), n);
}

/** @param {any[]} features GeoJSON points @param {Shape} shape */
export function pack(features, { spot, word }) {
	const p = features.map((f) => f.properties);
	const plain = Object.keys(p[0] ?? {}).filter((k) => !spot.includes(k) && !word.includes(k));
	return {
		n: features.length,
		spot: once(features.map((f) => [...f.geometry.coordinates, ...spot.map((k) => f.properties[k])])),
		word: Object.fromEntries(word.map((k) => [k, once(p.map((x) => [x[k]]))])),
		plain: Object.fromEntries(plain.map((k) => [k, p.map((x) => x[k])]))
	};
}

/** @param {ReturnType<typeof pack>} packed @param {Shape} shape @returns {any[]} */
export function unpack({ n, spot, word, plain }, shape) {
	/** @type {any[]} */
	const out = new Array(n);
	const [lon, lat, ...rest] = spot.w;
	every(spot, (at, i) => {
		/** @type {Record<string, any>} */
		const properties = {};
		shape.spot.forEach((k, c) => (properties[k] = rest[c][at]));
		out[i] = { type: 'Feature', geometry: { type: 'Point', coordinates: [lon[at], lat[at]] }, properties };
	});
	for (const [k, col] of Object.entries(word)) every(col, (at, i) => (out[i].properties[k] = col.w[0][at]));
	for (const [k, col] of Object.entries(plain)) col.forEach((v, i) => (out[i].properties[k] = v));
	return out;
}
