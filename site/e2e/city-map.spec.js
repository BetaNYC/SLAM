// The front page (#152): the search always has a way back, the card never covers it, and the list
// works with no map and with no JavaScript.
import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';
import { districts, waitForMap } from './pages.js';

const d = districts()[0];
/** The boroughs in this build. */
const boroughs = Object.values(JSON.parse(readFileSync('build/data/manifest.json', 'utf8')).districts).map((x) => x.borough);
const FIND = { name: 'Find an address or neighborhood' };
const SIZES = [[377, 580], [669, 820], [951, 537], [390, 844], [1280, 620], [1440, 900]];

/** Nothing is drawn over the middle of this control. @param {import('@playwright/test').Locator} l */
const onTop = (l) =>
	l.evaluate((e) => {
		const r = e.getBoundingClientRect();
		const t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
		return e.contains(t);
	});

for (const [width, height] of SIZES) {
	test(`city map: at ${width}x${height}, a closed search leaves a button, clear of an open card`, async ({ page }, info) => {
		test.skip(info.project.name !== 'desktop', 'sets its own sizes');
		await page.setViewportSize({ width, height });
		await page.goto('/');
		const options = page.getByRole('button', { name: 'Close map options' });
		await page.locator('#addr-search-input').waitFor();
		if (await options.count()) await options.click();
		await page.getByRole('button', { name: 'Close search' }).click();
		const find = page.getByRole('button', FIND);
		await expect(find).toBeFocused();
		await page.locator('#area').selectOption(d);
		await expect(page.locator('.card')).toBeVisible();
		await expect(page.locator('.card a.go')).toHaveAttribute('href', new RegExp(`/${d}/map`));
		expect(await onTop(find)).toBe(true);
		expect(await onTop(page.locator('.tools .aim'))).toBe(true);
		await find.click();
		await expect(page.locator('#addr-search-input')).toBeFocused();
	});
}

// iPhone Duo, closed, with Safari's toolbar shrunk: Safari's own buttons cover the page's right 84px.
test('city map: at 466x678, nothing to tap or read is under Safari\'s own buttons', async ({ browser }, info) => {
	test.skip(info.project.name !== 'desktop', 'sets its own size');
	const size = { width: 466, height: 678 };
	const context = await browser.newContext({ viewport: size, screen: size, hasTouch: true, isMobile: true });
	const page = await context.newPage();
	// The tabs and the table scroll sideways inside their own box, so the box is what counts.
	const under = () =>
		page.evaluate(() =>
			[...document.querySelectorAll('.app :is(a, button, select, input, p, h2, h3, li, dd, summary, label, nav, .table-scroll)')]
				.filter((e) => e.checkVisibility() && !e.closest('.map, .skip, .sr-only') && (e.matches('nav, .table-scroll') || !e.closest('nav, .table-scroll')))
				.filter((e) => e.getBoundingClientRect().right > innerWidth - 84)
				.map((e) => `${e.tagName} ${e.className} ${e.textContent?.trim().slice(0, 30)}`)
		);
	await page.goto('/');
	await page.locator('#addr-search-input').waitFor();
	expect(await under()).toEqual([]);
	await page.getByRole('button', { name: 'Close search' }).tap();
	await page.locator('#area').selectOption(d);
	await expect(page.locator('.card a.go')).toBeInViewport();
	expect(await under()).toEqual([]);
	expect(await onTop(page.getByRole('button', FIND))).toBe(true);
	await page.getByRole('button', { name: 'Map options' }).tap();
	await page.locator('aside summary').first().tap();
	expect(await under()).toEqual([]);
	await page.getByRole('button', { name: 'Close map options' }).tap();
	await page.locator('#tab-list').tap();
	await expect(page.locator('#list')).toBeVisible();
	expect(await under()).toEqual([]);
	await context.close();
});

test('city map: opens on the whole city with no district picked, and says why there are no dates (#180)', async ({ page }) => {
	await page.goto('/');
	await waitForMap(page);
	await expect(page.locator('#area')).toHaveValue('');
	await expect(page.locator('.card')).toHaveCount(0);
	expect(new URL(page.url()).hash).toBe('');
	const order = ['Manhattan', 'Bronx', 'Brooklyn', 'Queens', 'Staten Island'].filter((b) => boroughs.includes(b));
	// Every borough is on the screen: the map names the district under the mouse.
	const canvas = page.locator('#map canvas');
	const r = /** @type {any} */ (await canvas.boundingBox());
	const seen = new Set();
	for (let x = 0.05; x < 1; x += 0.05)
		for (let y = 0.05; y < 1; y += 0.05) {
			await page.mouse.move(r.x + x * r.width, r.y + y * r.height);
			seen.add(((await canvas.getAttribute('title')) ?? '').split(' CD ')[0]);
		}
	expect(order.filter((b) => !seen.has(b))).toEqual([]);
	const options = page.getByRole('button', { name: 'Map options', exact: true });
	if (await options.count()) await options.click();
	await expect(page.locator('aside details[open], aside [aria-current]')).toHaveCount(0);
	await expect(page.locator('aside')).toContainText('no dates to pick');
	await expect(page.locator('aside')).toContainText("in the City's own number order");
	expect(await page.locator('aside details:not(.about) summary').evaluateAll((l) => l.map((e) => e.firstChild?.textContent))).toEqual(order);
	expect(await page.locator('#area optgroup').evaluateAll((l) => l.map((e) => /** @type {any} */ (e).label))).toEqual(order);
});

