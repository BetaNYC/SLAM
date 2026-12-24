// Which liquor license kinds the 200-foot rule is about (#92). node --test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { liquorKind, liquorKinds } from '../src/lib/liquorKind.js';

/** SLA's own class table. @type {{type: string, class: string, description: string, product: string}[]} */
const SLA = JSON.parse(readFileSync('../pipeline/tests/fixtures/sla_license_classes.json', 'utf8')).rows;

test("the sorting agrees with the product in SLA's own class table", () => {
	for (const c of SLA) {
		const { is, what } = liquorKind(c.type, c.class);
		const name = `${c.type}/${c.class} ${c.description} (${c.product}): ${is}`;
		// Only liquor, or a wine store, is ever 'yes'. Beer and wine served there never is.
		if (is === 'yes') assert.ok(c.product === 'Liquor' || c.description === 'Wine Store', name);
		if (/^(Beer|Wine|Beer & Wine Products)$/.test(c.product) && /Restaurant|Grocery/.test(c.description)) assert.equal(is, 'no', name);
		if (c.product === 'Liquor' && is === 'no') assert.match(what, /wholesaler/, name);
	}
});

test('codes with and without zeros; permits, extra bars and unknown codes are never guessed', () => {
	assert.equal(liquorKind('1', '0100').is, 'yes');
	assert.equal(liquorKind('1', '100').is, 'yes');
	assert.equal(liquorKind('1', '0081').is, 'no');
	for (const [t, c] of [['2', '0524'], ['2', '0340'], ['1', '0423'], ['1', '425'], ['1', 'CM'], ['1', '38'], ['1', undefined], [undefined, undefined]])
		assert.equal(liquorKind(t, c).is, 'unsure', `${t}/${c}`);
});

test('an address: one line per kind, pending and active only, yes first', () => {
	const rec = (/** @type {string} */ source, /** @type {string} */ name, /** @type {string} */ lclass) => ({ source, name, ltype: '1', lclass });
	assert.deepEqual(
		liquorKinds([rec('liquor_active', 'DELI', '0081'), rec('liquor_active', 'BAR', '0340'), rec('liquor_pending', 'BAR', '340'), rec('liquor_inactive', 'OLD', '0340'), rec('dining_out', 'X', '0340')]),
		[
			{ is: 'yes', what: 'serves liquor to drink there', names: ['BAR'] },
			{ is: 'no', what: 'sells beer and wine products to take home, not liquor', names: ['DELI'] }
		]
	);
});
