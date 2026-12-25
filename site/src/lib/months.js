// Months for the district map's 311 dates (#142): the menus, the bars, and the words.
const NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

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
