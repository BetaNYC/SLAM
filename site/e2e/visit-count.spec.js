// Visit counting (README, "Visit counting"): on any host but slam.beta.nyc, including this test
// server, the counter sends nothing. The counter's own rules are unit-tested in
// tests/visitCount.test.js; this checks the built site as a browser loads it.
import { readFileSync } from 'node:fs';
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

/** The built site as https://slam.beta.nyc/, with every visit it would count kept in window.__beacons.
 * @param {import('@playwright/test').Page} page @returns {Promise<string[]>} requests to GoatCounter: there must be none */
async function live(page) {
	const { readFile } = await import('node:fs/promises');
	const { extname, resolve } = await import('node:path');
	const TYPES = /** @type {Record<string, string>} */ ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.geojson': 'application/json' });
	/** @type {string[]} */
	const network = [];
	await page.route(/goatcounter\.com|gc\.zgo\.at/, (r) => (network.push(r.request().url()), r.abort()));
	await page.route('https://slam.beta.nyc/**', async (r) => {
		let p = decodeURIComponent(new URL(r.request().url()).pathname);
		if (!extname(p)) p = `${p.replace(/\/$/, '')}/index.html`;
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
	return network;
}

// The live host, without touching it: https://slam.beta.nyc/ is served from build/ through
// page.route, navigator.sendBeacon is replaced by a recorder, and any request to GoatCounter is
// aborted, so no test visit is ever counted. This checks the real browser path: the first page at
// load, client-side navigations from afterNavigate, and the address page's cleaning.
test('visit counting: on slam.beta.nyc, one count per page and never an address', async ({ page }, info) => {
	test.skip(info.project.name !== 'desktop', 'one browser size is enough');
	const network = await live(page);
	const beacons = () => page.evaluate(() => /** @type {string[]} */ ((/** @type {any} */ (window)).__beacons));
	/** @param {string} u */
	const p = (u) => Object.fromEntries(new URL(u).searchParams);

	const d = districts()[0];
	await page.goto('https://slam.beta.nyc/');
	await expect.poll(async () => (await beacons()).length).toBe(1);
	expect(p((await beacons())[0])).toMatchObject({ p: 'slam.beta.nyc/', t: 'SLAM' });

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
	expect(p(b)).toMatchObject({ p: 'slam.beta.nyc/address/', t: 'Address — SLAM' });
	expect(decodeURIComponent(b)).not.toContain(id);
	expect(decodeURIComponent(b)).not.toContain('Test');
	const street = await page.locator('main h1').textContent();
	expect(decodeURIComponent(b)).not.toContain(String(street).trim());
	// Once the address has loaded, the page's own title is the street. A count made now (as from a
	// later navigation) still sends the fixed title.
	expect(await page.title()).toContain(String(street).trim());
	await page.evaluate(() => (/** @type {any} */ (window)).slamCount());
	const late = (await beacons())[1];
	expect(p(late)).toMatchObject({ p: 'slam.beta.nyc/address/', t: 'Address — SLAM' });
	expect(decodeURIComponent(late)).not.toContain(String(street).trim());

	// The What's changed page has no SvelteKit client and is still counted once.
	await page.goto('https://slam.beta.nyc/whats-changed/');
	await expect.poll(async () => (await beacons()).length).toBe(1);
	expect(p((await beacons())[0]).p).toBe('slam.beta.nyc/whats-changed/');

	expect(network).toEqual([]);
});

// An address page's title is the street. Every way out of it, also to a page that does not load or is of another build.
test('visit counting: the street never goes with the next page', async ({ page }, info) => {
	test.skip(info.project.name !== 'desktop', 'one browser size is enough');
	test.setTimeout(120_000);
	await live(page);
	/** @type {string[]} */
	const all = []; // over full loads too
	await page.exposeFunction('sent', (/** @type {string} */ u) => all.push(decodeURIComponent(u)));
	await page.addInitScript(() => (navigator.sendBeacon = (/** @type {string | URL} */ u) => (/** @type {any} */ (window).sent(String(u)), true)));
	// Between an address page and the next one, the title is not the street any more, even when nothing takes its place.
	await page.addInitScript(() => addEventListener('pagehide', () => location.pathname !== '/address/' && localStorage.setItem('left', document.title)));
	const [d, other] = districts(), id = busiestAddress();
	const street = JSON.parse(readFileSync(`build/data/address/${id}.json`, 'utf8')).street;
	const map = `**/${other}/map/__data.json*`;
	const { version } = JSON.parse(readFileSync('build/_app/version.json', 'utf8'));
	const pick = () => page.locator('#area').selectOption(other);
	const link = (/** @type {string} */ to) => async () => {
		await page.evaluate((href) => { document.getElementById('go')?.remove(); document.querySelector('main')?.prepend(Object.assign(document.createElement('a'), { href, textContent: 'go', id: 'go' })); }, to);
		await page.locator('#go').click();
	};
	for (const [way, go, path] of /** @type {[string, () => Promise<any>, string][]} */ ([
		['the menu', pick, `/${other}/map/`],
		['a link to a list', link(`/${other}/`), `/${other}/`],
		['the front page', link('/'), '/'],
		['About', link('/about/'), '/about/'],
		['Back', () => page.goBack(), `/${d}/`],
		['a page of another build', async () => {
			await page.route(map, async (r) => r.fulfill({ contentType: 'application/json', body: readFileSync(`build/${other}/map/__data.json`, 'utf8').replaceAll(`"${version}"`, '"tomorrow"') }));
			await pick();
		}, `/${other}/map/`],
		['a page that does not load', async () => {
			await page.unroute(map);
			await page.route(map, (r) => r.fulfill({ status: 503, body: '' }));
			await pick();
		}, `/${other}/map/`]
	])) {
		await page.goto(`https://slam.beta.nyc/${d}/`);
		await page.waitForLoadState('networkidle');
		await link(`/address/?id=${id}`)();
		await expect(page).toHaveTitle(`${street} — SLAM`);
		all.length = 0;
		await page.evaluate(() => localStorage.removeItem('left'));
		await go();
		await expect.poll(() => all.filter((u) => u.includes('p=')).length, way).toBeGreaterThan(0);
		await page.waitForLoadState('networkidle');
		expect.soft(all.filter((u) => u.replace('/map&', '/map/&').includes(`p=slam.beta.nyc${path}&`)).length, `${way}: counted once\n${all.join('\n')}`).toBe(1);
		expect.soft(all.join('\n'), way).not.toContain(street);
		expect.soft(await page.evaluate(() => localStorage.getItem('left') ?? ''), way).not.toContain(street);
	}
});