test('city map: the list sorts, keeps the map out of the way, and passes axe with the card and options open', async ({ page }) => {
	await page.goto('/');
	await waitForMap(page);
	const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => v.id);
	await page.locator('#area').selectOption(d);
	await expect(page.locator('.card')).toBeFocused();
	expect(await axe()).toEqual([]);
	await page.keyboard.press('Escape');
	await expect(page.locator('.card')).toHaveCount(0);
	await page.locator('#tab-list').click();
	await expect(page.locator('#map')).toBeHidden();
	await expect(page.locator('header')).toBeInViewport();
	await expect(page.locator('#list tbody tr')).toHaveCount(districts().length);
	await page.getByRole('button', { name: 'Active liquor' }).click();
	const n = (await page.locator('#list tbody td:nth-child(3)').allInnerTexts()).map((t) => +t.replace(/,/g, ''));
	expect(n).toEqual(n.toSorted((a, b) => b - a));
	expect(await axe()).toEqual([]);
});

test('city map: with no JavaScript, the list and its links are there', async ({ browser }) => {
	const page = await (await browser.newContext({ javaScriptEnabled: false })).newPage();
	await page.goto('/');
	await expect(page.locator('#map')).toBeHidden();
	await expect(page.locator('#list tbody tr')).toHaveCount(districts().length);
	await expect(page.locator(`#list a[href*="${d}"]`).first()).toBeVisible();
	await page.context().close();
});

test('city map: a found address shows its district and its own page', async ({ page }) => {
	const spot = { type: 'Feature', geometry: { type: 'Point', coordinates: [-74.011421, 40.711541] }, properties: { label: '185 GREENWICH STREET, New York, NY, USA', addendum: { pad: { bin: '1089309' } } } };
	await page.route('https://geosearch.planninglabs.nyc/**', (r) => r.fulfill({ json: { type: 'FeatureCollection', features: [spot] } }));
	await page.goto('/');
	await page.locator('#addr-search-input').fill('185 Greenwich');
	await page.getByRole('option', { name: /185 GREENWICH/ }).click();
	await expect(page.locator('.card h2')).toHaveText('Manhattan CD 1');
	await expect(page.locator('.card')).toContainText('185 GREENWICH STREET');
	await expect(page.getByRole('link', { name: 'What is at this address' })).toHaveAttribute('href', /address\/\?id=/);
	// On the district's map its card is open, and it is in the link (#182).
	await page.getByRole('link', { name: "Open this district's map" }).click();
	await page.waitForURL('**/mn-cd1/map/**');
	await waitForMap(page);
	await expect(page.locator('.panel h2')).toBeVisible();
	await expect(page.locator('.panel')).toContainText(/greenwich/i);
	expect(page.url()).toContain('pick=at/40.711541/-74.011421');
});

test('a slow file cannot bring an older address back', async ({ page }) => {
	const spot = (/** @type {string} */ label, /** @type {string} */ bin, /** @type {number[]} */ coordinates) => ({ type: 'Feature', geometry: { type: 'Point', coordinates }, properties: { label, addendum: { pad: { bin } } } });
	const slow = spot('185 GREENWICH STREET, New York, NY, USA', '1089309', [-74.011421, 40.711541]);
	const quick = spot('1 TEST STREET, Brooklyn, NY, USA', '3999999', [-73.9507, 40.66391]);
	await page.route('https://geosearch.planninglabs.nyc/**', (r) => r.fulfill({ json: { type: 'FeatureCollection', features: [slow, quick] } }));
	/** @param {RegExp} name */
	const pick = async (name) => {
		await page.locator('#addr-search-input').fill('test street');
		await page.getByRole('option', { name }).click();
	};
	for (const path of ['/', '/glossary/']) {
		let let_go = () => {};
		const held = new Promise((ok) => (let_go = () => ok(null)));
		await page.route('**/lookup/bins-1.json', async (r) => { await held; await r.continue(); });
		await page.goto(path);
		await pick(/185 GREENWICH/);
		await pick(/1 TEST STREET/);
		if (path === '/') await expect(page.locator('.card')).toContainText('1 TEST STREET');
		else {
			await expect.poll(async () => page.url() + (await page.locator('.addr-search .result').innerText())).toMatch(/1.TEST.STREET/);
		}
		const url = page.url();
		const came = page.waitForResponse('**/lookup/bins-1.json');
		let_go();
		await came;
		await page.waitForTimeout(500);
		if (path === '/') await expect(page.locator('.card')).toContainText('1 TEST STREET');
		expect(page.url()).toBe(url);
		await page.unroute('**/lookup/bins-1.json');
	}
});
