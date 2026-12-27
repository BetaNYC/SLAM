/**
 * The district map's record dots (#134, #141). They come from the district's list.json, not points.geojson, so a
 * license's card can show its type and its date (Expires / Received / Expiration date). points.geojson is built
 * from the same rows with the same coordinates (pipeline/build.py: plon/plat when present, else lon/lat; rows
 * without lon are left out), so the dots land in the same places.
 */

export const RECORD_SOURCES = ['liquor_active', 'liquor_pending', 'liquor_inactive', 'cannabis_retail', 'cannabis_license', 'dining_out'];
/** What each tab of a district's List loads when it is opened (#170), by tab: keys of list.json. The first tab's
 * rows are in the page itself. `past` is the switch for past licenses on that first tab. */
export const LIST_PARTS = {
	past: ['liquor_inactive'],
	cannabis: ['cannabis_retail', 'cannabis_license'],
	dining: ['dining_out'],
	events: ['street_events'],
	c311: ['complaints_311'],
	health: ['restaurants'],
	sw: ['schools_worship']
};
/** Bottom to top on the map: outdoor dining over cannabis over liquor. */
export const DRAW = ['liquor_inactive', 'liquor_pending', 'liquor_active', 'cannabis_license', 'cannabis_retail', 'dining_out'];
export const LIVE_RECORD_SOURCES = ['liquor_active', 'liquor_pending', 'cannabis_retail', 'cannabis_license', 'dining_out'];

/**
 * One point per record with coordinates, as points.geojson has, plus the fields a popup shows.
 * @param {Record<string, any[]>} list  the district's list.json
 * @param {readonly string[]} [sources]
 */
export function recordPoints(list, sources = RECORD_SOURCES) {
	const features = [];
	for (const source of sources)
		for (const r of list[source] ?? []) {
			if (r.lon == null) continue;
			features.push({
				type: 'Feature',
				geometry: { type: 'Point', coordinates: [r.plon ?? r.lon, r.plat ?? r.lat] },
				properties: { source, name: r.name ?? '', aid: r.aid ?? '', street: r.street ?? '', status: r.status ?? '', type: r.type ?? '', date: r.date ?? '', date_label: r.date_label ?? '', rid: r.rid ?? '' }
			});
		}
	return { type: 'FeatureCollection', features };
}

/**
 * Slim payload for a district map's initial load: only active/pending/cannabis/dining points
 * (no restaurants, street events, 311 tables, or inactive liquor licenses), plus expiration dates
 * for every active liquor license (including unmapped ones) so expiringSoon stays exact.
 * @param {Record<string, any>} list  the district's list.json
 */
export function liveMapRecords(list) {
	return {
		...recordPoints(list, LIVE_RECORD_SOURCES),
		expiring_dates: (list.liquor_active ?? [])
			.filter((/** @type {any} */ r) => r.date_label === 'Expires' && r.date)
			.map((/** @type {any} */ r) => r.date)
	};
}

/**
 * Count expiration dates (YYYY-MM-DD) from today through six months from today.
 * @param {string[]} dates @param {string} today @param {number} [months]
 */
export function expiringDatesSoon(dates, today, months = 6) {
	const until = addMonths(today, months);
	return dates.filter((d) => d >= today && d <= until).length;
}

/** Today in New York, YYYY-MM-DD. @param {Date} [now] */
export const nycToday = (now = new Date()) => now.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

/** A YYYY-MM-DD date `months` later (the day is kept, or the month's last day). @param {string} ymd @param {number} months */
export function addMonths(ymd, months) {
	const [y, m, d] = ymd.split('-').map(Number);
	const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
	return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))).toISOString().slice(0, 10);
}

/**
 * Active liquor licenses whose expiration date is from today through six months from today.
 * @param {any[]} active  list.json liquor_active rows @param {string} today  YYYY-MM-DD
 */
export function expiringSoon(active, today, months = 6) {
	const until = addMonths(today, months);
	return active.filter((r) => r.date_label === 'Expires' && r.date >= today && r.date <= until).length;
}
