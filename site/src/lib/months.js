// Months for the district map's 311 dates (#142): the menus, the bars, and the words.
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const NAMES = MONTHS.map((m) => m.slice(0, 3));

/** Every month from the first day SLAM reads to the last, "2022-01" on. @param {string} start @param {string} through YYYY-MM-DD each */
export function monthsBetween(start, through) {
	const out = [];
	for (let [y, m] = start.split('-').map(Number); ; m === 12 ? (y++, (m = 1)) : m++) {
		const k = `${y}-${String(m).padStart(2, '0')}`;
		if (k > through.slice(0, 7)) return out;
		out.push(k);
	}
}
/** "2022-01" as "Jan 2022". @param {string} k */
export const monthName = (k) => `${NAMES[+k.slice(5, 7) - 1]} ${k.slice(0, 4)}`;
/** "2026-12-23" as "Dec 23, 2026". @param {string} d */
export const dayName = (d) => (/^\d{4}-\d\d-\d\d$/.test(d ?? '') ? `${NAMES[+d.slice(5, 7) - 1]} ${+d.slice(8)}, ${d.slice(0, 4)}` : (d ?? ''));
/**
 * A year or a month was picked in the menus: the new start and end, and what to say if something else had to move.
 * The same rules and words as BoardStat's menus (js2/ui/shell.js), so the maps work alike (#180).
 * @param {string[]} months @param {[number, number]} ends places in `months` @param {0 | 1} e the start or the end @param {string} want YYYY-MM
 * @returns {{ends: [number, number], say: string}}
 */
export function pickEnd(months, ends, e, want) {
	const END = ['Start', 'End'];
	let i = months.indexOf(want), say = '';
	if (i < 0) {
		i = want < months[0] ? 0 : months.length - 1;
		say = `There is no data for ${monthName(want)}, so ${END[e]} is now ${monthName(months[i])}. `;
	}
	/** @type {[number, number]} */
	const out = [...ends];
	out[e] = i;
	if (out[0] > out[1]) {
		out[1 - e] = i;
		say += `${END[1 - e]} moved to ${monthName(months[i])} too, because Start cannot be after End.`;
	}
	return { ends: out, say: say.trim() };
}
/** Is the last month still going? @param {string} through YYYY-MM-DD */
export function unfinished(through) {
	const [y, m, d] = through.split('-').map(Number);
	return d < new Date(Date.UTC(y, m, 0)).getUTCDate();
}
/** How many complaints in each month. @param {string[]} months @param {any[]} features points-311.geojson's features */
export function perMonth(months, features) {
	const n = Object.fromEntries(months.map((k) => [k, 0]));
	for (const f of features) n[String(f.properties.d).slice(0, 7)]++;
	return months.map((k) => n[k]);
}
