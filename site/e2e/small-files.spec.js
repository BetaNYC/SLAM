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
		await expect(page.locator('.status')).toContainText('The map has not loaded. The List tab has the same');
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

test('a CSV has every row, or is not made at all', async ({ page }) => {
	/** Press the button and count the file's rows. @param {() => Promise<void>} press */
	const rowsOf = async (press) => {
		const [file] = await Promise.all([page.waitForEvent('download'), press()]);
		const text = readFileSync(/** @type {string} */ (await file.path()), 'utf8');
		return { name: file.suggestedFilename(), ids: new Set(text.trim().split(/\r?\n/).slice(1).map((line) => line.split(',').slice(0, 2).join())).size };
	};
	const button = page.getByRole('button', { name: 'Download CSV of this tab' });
	const alert = page.getByRole('alert').filter({ hasText: 'No file was made' });
	/** @type {string[]} */
	const files = [];
	page.on('download', (f) => files.push(f.suggestedFilename()));
	await page.goto(`/${d}/`);

	let fix = await broken(page, '**/list-health.json');
	await page.getByRole('tab', { name: 'Health grades' }).click();
	await button.click();
	await expect(alert).toContainText('its rows did not load: HTTP 503');
	expect(files).toEqual([]);
	await fix();
	expect(await rowsOf(() => alert.getByRole('button', { name: 'Try again' }).click())).toEqual({ name: `slam-${d}-health.csv`, ids: L.restaurants.rows.length });
	await expect(alert).toHaveCount(0);

	// Past licenses are asked for, but not here: not a file without them.
	const has = (/** @type {any[]} */ list) => new Set(list.map((r) => r.source + r.rid)).size;
	const all = [...L.liquor_pending, ...L.liquor_active, ...L.liquor_inactive];
	files.length = 0;
	fix = await broken(page, '**/list-past.json');
	await page.getByRole('tab', { name: 'Liquor' }).click();
	await page.getByRole('checkbox', { name: 'Show inactive licenses' }).check();
	await button.click();
	await expect(alert).toBeVisible();
	expect(files).toEqual([]);
	await fix();
	expect(await rowsOf(() => alert.getByRole('button', { name: 'Try again' }).click())).toEqual({ name: `slam-${d}-liquor.csv`, ids: has(all) });

	// A file that is only slow is waited for, also when another tab is opened meanwhile.
	await page.route('**/list-dining.json', async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); await r.continue(); });
	await page.getByRole('tab', { name: 'Dining Out' }).click();
	expect(await rowsOf(async () => { await button.click(); await page.getByRole('tab', { name: 'Liquor' }).click(); })).toEqual({ name: `slam-${d}-dining.csv`, ids: has(L.dining_out) });
});
