// The address page is grouped by place: what is at this address, then what is around it (#148).
// Pure logic, unit-tested in tests/addressGroups.test.js; AddressView.svelte renders it.
import { isCannabisInProcess } from './format.js';
import { liquorKind } from './liquorKind.js';

const FT_PER_M = 3.28084;
/** Meters to whole feet. @param {number} m */
export const toFt = (m) => Math.round(m * FT_PER_M);

/**
 * How far "around this address" reaches, in feet. Data built before #148 has it in meters.
 * @param {{nearby_ft?: number, nearby_m?: number}} manifest
 */
export const nearbyFt = (manifest) => manifest.nearby_ft ?? Math.round(((manifest.nearby_m ?? 0) * FT_PER_M) / 10) * 10;

/** @param {any} r */
const isWaiting = (r) => r.source === 'liquor_pending' || isCannabisInProcess(r);
/** @param {any} r */
const isOver = (r) => r.source === 'liquor_inactive' || /inactive|expired|surrender|revoked|cancel/i.test(r.status ?? '');

/**
 * The records at an address: waiting for a decision, licensed now, licensed before. Every record
 * is in exactly one. A cannabis application that is still In-Process is waiting, not licensed.
 * @param {any[]} records
 * @returns {{waiting: any[], now: any[], before: any[]}}
 */
export function licenseGroups(records) {
	/** @type {{waiting: any[], now: any[], before: any[]}} */
	const g = { waiting: [], now: [], before: [] };
	for (const r of records) g[isWaiting(r) ? 'waiting' : isOver(r) ? 'before' : 'now'].push(r);
	return g;
}

/**
 * What a record is, in the source's word for it, plus what a liquor license there sells when its
 * class says so. "Restaurant" alone does not say whether that is liquor or only wine and beer.
 * @param {any} r a record with `ltype` and `lclass`, or `cls` ("1/0340")
 */
export function whatItIs(r) {
	if (r.source === 'dining_out') return `Outdoor dining, ${(r.type ?? '').toLowerCase()}`;
	if (r.source !== 'liquor_pending' && r.source !== 'liquor_active') return r.type ?? '';
	const [t, c] = r.ltype ? [r.ltype, r.lclass] : (r.cls ?? '').split('/');
	const { what } = liquorKind(t, c);
	return /^(serves|sells)/.test(what) ? `${r.type}, ${what}` : (r.type ?? '');
}

/**
 * The other licenses around an address, one row per name, kind and status at each place, nearest
 * first, split into current (or waiting) and old. `n` counts the records a row stands for.
 * @param {any[]} nearby an address/<id>.json file's `nearby`
 * @returns {{live: any[], old: any[]}}
 */
export function nearbyRows(nearby) {
	/** @type {Map<string, any>} */
	const rows = new Map();
	for (const [i, p] of nearby.entries())
		for (const r of p.records) {
			const what = whatItIs(r);
			const k = [i, r.name, r.source, what, r.status].join('|');
			const e = rows.get(k);
			if (e) e.n++;
			else rows.set(k, { ...r, what, n: 1, id: p.id, street: p.street, ft: p.ft ?? toFt(p.m) });
		}
	const all = [...rows.values()];
	return { live: all.filter((r) => !isOver(r)), old: all.filter(isOver) };
}
