// Which kinds of liquor license the 200-foot school and worship rule is about (#92). Decided from
// SLA's type and class codes, never from a name. It says what the rule is about, not whether it
// applies to a place: SLAM never decides that.
//
// Sources, read 2026-12-23:
// - ABC Law §64(7)(a) (and the same words in §§64-a to 64-d): "retail license for on-premises
//   consumption" of liquor. ABC Law §105(3)(a): "retail license to sell liquor and/or wine for
//   off-premises consumption".
// - SLA, "Measuring the Distance" (https://sla.ny.gov/200-and-500-foot-laws): the rule applies to
//   "any retail establishment where liquor will be sold for on premises consumption and any retail
//   establishment where liquor or wine will be sold for consumption off the premises".
// - SLA, Community Board Q&A (SLA_QA): it "does not apply to on premises establishments that are
//   licensed for wine and/or beer only and to grocery stores".
// - Class codes: SLA's own table (pipeline/tests/fixtures/sla_license_classes.json).
// A class not listed here is 'unsure'. Add one only after reading its law section.

export const SLA_QA = 'https://sla.ny.gov/system/files/documents/2023/08/cbq-n_0.pdf';
export const LAW_105 = 'https://www.nysenate.gov/legislation/laws/ABC/105';

/** @typedef {{is: 'yes' | 'no' | 'unsure', what: string}} LiquorKind */

/** First class, last class, answer, what it is. @type {[number, number, LiquorKind['is'], string][]} */
const CLASSES = [
	[340, 417, 'yes', 'serves liquor to drink there'],
	[419, 421, 'yes', 'serves liquor to drink there'],
	[100, 100, 'yes', 'liquor store'],
	[91, 91, 'yes', 'wine store'],
	[71, 72, 'no', 'sells beer to take home, not liquor'],
	[81, 82, 'no', 'sells beer and wine products to take home, not liquor'],
	[111, 189, 'no', 'serves beer only'],
	[240, 317, 'no', 'serves wine and beer only'],
	[1, 2, 'no', 'beer wholesaler, not a bar or a store'],
	[7, 7, 'no', 'wine wholesaler, not a bar or a store'],
	[9, 9, 'no', 'liquor wholesaler, not a bar or a store'],
	[13, 35, 'unsure', 'makes drinks; some makers can also sell by the glass or bottle'],
	[37, 37, 'unsure', 'makes drinks; some makers can also sell by the glass or bottle'],
	[51, 56, 'unsure', 'makes drinks; some makers can also sell by the glass or bottle'],
	[101, 101, 'unsure', 'caterer; it can serve liquor at other places'],
	[422, 423, 'unsure', 'extra bar at a place with its own license; look at that license'],
	[426, 426, 'unsure', 'extra bar at a place with its own license; look at that license']
];

/**
 * @param {string | undefined} type SLA type: 1 is a license, 2 is a permit
 * @param {string | undefined} cls SLA class, written '0081' or '81'
 * @returns {LiquorKind}
 */
export function liquorKind(type, cls) {
	const n = /^\d+$/.test(cls ?? '') ? Number(cls) : NaN;
	if (type === '2' && n === 524) return { is: 'unsure', what: 'temporary permit; the record does not say for what kind of license' };
	const c = type === '1' ? CLASSES.find(([a, b]) => n >= a && n <= b) : undefined;
	return c ? { is: c[2], what: c[3] } : { is: 'unsure', what: "the State's record does not say enough" };
}

/**
 * The pending and active liquor licenses at an address, one entry per kind: yes, then no, then unsure.
 * @param {any[]} records an address/<id>.json file's records
 * @returns {(LiquorKind & {names: string[]})[]}
 */
export function liquorKinds(records) {
	/** @type {Map<string, LiquorKind & {names: string[]}>} */
	const by = new Map();
	for (const r of records ?? []) {
		if (r.source !== 'liquor_pending' && r.source !== 'liquor_active') continue;
		const k = liquorKind(r.ltype, r.lclass);
		const e = by.get(k.what) ?? { ...k, names: [] };
		if (!e.names.includes(r.name)) e.names.push(r.name);
		by.set(k.what, e);
	}
	const order = ['yes', 'no', 'unsure'];
	return [...by.values()].sort((a, b) => order.indexOf(a.is) - order.indexOf(b.is));
}
