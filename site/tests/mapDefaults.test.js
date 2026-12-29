// How a district's map first opens, and "Reset to default" (#114, #142): written once, in MAP_DEFAULTS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mapSource } from './helpers/mapSource.js';
import { KEYS, MAP_DEFAULTS, PREFS_KEY, clearPrefs, isDefaultPrefs, loadPrefs, savePrefs, storePrefs, toggles } from '../src/lib/mapState.js';

const src = mapSource();
const verdict = /\b(violat\w*|meets?|eligib\w*|allowed|complian\w*|prohibit\w*|illegal|legal to)\b/i;

/** A localStorage stand-in that also holds another site's key. */
function fakeStorage() {
	/** @type {Record<string, string>} */
	const store = { 'other.app': 'keep me' };
	const storage = /** @type {any} */ ({
		getItem: (/** @type {string} */ k) => store[k] ?? null,
		setItem: (/** @type {string} */ k, /** @type {string} */ v) => (store[k] = v),
		removeItem: (/** @type {string} */ k) => delete store[k]
	});
	return { store, storage };
}

test('a district opens with only liquor and 311 on (Noel, 2026-12-23)', () => {
	const on = toggles(MAP_DEFAULTS.on);
	assert.deepEqual(KEYS.filter((k) => on[k]), ['liquor_active', 'liquor_pending', 'noise', 'drinking', 'dining', 'other']);
	assert.equal(Object.keys(on).length, KEYS.length);
	assert.equal(MAP_DEFAULTS.c311, 'sized');
	assert.ok(Object.isFrozen(MAP_DEFAULTS) && Object.isFrozen(MAP_DEFAULTS.on), 'nothing can change the defaults at run time');
});

test('the first load and the reset button both read MAP_DEFAULTS', () => {
	assert.match(src, /\ton = \$state\(toggles\(MAP_DEFAULTS\.on\)\);/);
	const reset = src.slice(src.indexOf('\treset() {'), src.indexOf('\n}', src.indexOf('\treset() {')));
	assert.match(reset, /this\.on = toggles\(MAP_DEFAULTS\.on\);\s+this\.dots = MAP_DEFAULTS\.c311;/);
	assert.match(src, /<button type="button" class="plain" onclick=\{\(\) => \{ moved = NONE; onreset\(\); \}\}>Reset to default<\/button>/);
	assert.match(src, /onreset=\{reset\}/);
	assert.doesNotMatch(src, /localStorage\.clear\(\)|\bsavePrefs\(/);
});

test('the defaults are never saved, and only SLAM\'s own key is ever removed', () => {
	const { store, storage } = fakeStorage();
	savePrefs(storage, { on: ['dining_out', 'rings_cannabis'], c311: 'dots' });
	assert.ok(store[PREFS_KEY]);
	clearPrefs(storage);
	assert.equal(store[PREFS_KEY], undefined);
	storePrefs(storage, { on: [...MAP_DEFAULTS.on].reverse(), c311: 'sized' });
	assert.equal(store[PREFS_KEY], undefined);
	storePrefs(storage, { on: ['dining_out'], c311: 'sized' });
	assert.deepEqual(loadPrefs(storage)?.on, ['dining_out']);
	storePrefs(storage, { on: [...MAP_DEFAULTS.on], c311: 'sized' });
	assert.equal(store[PREFS_KEY], undefined);
	assert.equal(store['other.app'], 'keep me');
	assert.equal(isDefaultPrefs({ on: [...MAP_DEFAULTS.on], c311: 'dots' }), false);
	assert.equal(isDefaultPrefs({ on: [...MAP_DEFAULTS.on, 'dining_out'], c311: 'sized' }), false);
	const broken = /** @type {any} */ ({ removeItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('full'); } });
	assert.doesNotThrow(() => clearPrefs(broken));
	assert.doesNotThrow(() => storePrefs(broken, { on: [], c311: 'sized' }));
	assert.doesNotThrow(() => clearPrefs(undefined));
});

test('choices saved on the old map still open as they were', () => {
	const { storage } = fakeStorage();
	storage.setItem(PREFS_KEY, JSON.stringify({ on: ['dining_out', 'c311', 'sw'], c311: 'stacks', open: false }));
	assert.deepEqual(loadPrefs(storage), { on: ['dining_out', 'noise', 'drinking', 'dining', 'other', 'school', 'worship', 'religious'], c311: null });
});

test('no verdict words on the map page or in its link format', () => {
	assert.equal(src.match(verdict), null);
	assert.equal(readFileSync('src/lib/mapState.js', 'utf8').match(verdict), null);
});
