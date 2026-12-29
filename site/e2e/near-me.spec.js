// "Near me" (#156) with a made-up location: asked only on a tap, honest answers, by touch and keyboard,
// and no trace of the spot in the link, in browser storage or in a request.
import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';
import { waitForMap } from './pages.js';

const CD9 = { latitude: 40.66021, longitude: -73.95037, accuracy: 12 };
const CD9_WEST = { latitude: 40.6601, longitude: -73.9617, accuracy: 12 }; // the same district, about 950 meters away
const QN1 = { latitude: 40.76443, longitude: -73.92352, accuracy: 12 };
const JERSEY = { latitude: 40.71783, longitude: -74.04312, accuracy: 12 };
const SIZES = [[377, 580], [382, 580], [466, 678], [669, 820], [951, 537], [390, 844], [1440, 900]];

test.beforeEach(({}, info) => test.skip(info.project.name !== 'desktop', 'sets its own sizes'));

/** @typedef {{latitude: number, longitude: number, accuracy: number}} Place */

/** A page that writes down every link and request, and how often it asks for a location.
 * @param {import('@playwright/test').Browser} browser @param {Place | null} place null: the person says no
 * @param {number[]} [size] */
async function open(browser, path = '/', place = CD9, size = [1440, 900]) {
	const [width, height] = size;
	const touch = width < 1000;
	const context = await browser.newContext({ viewport: { width, height }, screen: { width, height }, hasTouch: touch, isMobile: touch, reducedMotion: 'reduce', ...(place && { geolocation: place, permissions: ['geolocation'] }) });
	const page = await context.newPage();
	/** @type {string[]} */
	const asked = [];
	page.on('request', (r) => asked.push(r.url() + (r.postData() ?? '')));
	await page.addInitScript(() => {
		const w = /** @type {any} */ (window);
		w.asks = 0;
		w.links = [location.href];
		const g = Geolocation.prototype.getCurrentPosition;
		Geolocation.prototype.getCurrentPosition = function (ok, no, o) {
			// The first ask starts the list again: a district's middle, in the link from the start, gives nobody away.
			if (!w.asks++) w.links = [];
			if (w.slow) setTimeout(() => no?.(/** @type {any} */ ({ code: 3 })), 300);
			else if (w.hold) w.release = () => g.call(this, ok, no, o);
			else g.call(this, ok, no, o);
		};
		for (const k of /** @type {const} */ (['pushState', 'replaceState'])) {
			const h = history[k];
			history[k] = function (...a) {
				h.apply(this, a);
				w.links.push(location.href, JSON.stringify(a[0]));
			};
		}
	});
	await page.goto(path);
	await page.locator('#addr-search-input').waitFor();
	await waitForMap(page);
	const near = page.locator('#near-me');
	const press = () => (touch ? near.tap() : near.click());
	/** Nothing gives any of these places away. @param {Place[]} places */
	const clean = async (...places) => {
		const seen = await page.evaluate(() => ({ links: [.../** @type {any} */ (window).links, location.href], kept: JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, history.state]) }));
		for (const { latitude, longitude } of places) {
			const digits = new RegExp(`${String(latitude).slice(0, 6)}|${String(longitude).slice(0, 7)}`);
			expect([...seen.links, seen.kept, ...asked].filter((x) => digits.test(x))).toEqual([]);
			const close = seen.links.flatMap((l) => [...l.matchAll(/v=[\d.]+\/([-\d.]+)\/([-\d.]+)/g)]).filter(([, y, x]) => Math.hypot(+y - latitude, (+x - longitude) * 0.758) * 111195 < 1000);
			expect(close.map((c) => c[0])).toEqual([]);
		}
		expect(asked.filter((u) => u.includes('geosearch'))).toEqual([]);
	};
	return { page, context, near, press, clean, asks: () => page.evaluate(() => /** @type {any} */ (window).asks) };
}

/** @param {import('@playwright/test').Page} page */
const axe = async (page) => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => v.id);
/** Move the map by dragging it. @param {import('@playwright/test').Page} page @param {number} dx @param {number} dy */
async function drag(page, dx, dy) {
	await page.locator('.map').evaluate((e) => e.scrollIntoView({ block: 'center' }));
	const box = /** @type {{x: number, y: number, width: number, height: number}} */ (await page.locator('.map').boundingBox());
	const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
	await page.mouse.move(x - dx / 2, y - dy / 2);
	await page.mouse.down();
	await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 5 });
	await page.waitForTimeout(150); // no throw
	await page.mouse.up();
	await page.waitForTimeout(150);
}

