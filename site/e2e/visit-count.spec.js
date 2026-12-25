// Visit counting (README, "Visit counting"): on any host but slam.beta.nyc, including this test
// server, the counter sends nothing. The counter's own rules are unit-tested in
// tests/visitCount.test.js; this checks the built site as a browser loads it.
import { test, expect } from '@playwright/test';
import { busiestAddress, districts, waitForAddress } from './pages.js';

test('visit counting: no request goes to GoatCounter from the test server', async ({ page }, info) => {
	test.skip(info.project.name !== 'desktop', 'one browser size is enough');
	/** @type {string[]} */
	const counted = [];
	page.on('request', (r) => {
		if (/goatcounter\.com|gc\.zgo\.at/.test(r.url())) counted.push(r.url());
	});
	const d = districts()[0];
	await page.goto('/');
	// Both files load, and the counter is in manual mode, with SLAM's hook in place.
	await expect.poll(() => page.evaluate(() => typeof (/** @type {any} */ (window)).betanycCount)).toBe('function');
	expect(await page.evaluate(() => (/** @type {any} */ (window)).betanycCountManual)).toBe(true);
	expect(await page.evaluate(() => typeof (/** @type {any} */ (window)).slamCount)).toBe('function');
	// On this host the counter refuses to count.
	expect(await page.evaluate(() => (/** @type {any} */ (window)).slamCount())).toBeNull();
	// A client-side navigation, an address page, and the What's changed page (no SvelteKit client).
	await page.locator('#tab-list').click();
	await page.locator(`#list a[href*="${d}"]`).first().click();
	await page.waitForURL(new RegExp(`/${d}/`));
	await page.goto(`/address/?id=${busiestAddress()}`);
	await waitForAddress(page);
	await page.goto('/whats-changed/');
	await page.waitForLoadState('networkidle');
	expect(counted).toEqual([]);
});

// The live host, without touching it: https://slam.beta.nyc/ is served from build/ through
// page.route, navigator.sendBeacon is replaced by a recorder, and any request to GoatCounter is
// aborted, so no test visit is ever counted. This checks the real browser path: the first page at
// load, client-side navigations from afterNavigate, and the address page's cleaning.
test('visit counting: on slam.beta.nyc, one count per page and never an address', async ({ page }, info) => {
	test.skip(info.project.name !== 'desktop', 'one browser size is enough');
	const { readFile } = await import('node:fs/promises');
	const { extname, resolve } = await import('node:path');
	const TYPES = /** @type {Record<string, string>} */ ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.geojson': 'application/json' });
	/** @type {string[]} */
	const network = [];
	await page.route(/goatcounter\.com|gc\.zgo\.at/, (r) => (network.push(r.request().url()), r.abort()));
	await page.route('https://slam.beta.nyc/**', async (r) => {
		let p = decodeURIComponent(new URL(r.request().url()).pathname);
		if (p.endsWith('/')) p += 'index.html';
		const file = resolve('build', '.' + p);
		try {
			await r.fulfill({ status: 200, body: await readFile(file), contentType: TYPES[extname(file)] ?? 'application/octet-stream' });
		} catch {
			await r.fulfill({ status: 404, body: 'not found' });
		}
	});
	await page.addInitScript(() => {
		const w = /** @type {any} */ (window);
		w.__beacons = [];
		Object.defineProperty(navigator, 'webdriver', { get: () => false });
		navigator.sendBeacon = (/** @type {string | URL} */ u) => (w.__beacons.push(String(u)), true);
	});
	const beacons = () => page.evaluate(() => /** @type {string[]} */ ((/** @type {any} */ (window)).__beacons));
	/** @param {string} u */
	const p = (u) => Object.fromEntries(new URL(u).searchParams);

	const d = districts()[0];
	await page.goto('https://slam.beta.nyc/');
	await expect.poll(async () => (await beacons()).length).toBe(1);
	expect(p((await beacons())[0])).toMatchObject({ p: 'slam.beta.nyc/', t: 'SLAM v2 prototype' });

	// A client-side navigation (no full load): the beacon list survives, and one more is added.
	await page.locator('#tab-list').click();
	await page.locator(`#list a[href*="${d}"]`).first().click();
	await page.waitForURL(new RegExp(`/${d}/`));
	await expect.poll(async () => (await beacons()).length).toBe(2);
	expect(p((await beacons())[1]).p).toBe(`slam.beta.nyc/${d}/`);

	// An address page, with a search note and a hash: counted as /address/ with the fixed title.
	const id = busiestAddress();
	await page.goto(`https://slam.beta.nyc/address/?id=${id}&q=Test+Street&m=12#x`);
	await waitForAddress(page);
	await expect.poll(async () => (await beacons()).length).toBe(1);
	const b = (await beacons())[0];
	expect(p(b)).toMatchObject({ p: 'slam.beta.nyc/address/', t: 'Address — SLAM v2 prototype' });
	expect(decodeURIComponent(b)).not.toContain(id);
	expect(decodeURIComponent(b)).not.toContain('Test');
	const street = await page.locator('main h1').textContent();
	expect(decodeURIComponent(b)).not.toContain(String(street).trim());
	// Once the address has loaded, the page's own title is the street. A count made now (as from a
	// later navigation) still sends the fixed title.
	expect(await page.title()).toContain(String(street).trim());
	await page.evaluate(() => (/** @type {any} */ (window)).slamCount());
	const late = (await beacons())[1];
	expect(p(late)).toMatchObject({ p: 'slam.beta.nyc/address/', t: 'Address — SLAM v2 prototype' });
	expect(decodeURIComponent(late)).not.toContain(String(street).trim());

	// The What's changed page has no SvelteKit client and is still counted once.
	await page.goto('https://slam.beta.nyc/whats-changed/');
	await expect.poll(async () => (await beacons()).length).toBe(1);
	expect(p((await beacons())[0]).p).toBe('slam.beta.nyc/whats-changed/');

	expect(network).toEqual([]);
});
