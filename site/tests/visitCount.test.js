// Visit counting (README, "Visit counting"): the BetaNYC counter (static/betanyc-count.js, a copy of
// BetaNYC/betanyc-ai-workspace team/engineering/goatcounter/betanyc-count.js, kept unchanged) and
// SLAM's settings for it (static/slam-count.js). Both are classic browser scripts, not modules, so
// they are run here in a vm context: once with a `module` object (their Node test exports), and
// once with a stand-in window, to see exactly what a page load would send.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const COUNTER = readFileSync('static/betanyc-count.js', 'utf8');
const SLAM = readFileSync('static/slam-count.js', 'utf8');

/** @param {string} src */
function load(src) {
	const mod = { exports: /** @type {any} */ ({}) };
	vm.runInNewContext(src, { module: mod, URL });
	return mod.exports;
}
const c = load(COUNTER);
const s = load(SLAM);
// Objects made in the vm context have its Object.prototype; copy them for deepEqual.
/** @param {string} href @param {string} title */
const fields = (href, title) => ({ ...s.countFields(href, title) });

// --- The counter's own tests (team/engineering/goatcounter/betanyc-count.test.js) ---

test('counter: path drops the query and the hash', () => {
	assert.equal(c.cleanPath('https://www.beta.nyc/boardstat/address.html?address=123+Main+St&geo=cd#x'), 'www.beta.nyc/boardstat/address.html');
	assert.equal(c.cleanPath('https://betanyc.github.io/bikestat/#/?y=2025&zoom=13'), 'betanyc.github.io/bikestat/');
	assert.equal(c.cleanPath('not a url'), '');
});

test('counter: referrer from another site keeps only its origin', () => {
	assert.equal(c.cleanReferrer('https://www.google.com/search?q=123+Main+St', 'slam.beta.nyc'), 'https://www.google.com/');
});

test('counter: referrer from the same site keeps host + path, no query', () => {
	assert.equal(c.cleanReferrer('https://slam.beta.nyc/map?addr=1+Centre+St', 'slam.beta.nyc'), 'slam.beta.nyc/map');
});

test('counter: empty or odd referrer schemes send nothing', () => {
	assert.equal(c.cleanReferrer('', 'x'), '');
	assert.equal(c.cleanReferrer('android-app://com.google.android.gm/', 'x'), '');
});

test('counter: count URL encodes values and skips empty ones', () => {
	const u = c.countUrl({ p: 'law.beta.nyc/charter/§ 259', t: 'A & B', r: '', s: 390, b: 0, rnd: 'abcde' });
	assert.equal(u, 'https://betanyc.goatcounter.com/count?p=law.beta.nyc%2Fcharter%2F%C2%A7%20259&t=A%20%26%20B&s=390&b=0&rnd=abcde');
});

test('counter: live hosts only', () => {
	for (const h of ['www.beta.nyc', 'beta.nyc', 'slam.beta.nyc', 'law.beta.nyc', 'boardstat.beta.nyc', 'betanyc.github.io']) assert.ok(c.LIVE.test(h), h);
	for (const h of ['localhost', '127.0.0.1', 'notbeta.nyc', 'beta.nyc.evil.com', 'someone.github.io']) assert.ok(!c.LIVE.test(h), h);
});

test('counter: the copy keeps its canonical header', () => {
	assert.match(COUNTER, /^\/\/ BetaNYC visit counter: GoatCounter/);
	assert.match(COUNTER, /Canonical copy: BetaNYC\/betanyc-ai-workspace, team\/engineering\/goatcounter\/betanyc-count\.js/);
	assert.ok(!COUNTER.includes('gc.zgo.at'), 'never loads GoatCounter’s own count.js');
});

// --- SLAM's settings ---

test('slam: address pages count as /address/ with a fixed title', () => {
	const street = '44 Wilson Ave — SLAM v2 prototype';
	assert.deepEqual(fields('https://slam.beta.nyc/address/?id=a40aec8fce&q=44+Wilson+Ave&m=12#x', street), { path: 'slam.beta.nyc/address/', title: s.ADDRESS_TITLE });
	assert.deepEqual(fields('https://slam.beta.nyc/address/', street), { path: 'slam.beta.nyc/address/', title: s.ADDRESS_TITLE });
	assert.deepEqual(fields('https://slam.beta.nyc/address', street), { path: 'slam.beta.nyc/address/', title: s.ADDRESS_TITLE });
	// Old /address/<id>/ links: the id maps to a street through the public data files.
	assert.deepEqual(fields('https://slam.beta.nyc/address/3071959/', street), { path: 'slam.beta.nyc/address/', title: s.ADDRESS_TITLE });
	assert.deepEqual(fields('https://slam.beta.nyc/address/3071959/index.html', street), { path: 'slam.beta.nyc/address/', title: s.ADDRESS_TITLE });
	// Under a base path, too.
	assert.deepEqual(fields('https://betanyc.github.io/SLAM/address/3071959/', street), { path: 'betanyc.github.io/SLAM/address/', title: s.ADDRESS_TITLE });
	assert.equal(s.ADDRESS_TITLE, 'Address — SLAM v2 prototype', 'the generic title the page shows while it loads');
});