test('near me, front page: asks on a tap only, shows the district, leaves no trace', async ({ browser }) => {
	const { page, context, press, clean, asks } = await open(browser);
	expect(await asks()).toBe(0);
	await press();
	const card = page.locator('.card');
	await expect(card.locator('h2')).toHaveText('You are in Brooklyn CD 9');
	await expect(card).toBeFocused();
	await expect(card).not.toContainText('rough');
	await expect(page.getByRole('img', { name: 'You are here' })).toBeInViewport();
	expect(await asks()).toBe(1);
	expect(await axe(page)).toEqual([]);
	await clean(CD9);
	// On to the district's own map: still nothing, and it does not ask again by itself.
	await card.locator('a.go').click();
	await page.waitForURL(/bk-cd9\/map/);
	await waitForMap(page);
	await clean(CD9);
	expect(await asks()).toBe(1);
	await context.close();
});

test('near me, front page: a no, no answer and New Jersey each get their own words and the search box', async ({ browser }) => {
	const { page, context, near, press } = await open(browser, '/', null, [390, 844]);
	const say = page.locator('.near-me .say');
	const search = page.locator('#addr-search-input');
	await press();
	await expect(say).toContainText('not shared, and that is fine');
	await expect(search).toBeInViewport();
	await expect(near).toBeFocused();
	expect(await axe(page)).toEqual([]);
	await page.evaluate(() => (/** @type {any} */ (window).slow = true));
	await press();
	await expect(say).toHaveText('Finding you…');
	await expect(say).toContainText('took too long');
	await context.close();
	const jersey = await open(browser, '/', JERSEY, [390, 844]);
	await jersey.press();
	await expect(jersey.page.locator('.near-me .say')).toContainText('outside New York City');
	await expect(jersey.page.locator('.card')).toHaveCount(0);
	await jersey.clean(JERSEY);
	await jersey.context.close();
});

test('near me, front page: a slow answer does not replace what was picked since', async ({ browser }) => {
	const { page, context, press } = await open(browser);
	await page.evaluate(() => (/** @type {any} */ (window).hold = true));
	await press();
	await page.locator('#area').selectOption('qn-cd1');
	await expect(page.locator('.card h2')).toHaveText('Queens CD 1');
	await page.evaluate(() => /** @type {any} */ (window).release());
	await page.waitForTimeout(800);
	await expect(page.locator('.card h2')).toHaveText('Queens CD 1');
	await expect(page.getByRole('img', { name: 'You are here' })).toHaveCount(0);
	await context.close();
});

test('near me, district map: counts, moves around, a second place, and no trace of either', async ({ browser }) => {
	const { page, context, press, clean, asks } = await open(browser, '/bk-cd9/map/');
	expect(await asks()).toBe(0);
	const card = page.locator('.near-card');
	const link = () => page.evaluate(() => location.hash);
	await press();
	await expect(card).toBeFocused();
	await expect(card.locator('h2')).toHaveText('Near you, in Brooklyn CD 9');
	const n = JSON.parse(readFileSync('static/data/bk-cd9/points.geojson', 'utf8')).features.filter((/** @type {any} */ f) => f.properties.source === 'liquor_active' && Math.hypot(f.geometry.coordinates[1] - 40.66021, (f.geometry.coordinates[0] + 73.95037) * Math.cos((40.66021 * Math.PI) / 180)) * 111195 <= 304.8).length;
	expect(n).toBeGreaterThan(0);
	await expect(card.locator('li').first()).toContainText(`${n} active liquor license`);
	await expect(card.locator('li')).toHaveCount(5);
	expect(await axe(page)).toEqual([]);
	expect(await link()).not.toContain('v=');
	await drag(page, 60, 40);
	expect(await link()).not.toContain('v=');
	// The closest license opens beside the map; closing it brings the card back.
	await card.locator('li button').first().click();
	await expect(page.locator('.panel h2')).not.toHaveText('Loading…');
	expect(await link()).toMatch(/sel=/);
	expect(await link()).not.toContain('v=');
	await page.getByRole('button', { name: 'Close details' }).click();
	await expect(card).toBeFocused();
	// A second place: the first one stays out of the link while the map leaves it, and after.
	await context.setGeolocation(CD9_WEST);
	await press();
	await page.waitForTimeout(800);
	await expect(card).toBeFocused();
	await page.getByRole('button', { name: 'Close Near me' }).click();
	await expect(page.locator('#near-me')).toBeFocused();
	await expect(page.getByRole('img', { name: 'You are here' })).toHaveCount(0);
	await drag(page, -200, 0);
	await clean(CD9, CD9_WEST);
	// Far from both, the link remembers the map again.
	for (let i = 0; i < 6; i++) await drag(page, 0, 400);
	expect(await link()).toContain('v=');
	await clean(CD9, CD9_WEST);
	await context.close();
});

