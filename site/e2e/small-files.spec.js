// The small files (#170): each page loads only its own, and when one does not load the page says so and
// "Try again" brings it back.
import { existsSync, readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { districts, waitForMap } from './pages.js';
import { resolvePick } from '../src/lib/addressSearch.js';
import { liveMapRecords, recordPoints } from '../src/lib/records.js';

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
	for (const f of ['districts.geojson', 'address/index.json']) {
		assert(existsSync(`static/data/${f}`), f);
		expect(existsSync(`build/data/${f}`), f).toBe(false);
	}
	for (const f of ['manifest.json', 'no-location.json', `${d}/schools-worship.geojson`, `lookup/outline-${d}.json`]) expect(existsSync(`build/data/${f}`), f).toBe(true);
});
// A page of 1.1 that is open, or in a browser's cache, when 2.0 goes live (#175).
test('release 1.1\'s file names are still there, with what 1.1 expects in them', () => {
	const read = (/** @type {string} */ f) => {
		const { build, ...file } = JSON.parse(readFileSync(`build/${f}`, 'utf8'));
		return file;
	};
	for (const s of districts()) for (const f of ['list.json', 'points.geojson', 'points-311.geojson']) expect(existsSync(`build/data/${s}/${f}`), `${s}/${f}`).toBe(true);
	expect(read(`data/${d}/list.json`)).toEqual(L);
	expect(read(`${d}/map-records.json`)).toEqual(liveMapRecords(L));
	expect(read(`${d}/map-inactive.json`)).toEqual(recordPoints(L, ['liquor_inactive']));
	expect(read('city-shapes.json').features.map((/** @type {any} */ f) => f.properties.slug).sort()).toEqual(districts().sort());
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

test('a CSV has every row, or cannot be had yet', async ({ page }) => {
	const button = page.getByRole('button', { name: 'Download CSV of this tab' });
	const again = page.getByRole('button', { name: 'Try again' });
	/** The file's name, and how many different records are in it. */
	const file = async () => {
		const [f] = await Promise.all([page.waitForEvent('download'), button.click()]);
		const text = readFileSync(/** @type {string} */ (await f.path()), 'utf8');
		return [f.suggestedFilename(), new Set(text.trim().split(/\r?\n/).slice(1).map((line) => line.split(',').slice(0, 2).join())).size];
	};
	const has = (/** @type {any[]} */ list) => new Set(list.map((r) => r.source + r.rid)).size;
	await page.goto(`/${d}/`);
	expect(await file()).toEqual([`slam-${d}-liquor.csv`, has([...L.liquor_pending, ...L.liquor_active])]);

	let fix = await broken(page, '**/list-health.json');
	await page.getByRole('tab', { name: 'Health grades' }).click();
	await expect(again).toBeVisible();
	await expect(button).toBeDisabled();
	await fix();
	await again.click();
	expect(await file()).toEqual([`slam-${d}-health.csv`, L.restaurants.rows.length]);

	// Past licenses are asked for, but not here: not a file without them.
	fix = await broken(page, '**/list-past.json');
	await page.getByRole('tab', { name: 'Liquor' }).click();
	await page.getByRole('checkbox', { name: 'Show inactive licenses' }).check();
	await expect(again).toBeVisible();
	await expect(button).toBeDisabled();
	await fix();
	await again.click();
	expect(await file()).toEqual([`slam-${d}-liquor.csv`, has([...L.liquor_pending, ...L.liquor_active, ...L.liquor_inactive])]);

	// And while a file is only slow.
	let let_go = () => {};
	const held = new Promise((ok) => (let_go = () => ok(null)));
	await page.route('**/list-dining.json', async (r) => { await held; await r.continue(); });
	await page.getByRole('tab', { name: 'Dining Out' }).click();
	await expect(button).toBeDisabled();
	let_go();
	expect(await file()).toEqual([`slam-${d}-dining.csv`, has(L.dining_out)]);
});

test('another district\'s list starts with no filter', async ({ page }) => {
	const other = districts().find((s) => s !== d && !M.districts[s].jia) ?? '';
	await page.goto(`/${d}/`);
	await page.getByRole('tab', { name: 'Health grades' }).click();
	await page.getByLabel('Show grade').selectOption({ index: 1 });
	await page.getByLabel('Filter this tab').fill('zzz');
	await page.locator('#area').selectOption(other);
	await page.waitForURL(`**/${other}/`);
	await expect(page.getByLabel('Filter this tab')).toHaveValue('');
	await page.getByRole('tab', { name: 'Health grades' }).click();
	await expect(page.getByLabel('Show grade')).toHaveValue('');
	await expect(page.locator('#panel table').nth(1).locator('tbody tr')).toHaveCount(M.districts[other].counts.restaurant_inspections);
});

const OLD = 'SLAM has new data, and not all of it has reached this page yet. Reload the page, or try again in a few minutes.';
/** The end of a file's address, however it is spelled (fresh() in siteData.js). @param {string} file like "/dots.json" */
const named = (file) => (/** @type {URL} */ url) => decodeURIComponent(url.pathname).endsWith(file);
/** Answer with this file as another night's build would have it. `copy`: only a server on the way has the old one, and
 * hands it out for its plain address, whatever the ?query. @param {import('@playwright/test').Page} page @param {string} file */
async function newer(page, file, copy = false) {
	await page.route(named(file), async (r) => {
		if (copy && new URL(r.request().url()).pathname.includes('%')) return r.continue(); // asked for past it (fresh())
		const response = await r.fetch(), text = await response.text();
		expect(text.slice(0, 40)).toMatch(/^(\{"build":|\[\["build",)"\w+"/); // every data file says which build it is from
		await r.fulfill({ response, body: text.replace(/^(\{"build":|\[\["build",)"\w+"/, '$1"tomorrow"') });
	});
}

test('a page left open past an update joins nothing of the new build, and says so', async ({ page }) => {
	const aid = L.liquor_active.find((/** @type {any} */ r) => r.aid && r.lon != null).aid;
	// The List: a tab, the past licenses, and the CSV.
	await page.goto(`/${d}/`);
	for (const part of ['health', 'past']) await newer(page, `/list-${part}.json`);
	await page.getByRole('tab', { name: 'Health grades' }).click();
	await expect(page.getByRole('alert')).toHaveText(OLD);
	await page.getByRole('tab', { name: 'Liquor' }).click();
	const rows = await page.locator('#panel tbody tr').count();
	await page.getByRole('checkbox', { name: 'Show inactive licenses' }).check();
	await expect(page.getByRole('alert')).toHaveText(OLD);
	await expect(page.getByRole('button', { name: 'Download CSV of this tab' })).toBeDisabled();
	expect(await page.locator('#panel tbody tr').count()).toBe(rows);
	await page.unrouteAll();
	await page.getByRole('button', { name: 'Reload the page' }).click();
	await expect(page.getByRole('alert')).toHaveCount(0);

	// The map: a switch, an address card, and the first files.
	await page.goto(`/${d}/map/`);
	await waitForMap(page);
	for (const file of ['/past.json', '/schools-worship.geojson']) await newer(page, file);
	for (const name of ['Past licenses', 'Schools']) {
		const box = page.locator('aside').getByRole('checkbox', { name }).first();
		await box.click();
		await expect(page.locator('.status')).toContainText(OLD);
		await expect(box).not.toBeChecked();
	}
	await page.unrouteAll();
	await newer(page, `/address/${aid}.json`);
	await page.goto('about:blank');
	await page.goto(`/${d}/map/#sel=${aid}`);
	await expect(page.locator('.panel')).toContainText(OLD);
	await page.goto(`/address/?id=${aid}`);
	await expect(page.getByRole('alert')).toContainText(OLD);
	for (const [path, file] of [['/', '/shapes.json'], [`/${d}/map/`, '/c311.json']]) {
		await newer(page, file);
		await page.goto('about:blank');
		await page.goto(path);
		await expect(page.locator('.status')).toContainText(OLD);
		await page.unrouteAll();
		await page.getByRole('button', { name: 'Try again' }).click();
		await waitForMap(page);
	}
});

test('an old copy on the way is asked for again, past it, and nobody notices', async ({ page }) => {
	const aid = L.liquor_active.find((/** @type {any} */ r) => r.aid && r.lon != null).aid;
	for (const file of ['/dots.json', '/shapes.json', '/list-health.json', `/address/${aid}.json`]) await newer(page, file, true);
	await page.goto(`/${d}/map/`);
	await waitForMap(page);
	await page.goto(`/${d}/`);
	await page.getByRole('tab', { name: 'Health grades' }).click();
	await expect(page.locator('#panel tbody tr')).toHaveCount(L.restaurants.rows.length + L.restaurants.buckets.length);
	await page.goto(`/address/?id=${aid}`);
	await expect(page.locator('main h1')).not.toHaveText('Address');
	await expect(page.getByRole('alert')).toHaveCount(0);
});

test('the list the search looks in: 1.1 can still read it, and one of another build is not used', async ({ page }) => {
	const file = `/data/lookup/points-${d}.json`, raw = JSON.parse(readFileSync(`build${file}`, 'utf8'));
	const [id, lon, lat] = JSON.parse(readFileSync(`static${file}`, 'utf8'))[0];
	// The same few lines are in 1.1, and it gives them the file as it is.
	expect(resolvePick({ label: '', lon, lat, bin: null }, { radius_m: 1, bins: {}, points: [raw].flat() })).toEqual({ kind: 'near', id, m: 0 });
	await page.route('https://geosearch.planninglabs.nyc/**', (r) => r.fulfill({ json: { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { label: '1 TEST ST, New York', addendum: {} } }] } }));
	const search = async () => {
		await page.goto('/glossary/');
		await page.waitForLoadState('networkidle');
		await page.getByRole('combobox', { name: 'Find an address' }).fill('1 test');
		await page.locator('#addr-search-list li').first().click();
	};
	await search();
	await page.waitForURL(`**/address/?id=${id}**`);
	await page.route(named(file), (r) => r.fulfill({ json: [['build', 'tomorrow'], ...raw.slice(1)] }));
	await search();
	await expect(page.getByText(OLD)).toBeVisible();
	expect(new URL(page.url()).pathname).toBe('/glossary/');
});

test('a file that does not say its build, as in release 1.1, is not used', async ({ page }) => {
	const aid = L.liquor_active.find((/** @type {any} */ r) => r.aid && r.lon != null).aid;
	await page.route(named(`/address/${aid}.json`), async (r) => {
		const response = await r.fetch();
		await r.fulfill({ response, body: (await response.text()).replace(/^\{"build":"\w+",/, '{') });
	});
	await page.goto(`/address/?id=${aid}`);
	await expect(page.getByRole('alert')).toContainText(OLD);
	await page.goto(`/${d}/map/#sel=${aid}`);
	await expect(page.locator('.panel')).toContainText(OLD);
});

test('a page whose own data is of another build loads again, whole', async ({ page }) => {
	const { version } = JSON.parse(readFileSync('build/_app/version.json', 'utf8'));
	const gone = L.liquor_active.find((/** @type {any} */ r) => r.name.length > 9 && /^[A-Z ]+$/.test(r.name)).name;
	for (const [path, there] of [[`/${d}/`, page.getByRole('cell', { name: gone }).first()], [`/${d}/map/`, page.locator('.status', { hasText: 'Map loaded' })]]) {
		await page.goto('/about/');
		await page.waitForLoadState('networkidle');
		await page.route(`**${path}__data.json*`, async (r) => {
			const response = await r.fetch(), text = await response.text();
			expect(text).toContain(`"${version}"`);
			await r.fulfill({ response, body: text.replaceAll(`"${version}"`, '"tomorrow"').replaceAll(gone, 'ANOTHER NIGHT') });
		});
		await page.evaluate((to) => {
			/** @type {any} */ (window).before = true;
			new MutationObserver(() => document.body.textContent?.includes('ANOTHER NIGHT') && sessionStorage.setItem('mixed', 'yes')).observe(document.body, { subtree: true, childList: true });
			document.querySelector('main')?.prepend(Object.assign(document.createElement('a'), { href: to, textContent: 'go', id: 'go' }));
		}, /** @type {string} */ (path));
		await page.locator('#go').click();
		await expect(/** @type {import('@playwright/test').Locator} */ (there)).toBeVisible({ timeout: 20_000 });
		expect(new URL(page.url()).pathname).toBe(path);
		expect(await page.evaluate(() => [/** @type {any} */ (window).before, sessionStorage.getItem('mixed')])).toEqual([undefined, null]);
	}
});

test('a district opened from a page of an older build has nothing of that page\'s data', async ({ page }) => {
	await page.goto('/about/');
	await page.waitForLoadState('networkidle');
	const when = page.locator(`time[datetime="${M.data_fetched}"]`);
	await expect(when.first()).toBeAttached();
	await page.route(`**/${d}/__data.json*`, async (r) => {
		const response = await r.fetch();
		await r.fulfill({ response, body: (await response.text()).replaceAll(M.data_fetched, '2031-01-02T05:00:11+00:00') });
	});
	await page.evaluate((path) => document.querySelector('main')?.prepend(Object.assign(document.createElement('a'), { href: path, textContent: 'go', id: 'go' })), `/${d}/`);
	await page.locator('#go').click();
	await expect(page.getByRole('tab', { name: 'Liquor' })).toBeVisible();
	await expect(page.locator('time[datetime^="2031"]').first()).toBeAttached();
	await expect(when).toHaveCount(0);
});

test('one map file that does not load turns off its own switches only', async ({ page }) => {
	await page.goto(`/${d}/map/`);
	await waitForMap(page);
	const box = (/** @type {string} */ name) => page.locator('aside').getByRole('checkbox', { name }).first();
	const fix = await broken(page, '**/schools-worship.geojson');
	let let_go = () => {};
	const held = new Promise((ok) => (let_go = () => ok(null)));
	await page.route('**/past.json', async (r) => { await held; await r.continue(); });
	await box('Past licenses').click();
	await box('Schools').click();
	await expect(page.locator('.status')).toContainText('did not load');
	await expect(box('Schools')).not.toBeChecked();
	await expect(box('Past licenses')).toBeChecked();
	let_go();
	await expect.poll(() => page.evaluate(() => location.hash)).toContain('liquor_inactive');
	await fix();
	await box('Schools').click();
	await expect(box('Schools')).toBeChecked();
	await expect(box('Past licenses')).toBeChecked();
});