test('slam: other pages keep their path and title, never the query or hash', () => {
	assert.deepEqual(fields('https://slam.beta.nyc/bk-cd9/map/?lon=-73.95&lat=40.66#16/40.66/-73.95/a=3071959', 'Map: Brooklyn CD 9 — SLAM v2 prototype'), { path: 'slam.beta.nyc/bk-cd9/map/', title: 'Map: Brooklyn CD 9 — SLAM v2 prototype' });
	assert.deepEqual(fields('https://slam.beta.nyc/', 'SLAM v2 prototype'), { path: 'slam.beta.nyc/', title: 'SLAM v2 prototype' });
	assert.deepEqual(fields('https://slam.beta.nyc/about/#measure-h', 'About — SLAM v2 prototype'), { path: 'slam.beta.nyc/about/', title: 'About — SLAM v2 prototype' });
	assert.equal(s.isAddressPath('/addresses/'), false);
	assert.equal(s.isAddressPath('/bk-cd9/'), false);
	assert.deepEqual(fields('not a url', 'x'), { path: '', title: '' });
});

/**
 * Run both scripts as the page does (slam-count.js first, then betanyc-count.js, both deferred),
 * against a stand-in window, and return what was sent.
 * @param {string} href
 * @param {{title?: string, referrer?: string, framed?: boolean}} [o]
 */
function pageLoad(href, { title = '', referrer = '', framed = false } = {}) {
	/** @type {string[]} */
	const sent = [];
	/** @type {Array<() => void>} */
	const onReady = [];
	const u = new URL(href);
	const win = /** @type {any} */ ({
		location: { href: u.href, hostname: u.hostname },
		document: {
			title,
			referrer,
			readyState: 'interactive', // as it is while deferred scripts run
			visibilityState: 'visible',
			addEventListener: (/** @type {string} */ ev, /** @type {() => void} */ fn) => { if (ev === 'DOMContentLoaded') onReady.push(fn); }
		},
		screen: { width: 390 },
		navigator: { webdriver: false, sendBeacon: (/** @type {string} */ url) => (sent.push(url), true) },
		URL
	});
	win.self = win;
	win.top = framed ? {} : win;
	win.window = win;
	const ctx = vm.createContext(win);
	vm.runInContext(SLAM, ctx);
	vm.runInContext(COUNTER, ctx);
	for (const fn of onReady) fn(); // DOMContentLoaded
	return { sent, win };
}

/** @param {string} url */
const params = (url) => Object.fromEntries(new URL(url).searchParams);

test('page load: an address page sends one count, with no address, id, search or hash', () => {
	const { sent } = pageLoad('https://slam.beta.nyc/address/?id=a40aec8fce&q=44+Wilson+Ave&m=12#16/40.7/-73.9', {
		title: '44 Wilson Ave — SLAM v2 prototype',
		referrer: 'https://www.google.com/search?q=44+Wilson+Ave'
	});
	assert.equal(sent.length, 1);
	assert.ok(sent[0].startsWith('https://betanyc.goatcounter.com/count?'));
	const p = params(sent[0]);
	assert.equal(p.p, 'slam.beta.nyc/address/');
	assert.equal(p.t, 'Address — SLAM v2 prototype');
	assert.equal(p.r, 'https://www.google.com/');
	assert.equal(p.s, '390');
	for (const leak of ['Wilson', 'a40aec8fce', '40.7', '#']) assert.ok(!decodeURIComponent(sent[0]).includes(leak), leak);
	assert.deepEqual(Object.keys(p).sort(), ['b', 'p', 'r', 'rnd', 's', 't']);
});

test('page load: a district map sends its path and title only', () => {
	const { sent } = pageLoad('https://slam.beta.nyc/bk-cd9/map/?lon=-73.95&lat=40.66#16/40.66/-73.95', { title: 'Map: Brooklyn CD 9 — SLAM v2 prototype' });
	assert.equal(sent.length, 1);
	assert.equal(params(sent[0]).p, 'slam.beta.nyc/bk-cd9/map/');
	assert.equal(params(sent[0]).t, 'Map: Brooklyn CD 9 — SLAM v2 prototype');
	assert.ok(!sent[0].includes('40.66'));
});

test('page load: nothing is sent on localhost, the test server, a preview host or in a frame', () => {
	for (const href of ['http://localhost:5173/', 'http://127.0.0.1:4173/address/?id=1', 'https://someone.github.io/SLAM/']) {
		assert.deepEqual(pageLoad(href).sent, [], href);
	}
	assert.deepEqual(pageLoad('https://slam.beta.nyc/', { framed: true }).sent, []);
});

test('navigation: slamCount() counts the new page; the counter waits for it', () => {
	const { sent, win } = pageLoad('https://slam.beta.nyc/');
	assert.equal(sent.length, 1, 'the first page, once');
	assert.equal(win.betanycCountManual, true, 'the counter does not count on its own');
	win.location.href = 'https://slam.beta.nyc/address/?id=3071959';
	win.document.title = '100 Main St — SLAM v2 prototype';
	win.slamCount();
	assert.equal(sent.length, 2);
	assert.equal(params(sent[1]).p, 'slam.beta.nyc/address/');
	assert.equal(params(sent[1]).t, 'Address — SLAM v2 prototype');
});

test('app.html loads slam-count.js before betanyc-count.js, both deferred', () => {
	const html = readFileSync('src/app.html', 'utf8');
	const a = html.indexOf('<script defer src="%sveltekit.assets%/slam-count.js"></script>');
	const b = html.indexOf('<script defer src="%sveltekit.assets%/betanyc-count.js"></script>');
	assert.ok(a > 0 && b > a, 'order');
	assert.ok(!/goatcounter\.com|gc\.zgo\.at|googletagmanager|UA-\d/.test(html));
});