test('near me, district map: a searched address close to the person leaves the link too', async ({ browser }) => {
	const at = `?lon=${CD9.longitude}&lat=${CD9.latitude}`;
	const { page, context, press } = await open(browser, `/bk-cd9/map/${at}`);
	expect(page.url()).toContain(at);
	await press();
	await expect(page.locator('.near-card')).toBeFocused();
	expect(new URL(page.url()).search).toBe('');
	// A reload does not go back to the address.
	await page.reload();
	await waitForMap(page);
	expect(page.url()).not.toContain('lon=');
	await expect(page.locator('.maplibregl-marker')).toHaveCount(0);
	await context.close();
	// Far from the person, a searched address stays.
	const far = await open(browser, `/bk-cd9/map/${at}`, QN1);
	await far.press();
	await expect(far.page.locator('.near-card')).toBeFocused();
	expect(far.page.url()).toContain(at);
	await far.context.close();
});

test('near me: an address looked up close to the person never puts the place in the link, on either map (#182)', async ({ browser }) => {
	const spot = { type: 'Feature', geometry: { type: 'Point', coordinates: [CD9.longitude, CD9.latitude] }, properties: { label: 'THE TYPED LAWN, Brooklyn, NY', addendum: {} } };
	for (const path of ['/', '/bk-cd9/map/']) {
		const { page, context, press } = await open(browser, path);
		await page.route('https://geosearch.planninglabs.nyc/**', (r) => r.fulfill({ json: { type: 'FeatureCollection', features: [spot] } }));
		await press();
		await expect(page.locator('.near-card, .card .kept').first()).toBeVisible();
		await page.keyboard.press('Escape');
		if (!(await page.locator('#addr-search-input').count())) await page.getByRole('button', { name: 'Find an address or neighborhood' }).click();
		await page.locator('#addr-search-input').fill('the typed lawn');
		await page.locator('#addr-search-list li').first().click();
		if (path === '/') {
			await expect(page.locator('.card')).toContainText('THE TYPED LAWN');
			expect(await page.getByRole('link', { name: "Open this district's map" }).getAttribute('href')).not.toMatch(/v=|pick=|q=|m=/);
		} else {
			await expect(page.locator('.panel')).toContainText('THE TYPED LAWN');
			await expect.poll(() => page.evaluate(() => location.hash)).toContain('on=');
			expect(page.url()).not.toMatch(/v=|pick=|q=|sel=/);
		}
		const links = await page.evaluate(() => /** @type {any} */ (window).links);
		expect(links.filter((/** @type {string} */ l) => /40\.6|-73\.9|typed/i.test(l))).toEqual([]);
		await context.close();
	}
});

