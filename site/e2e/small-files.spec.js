// The small files (#170): each page loads only its own, and when one does not load the page says so and
// "Try again" brings it back.
import { existsSync, readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { districts, waitForMap } from './pages.js';

const M = JSON.parse(readFileSync('static/data/manifest.json', 'utf8'));
const d = districts().includes('bk-cd9') ? 'bk-cd9' : districts()[0];
const L = JSON.parse(readFileSync(`static/data/${d}/list.json`, 'utf8'));

test.beforeEach(({}, info) => test.skip(info.project.name !== 'desktop', 'the same on every size'));

/** Fail this file until the returned function is called. @param {import('@playwright/test').Page} page @param {string | RegExp} file */
async function broken(page, file) {
	await page.route(file, (r) => r.fulfill({ status: 503, body: '' }));
	return () => page.unroute(file);
}

test('the pipeline\'s working files are not in the published site', () => {
	for (const f of ['districts.geojson', 'address/index.json', `${d}/list.json`, `${d}/points.geojson`, `${d}/points-311.geojson`]) {
		assert(existsSync(`static/data/${f}`), f);
		expect(existsSync(`build/data/${f}`), f).toBe(false);
	}
	for (const f of ['manifest.json', 'no-location.json', `${d}/schools-worship.geojson`, `lookup/outline-${d}.json`]) expect(existsSync(`build/data/${f}`), f).toBe(true);
});
/** @param {boolean} ok @param {string} what */
function assert(ok, what) {
	if (!ok) throw new Error(`missing from the test data: ${what}`);
}

for (const [path, file] of [['/', '**/shapes.json'], ['/', '**/maplibre-gl.*.mjs'], [`/${d}/map/`, '**/dots.json'], [`/${d}/map/`, '**/c311.json'], [`/${d}/map/`, `**/outline-${d}.json`], [`/${d}/map/`, '**/maplibre-gl.*.mjs']])
	test(`${path} without ${file}: it says the map has not loaded, and Try again works`, async ({ page }) => {
		const fix = await broken(page, file);
		await page.goto(path === '/' ? '/?show=active' : `${path}#on=liquor_active,dining_out`);
		await expect(page.locator('.status')).toContainText('The map has not loaded. The List tab has the same', { timeout: 20_000 }); // after three polite tries
		const again = page.getByRole('button', { name: 'Try again' });
		await expect(again).toBeInViewport();
		await fix();
		await again.click();
		await waitForMap(page);
		await expect(page.locator('.status')).toContainText('Map loaded');
		await expect(again).toHaveCount(0);
		if (path === '/') await expect(page).toHaveURL(/show=active/);
		else {
			await expect(page.getByRole('checkbox', { name: 'Outdoor dining permits' })).toBeChecked();
			await expect(page.locator('.strip strong').first()).toHaveText(M.districts[d].counts.liquor_active.toLocaleString('en-US'));
		}
	});

test('a switch whose file does not load goes back off, says so, and works the second time', async ({ page }) => {
	await page.goto(`/${d}/map/`);
	await waitForMap(page);
	for (const [name, file] of [['Past licenses', '**/past.json'], ['Schools (K-12)', '**/schools-worship.geojson'], ['Liquor rings', '**/schools-worship.geojson']]) {
		const box = page.getByRole('checkbox', { name });
		if (await box.isChecked()) continue;
		const fix = await broken(page, file);
		await box.click();
		await expect(page.locator('.status')).toContainText('did not load');
		await expect(box).not.toBeChecked();
		await fix();
		await box.click();
		await expect(box).toBeChecked();
		await expect(page.locator('.status')).not.toContainText('did not load');
		if (name.startsWith('Schools')) break;
	}
});

test('the map card of an address that did not load has a way to try again', async ({ page }) => {
	const aid = L.liquor_active.find((/** @type {any} */ r) => r.aid && r.lon != null).aid;
	const fix = await broken(page, `**/address/${aid}.json`);
	await page.goto(`/${d}/map/#sel=${aid}`);
	await expect(page.locator('.panel')).toContainText('Could not load this address');
	await fix();
	await page.locator('.panel').getByRole('button', { name: 'Try again' }).click();
	await expect(page.getByRole('link', { name: 'Open the full address page' })).toBeVisible();
});

test('each tab of the List loads its own file only, shows every row, and can be tried again', async ({ page }) => {
	/** @type {string[]} */
	const asked = [];
	page.on('request', (r) => /\/list-|\/data\//.test(r.url()) && asked.push(r.url().replace(/.*\//, '')));
	await page.goto(`/${d}/`);
	await page.waitForLoadState('networkidle');
	expect(asked).toEqual([]);
	const rows = page.locator('#panel tbody tr');
	/** @type {[string, string, number][]} */
	const tabs = [
		['Cannabis', 'cannabis', L.cannabis_retail.length + L.cannabis_license.length],
		['Dining Out', 'dining', L.dining_out.length],
		['Street events', 'events', L.street_events.filter((/** @type {any} */ e) => !e.sport).length],
		['Health grades', 'health', L.restaurants.rows.length + L.restaurants.buckets.length],
		['Schools and worship', 'sw', L.schools_worship.rows.length]
	];
	for (const [name, part, n] of tabs) {
		const fix = await broken(page, `**/list-${part}.json`);
		await page.getByRole('tab', { name }).click();
		await expect(page.getByRole('alert')).toContainText('Could not load this tab: HTTP 503.');
		await fix();
		asked.length = 0;
		await page.getByRole('button', { name: 'Try again' }).click();
		await expect(page.getByRole('alert')).toHaveCount(0);
		if (n) await expect(rows.filter({ hasNotText: /^(None|No )/ })).toHaveCount(n);
		expect(asked).toEqual([`list-${part}.json`]);
	}
	await page.getByRole('tab', { name: '311 complaints' }).click();
	await expect(page.locator('#panel')).toContainText(`Most recent ${L.complaints_311.recent.length} complaints`);
	await page.getByRole('tab', { name: 'Liquor' }).click();
	await page.getByRole('checkbox', { name: 'Show inactive licenses' }).check();
	await expect(rows).toHaveCount(L.liquor_pending.length + L.liquor_active.length + L.liquor_inactive.length);
});