test('near me, district map: rough, too rough, and another district', async ({ browser }) => {
	const { page, context, press, clean } = await open(browser, '/bk-cd9/map/', { ...CD9, accuracy: 88 });
	const card = page.locator('.near-card');
	await press();
	await expect(card).toContainText('within about 300 feet');
	await expect(card.locator('li')).toHaveCount(5);
	await context.setGeolocation({ ...CD9, accuracy: 2500 });
	await press();
	await expect(card).toContainText('probably in Brooklyn CD 9');
	await expect(card).toContainText('too rough');
	await expect(card.locator('li')).toHaveCount(0);
	await clean(CD9);
	await card.getByRole('button', { name: 'Find an address' }).click();
	await expect(page.locator('#addr-search-input')).toBeFocused();
	await context.setGeolocation(QN1);
	await press();
	await expect(card.locator('h2')).toHaveText('You are in Queens CD 1');
	expect(await axe(page)).toEqual([]);
	await expect(page.getByRole('img', { name: 'You are here' })).toHaveCount(0);
	await clean(CD9, QN1);
	await card.getByRole('link', { name: "Open Queens CD 1's map" }).click();
	await expect(page.locator('h1')).toContainText('Queens');
	await context.setGeolocation(JERSEY);
	await waitForMap(page);
	await press();
	await expect(page.locator('.near-me .say')).toContainText('outside New York City');
	await expect(card).toHaveCount(0);
	await context.close();
});

test('near me: by keyboard, on both pages', async ({ browser }) => {
	for (const [path, card] of [['/', '.card'], ['/bk-cd9/map/', '.near-card']]) {
		const { page, context, near } = await open(browser, path);
		await near.focus();
		await page.keyboard.press('Enter');
		await expect(page.locator(card)).toBeFocused();
		await context.close();
	}
});

for (const size of SIZES)
	test(`near me: at ${size.join('x')}, the search box leaves room for the whole city`, async ({ browser }) => {
		const { page, context } = await open(browser, '/', null, size);
		const [map, box] = await Promise.all(['.map', '.float'].map((s) => page.locator(s).evaluateAll((l) => l.map((e) => e.getBoundingClientRect().toJSON())[0])));
		// Beside the map on a wide screen; above the city on a phone, which needs half the map's height.
		if (box && size[0] < 768) expect(map.bottom - box.bottom).toBeGreaterThan(map.height / 2);
		await context.close();
	});

for (const size of SIZES)
	test(`near me: at ${size.join('x')}, the buttons and the first count are on screen and nothing covers them`, async ({ browser }) => {
		const { page, context, near, press } = await open(browser, '/', CD9, size);
		/** On screen, big enough for a finger, not covered, clear of Safari's own buttons on a folded Duo. @param {import('@playwright/test').Locator} l */
		const ok = (l, min = 44) =>
			l.evaluate((e, m) => {
				const r = e.getBoundingClientRect();
				const t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
				if (r.top < 0 || r.left < 0 || r.right > innerWidth - (innerWidth === 466 ? 84 : 0) + 0.5 || r.bottom > innerHeight + 0.5) return `off screen ${JSON.stringify(r)}`;
				if (r.height < m) return `small ${r.height}`;
				return e.contains(t) || `under ${t?.className}`;
			}, min);
		/** The dot lets taps through, so what is under its middle is the map itself, not a card. */
		const dotShows = () =>
			page.getByRole('img', { name: 'You are here' }).evaluate((e) => {
				const r = e.getBoundingClientRect();
				return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.tagName === 'CANVAS';
			});
		const options = page.getByRole('button', { name: 'Close map options' });
		if (await options.count()) await options.click();
		expect(await ok(near)).toBe(true);
		expect(await ok(page.locator('#addr-search-input'))).toBe(true);
		await page.getByRole('button', { name: 'Close search' }).click();
		const tool = page.locator('.tools .aim');
		expect(await ok(tool)).toBe(true);
		await tool.click();
		await expect(page.locator('.card')).toBeFocused();
		for (const l of [tool, page.locator('.tools .find'), page.locator('.tools button').first()]) expect(await ok(l)).toBe(true);
		expect(await ok(page.locator('.card h2'), 1)).toBe(true);
		expect(await ok(page.locator('.card dd').first(), 1)).toBe(true);
		expect(await dotShows()).toBe(true);
		// The district map: the same button, and the card's heading and first count together.
		await page.goto('/bk-cd9/map/');
		await waitForMap(page);
		const aim = page.locator('.tools .aim');
		if (await aim.count()) {
			expect(await ok(aim)).toBe(true);
			await aim.click();
		} else await press();
		await expect(page.locator('.near-card')).toBeFocused();
		expect(await ok(page.locator('.near-card h2'), 1)).toBe(true);
		expect(await ok(page.locator('.near-card li').first(), 1)).toBe(true);
		expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
		await context.close();
	});
