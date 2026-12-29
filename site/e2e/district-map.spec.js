// A district's full-screen map (#141, #142): the numbers, the switches, the cards, the links old and new, the
// report form (its endpoint is mocked, so nothing reaches beta.nyc), the keyboard, axe, and every screen size.
import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';
import { busiestAddress, districts, smallStreets, waitForMap } from './pages.js';
import { CALLS, pack, unpack } from '../src/lib/dotFile.js';
import { C311_GROUPS } from '../src/lib/format.js';
import { MONTHS, dayName, monthName, monthsBetween } from '../src/lib/months.js';

const M = JSON.parse(readFileSync('static/data/manifest.json', 'utf8'));
const d = districts().includes('bk-cd9') ? 'bk-cd9' : districts()[0];
const ENDPOINT = 'https://www.beta.nyc/wp-json/betanyc-data/v1/report';
const SIZES = [[377, 580], [466, 678], [669, 820], [820, 1180], [951, 537], [844, 390], [390, 844], [1440, 900]];
const fmt = (/** @type {number} */ n) => n.toLocaleString('en-US');

test.beforeEach(({}, info) => test.skip(info.project.name !== 'desktop', 'sets its own sizes'));

/** @param {import('@playwright/test').Browser} browser @param {string} path @param {number[]} [size]
 * @param {(context: import('@playwright/test').BrowserContext) => Promise<void>} [before] */
async function open(browser, path, [width, height] = [1440, 900], before) {
	const touch = width < 1000;
	const context = await browser.newContext({ viewport: { width, height }, screen: { width, height }, hasTouch: touch, isMobile: touch, reducedMotion: 'reduce' });
	await before?.(context);
	const page = await context.newPage();
	await page.goto(path);
	await waitForMap(page);
	return { page, context };
}
/** @param {import('@playwright/test').Page} page */
const axe = async (page) => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`);
/** @param {import('@playwright/test').Page} page @param {string} name */
const box = (page, name) => page.getByRole('checkbox', { name });
const hash = (/** @type {import('@playwright/test').Page} */ page) => page.evaluate(() => location.hash);
/** The most complaints at one spot. @param {import('@playwright/test').Page} page */
const tallest = async (page) => {
	/** @type {Record<string, number>} */
	const n = {};
	for (const f of JSON.parse(readFileSync(`static/data/${new URL(page.url()).pathname.split('/')[1]}/points-311.geojson`, 'utf8')).features) n[f.geometry.coordinates] = (n[f.geometry.coordinates] ?? 0) + 1;
	return Math.max(...Object.values(n));
};
/** Tap the map where this spot is. @param {import('@playwright/test').Page} page */
const middle = async (page) => {
	const r = /** @type {any} */ (await page.locator('.map').boundingBox());
	await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
};

for (const s of [d, 'mn-cd2', 'qn-cd4', 'qn-jia483', 'bk-jia356'].filter((x) => x in M.districts))
	test(`district map: ${s}'s numbers are the district's own`, async ({ browser }) => {
		const c = M.districts[s].counts;
		const { page, context } = await open(browser, `/${s}/map/`);
		const strip = page.locator('.strip');
		await expect(strip.locator('b').first()).toHaveText(fmt(c.complaints_311));
		await expect(strip.locator('strong').nth(0)).toHaveText(fmt(c.liquor_active));
		await expect(strip.locator('strong').nth(1)).toHaveText(fmt(c.liquor_pending));
		for (const [name, n] of [['Active licenses', c.liquor_active], ['Pending applications', c.liquor_pending], ['Past licenses', c.liquor_inactive], ['Registered retail dealers', c.cannabis_retail], ['Licenses, issued', c.cannabis_license], ['Outdoor dining permits', c.dining_out], ['Schools (K-12)', c.schools], ['Houses of worship', c.worship], ['Other religious', c.religious]])
			await expect(page.locator('.k', { hasText: String(name) }).locator('b')).toHaveText(fmt(Number(n)));
		const kinds = await page.locator('fieldset[data-group="311"] .k b').allInnerTexts();
		expect(kinds.reduce((x, y) => x + Number(y.replaceAll(',', '')), 0)).toBe(c.complaints_311);
		await context.close();
	});

test('district map: opens with only liquor and 311 on, and a switch is in the link and comes back', async ({ browser }) => {
	const { page, context } = await open(browser, `/${d}/map/`);
	const on = () => page.locator('aside input:checked').evaluateAll((l) => l.map((e) => e.closest('label')?.querySelector('span')?.textContent));
	expect(await on()).toEqual(['Active licenses', 'Pending applications', 'Noise (commercial)', 'Drinking', 'Outdoor dining', 'Other (health, smoking and more)']);
	await box(page, 'Liquor rings').check();
	await expect(box(page, 'Schools (K-12)')).toBeChecked(); // a ring brings its places
	await box(page, 'Noise (commercial)').uncheck();
	expect(await hash(page)).toContain('on=liquor_active,liquor_pending,drinking,dining,other,school,worship,rings_liquor');
	await page.reload();
	await waitForMap(page);
	await expect(box(page, 'Liquor rings')).toBeChecked();
	await expect(box(page, 'Noise (commercial)')).not.toBeChecked();
	await box(page, 'Schools (K-12)').uncheck();
	await box(page, 'Houses of worship').uncheck();
	await expect(box(page, 'Liquor rings')).not.toBeChecked(); // and they leave together
	await page.getByRole('button', { name: 'Reset to default' }).click();
	expect((await on()).length).toBe(6);
	expect(await page.evaluate(() => localStorage.getItem('slam.map.v1'))).toBe(null);
	await context.close();
});

/** Pick a year, then a month. @param {import('@playwright/test').Page} page @param {'Start' | 'End'} end @param {string} year @param {string} month */
async function pick(page, end, year, month) {
	await page.getByLabel(`${end} Year`).selectOption(year);
	await page.getByLabel(`${end} Month`).selectOption(month);
}
/** What the four menus say. @param {import('@playwright/test').Page} page */
const picked = (page) => page.locator('.dates select').evaluateAll((l) => l.map((e) => /** @type {HTMLSelectElement} */ (e).selectedOptions[0].text));

test('district map: dates are a year, then a month, as on BoardStat; the other end follows; an older link still opens (#180)', async ({ browser }) => {
	const { page, context } = await open(browser, `/${d}/map/#on=c311&from=2023-03&to=2024-05`);
	expect(await page.locator('.dates label').evaluateAll((l) => l.map((e) => e.firstChild?.textContent))).toEqual(['Start Year', 'Start Month', 'End Year', 'End Month']);
	expect(await picked(page)).toEqual(['2023', 'March', '2024', 'May']);
	const said = page.locator('.dates [role=status]');
	await page.getByLabel('Start Year').selectOption('2025');
	expect(await picked(page)).toEqual(['2025', 'March', '2025', 'March']);
	await expect(said).toHaveText('End moved to Mar 2025 too, because Start cannot be after End.');
	expect(await hash(page)).toContain('from=2025-03&to=2025-03');
	await page.getByRole('button', { name: 'Reset to default' }).click();
	await expect(said).toHaveText('');
	// The same month, picked on the bars: nothing was moved, so the old message stays away.
	const r = /** @type {any} */ (await page.locator('.bars').boundingBox());
	const at = (2025 - 2022) * 12 + 2;
	await page.mouse.click(r.x + ((at + 0.5) * r.width) / (await page.locator('.bars i').count()), r.y + 20);
	expect(await picked(page)).toEqual(['2025', 'March', '2025', 'March']);
	await expect(said).toHaveText('');
	await context.close();
});

test('district map: going back with Shift+Tab, no date menu hides under the panel\'s heading (#180)', async ({ browser }) => {
	for (const size of [[360, 740], [1366, 768]]) {
		const { page, context } = await open(browser, `/${d}/map/`, size);
		if (await page.getByRole('button', { name: 'Map options', exact: true }).count()) await page.getByRole('button', { name: 'Map options', exact: true }).click();
		await page.getByRole('button', { name: 'Reset to default' }).focus();
		for (let i = 0; i < 60 && !(await page.evaluate(() => document.activeElement?.id === 'start-year')); i++) {
			await page.keyboard.press('Shift+Tab');
			const gap = await page.evaluate(() => /** @type {any} */ (document.activeElement).getBoundingClientRect().top - /** @type {any} */ (document.querySelector('aside .top')).getBoundingClientRect().bottom);
			expect(gap).toBeGreaterThanOrEqual(0);
		}
		await expect(page.locator('#start-year')).toBeFocused();
		await context.close();
	}
});

test('district map: dates change 311 only, by menu and by dragging the bars', async ({ browser }) => {
	const { page, context } = await open(browser, `/${d}/map/`);
	const calls = JSON.parse(readFileSync(`static/data/${d}/points-311.geojson`, 'utf8')).features;
	const n = calls.filter((/** @type {any} */ f) => f.properties.d >= '2023-01' && f.properties.d < '2024-01').length;
	await pick(page, 'Start', '2023', 'January');
	await pick(page, 'End', '2023', 'December');
	await expect(page.locator('.strip b').first()).toHaveText(fmt(n));
	await expect(page.locator('.strip strong').first()).toHaveText(fmt(M.districts[d].counts.liquor_active));
	expect(await hash(page)).toContain('from=2023-01&to=2023-12');
	await page.reload();
	await waitForMap(page);
	await expect(page.locator('.strip b').first()).toHaveText(fmt(n));
	const r = /** @type {any} */ (await page.locator('.bars').boundingBox());
	await page.mouse.move(r.x + 2, r.y + 20);
	await page.mouse.down();
	await page.mouse.move(r.x + r.width - 2, r.y + 20, { steps: 4 });
	await page.mouse.up();
	await expect(page.locator('.strip b').first()).toHaveText(fmt(calls.length));
	await context.close();
});

// Around New Year (#170): the City has not posted the new year yet, its first day, and some weeks of it.
for (const [through, calls] of /** @type {[string, number][]} */ ([['2026-12-31', 0], ['2027-01-01', 3], ['2027-02-09', 40]]))
	test(`district map and address: 311 through ${through}`, async ({ browser }) => {
		const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
		const page = await context.newPage();
		await page.clock.setFixedTime('2027-01-03T12:00:00-05:00');
		/** Every page and file says the data goes through that day. @param {string} t */
		const then = (t) => t.replaceAll(M.complaints_311.through, through).replaceAll(dayName(M.complaints_311.through), dayName(through));
		await page.route((u) => /\/(map\/|address\/)$/.test(u.pathname), async (r) => r.fulfill({ contentType: 'text/html', body: then(await (await r.fetch()).text()) }));
		const old = unpack(JSON.parse(readFileSync(`build/${d}/c311.json`, 'utf8')), CALLS).filter((f) => f.properties.d < '2027');
		const now = [...old, ...old.slice(0, calls).map((f, i) => ({ ...f, properties: { ...f.properties, d: i % 2 ? through : '2027-01-01' } }))];
		await page.route(`**/${d}/c311.json`, async (r) => r.fulfill({ json: { ...(await (await r.fetch()).json()), ...pack(now, CALLS) } }));
		await page.goto(`/${d}/map/`);
		await waitForMap(page);
		const months = monthsBetween(M.complaints_311.start, through).map(monthName);
		const inMenus = [...new Set(months.map((m) => m.slice(-4)))].reverse();
		for (const w of ['Start', 'End']) {
			expect(await page.getByLabel(`${w} Year`).locator('option').allInnerTexts()).toEqual(inMenus); // no 2027 until there is data for it
			expect(await page.getByLabel(`${w} Month`).locator('option').count()).toBe(12);
		}
		expect(await picked(page)).toEqual(['2022', 'January', through.slice(0, 4), MONTHS[+through.slice(5, 7) - 1]]);
		// The months the City has not posted cannot be picked.
		expect(await page.getByLabel('End Month').locator('option:not([disabled])').count()).toBe(+through.slice(5, 7));
		await expect(page.locator('.bars i')).toHaveCount(months.length);
		await expect(page.locator('.strip b').first()).toHaveText(fmt(now.length));
		// The newest year's name is wider than its first bars, and the key is right beside it.
		const name = /** @type {any} */ (await page.locator('.years span').last().boundingBox());
		const key = /** @type {any} */ (await page.locator('.strip ul').boundingBox());
		expect(name.x + name.width).toBeLessThan(key.x);
		if (calls) {
			// From June, straight to the new year: it has no June yet, so the menus say what they did instead.
			await pick(page, 'Start', '2026', 'June');
			await page.getByLabel('Start Year').selectOption('2027');
			await expect(page.locator('.dates [role=status]')).toHaveText(`There is no data for Jun 2027, so Start is now ${months.at(-1)}.`);
			expect(await picked(page)).toEqual(['2027', MONTHS[+through.slice(5, 7) - 1], '2027', MONTHS[+through.slice(5, 7) - 1]]);
			await pick(page, 'Start', '2026', 'December');
			await expect(page.locator('.dates [role=status]')).toHaveText('');
			await expect(page.locator('.strip b').first()).toHaveText(fmt(now.filter((f) => f.properties.d >= '2026-12').length));
			// The end put back to the newest month by the menus: Reset changes no date, and still clears the message.
			await page.getByRole('button', { name: 'Reset to default' }).click();
			await pick(page, 'End', '2026', 'June');
			await page.getByLabel('End Year').selectOption('2027');
			await expect(page.locator('.dates [role=status]')).toHaveText(`There is no data for Jun 2027, so End is now ${months.at(-1)}.`);
			await page.getByRole('button', { name: 'Reset to default' }).click();
			await expect(page.locator('.dates [role=status]')).toHaveText('');
		}
		await expect(page.locator('body')).not.toContainText(/NaN|undefined|Invalid/);

		const id = busiestAddress();
		const a = JSON.parse(readFileSync(`static/data/address/${id}.json`, 'utf8'));
		const years = [...new Set(months.map((m) => Number(m.slice(-4))))];
		const row = { type: 'Noise - Commercial', by_year: Object.fromEntries(years.map((y) => [y, y === 2027 ? calls : 1])), total: 5 + calls };
		await page.route(`**/address/${id}.json`, async (r) => r.fulfill({ json: { ...(await (await r.fetch()).json()), c311: { ...a.c311, years, through, by_type_year: [row] } } }));
		await page.goto(`/address/?id=${id}`);
		const table = page.locator('table', { hasText: 'by type and year' });
		await table.waitFor();
		expect((await table.locator('thead th').allInnerTexts()).map((t) => t.replace(/\s+/g, ' '))).toEqual(['Complaint type', ...years.slice(0, -1).map(String), `${years.at(-1)} to date (through ${through})`, 'Total']);
		expect(await table.locator('tbody td').allInnerTexts()).toEqual([...years.map((y) => String(row.by_year[y])), String(row.total)]);
		await context.close();
	});

test('district map: an old link opens the same place, layers and address', async ({ browser }) => {
	const id = busiestAddress();
	const a = JSON.parse(readFileSync(`static/data/address/${id}.json`, 'utf8'));
	const { page, context } = await open(browser, `/${a.district}/map/#v=17.00/${a.lat.toFixed(5)}/${a.lon.toFixed(5)}&pitch=30&on=dining_out,c311,sw,rings_cannabis&c311=stacks&sel=${id}`);
	await expect(page.locator('.panel h2')).toHaveText(a.street);
	await expect(page.locator('.panel h2')).toBeFocused();
	await expect(page.getByRole('link', { name: 'Open the full address page' })).toHaveAttribute('href', new RegExp(id));
	for (const n of ['Outdoor dining permits', 'Other religious property', 'Cannabis rings', 'Drinking']) await expect(box(page, n)).toBeChecked();
	await expect(box(page, 'Active licenses')).not.toBeChecked();
	const h = await hash(page);
	expect(h).toContain(`v=17.00/${a.lat.toFixed(5)}/${a.lon.toFixed(5)}&pitch=30`);
	expect(h).toContain(`sel=${id}`);
	await page.getByRole('button', { name: 'Close details' }).click();
	await expect(page.locator('.card')).toHaveCount(0);
	expect(await hash(page)).not.toContain('sel=');
	await context.close();
});

test('district map: the old test map opens the new one, with what was after the #', async ({ page }) => {
	test.skip(d !== 'bk-cd9', 'no Brooklyn CD 9 in this build');
	await page.goto('/bk-cd9/map2/#on=dining_out');
	await page.waitForURL(/\/bk-cd9\/map\/#/);
	await waitForMap(page);
	await expect(box(page, 'Outdoor dining permits')).toBeChecked();
	await expect(box(page, 'Active licenses')).not.toBeChecked();
});

test('district map: tapping a license, a school and another district each open a card', async ({ browser }) => {
	const L = JSON.parse(readFileSync(`static/data/${d}/list.json`, 'utf8'));
	const lic = L.liquor_active.find((/** @type {any} */ r) => r.lon != null && r.aid);
	const { page, context } = await open(browser, `/${d}/map/#v=18.50/${lic.plat ?? lic.lat}/${lic.plon ?? lic.lon}&on=liquor_active`);
	await page.waitForTimeout(500);
	await middle(page);
	await expect(page.locator('.sel-note').first()).toContainText('Liquor license (active)');
	await expect(page.locator('.sel-note').first()).toContainText('Expires');
	expect(await hash(page)).toMatch(/sel=/);
	await page.keyboard.press('Escape');
	await expect(page.locator('.card')).toHaveCount(0);
	const sw = JSON.parse(readFileSync(`static/data/${d}/schools-worship.geojson`, 'utf8')).features.find((/** @type {any} */ f) => f.properties.k === 'school');
	const [x, y] = sw.geometry.coordinates;
	await page.goto('about:blank'); // the map reloads itself for a new #
	await page.goto(`/${d}/map/#v=18.50/${y}/${x}&on=school`);
	await waitForMap(page);
	await page.waitForTimeout(500);
	await middle(page);
	await expect(page.locator('.panel')).toContainText('Distance rings (approximate)');
	expect(await hash(page)).toContain('pick=sw/');
	await page.reload();
	await waitForMap(page);
	await expect(page.locator('.panel')).toContainText('Distance rings (approximate)');
	await context.close();
});

test('district map: an open 311 spot follows the dates, and its link opens the same spot', async ({ browser }) => {
	const calls = JSON.parse(readFileSync(`static/data/${d}/points-311.geojson`, 'utf8')).features;
	/** @type {Record<string, any[]>} */
	const spots = {};
	for (const f of calls) (spots[f.geometry.coordinates.join()] ??= []).push(f);
	const [at, here] = Object.entries(spots).sort((a, b) => b[1].length - a[1].length)[0];
	const [lon, lat] = at.split(',');
	const n = here.filter((f) => f.properties.d >= '2025-01').length;
	const { page, context } = await open(browser, `/${d}/map/#v=18.50/${lat}/${lon}&on=c311`);
	await page.waitForTimeout(500);
	await middle(page);
	await expect(page.locator('.panel')).toContainText(`${fmt(here.length)} 311 complaint`);
	await page.getByLabel('Start Year').focus();
	await page.getByLabel('Start Year').selectOption('2025');
	await expect(page.getByLabel('Start Year')).toBeFocused(); // the card changes without taking the keyboard
	await expect(page.locator('.panel')).toContainText(`${fmt(n)} 311 complaint`);
	await page.locator('#dots').selectOption('dots');
	expect(await hash(page)).toContain('pick=c311/');
	await page.reload();
	await waitForMap(page);
	await expect(page.locator('.panel')).toContainText(`${fmt(n)} 311 complaint`);
	await page.locator('#dots').selectOption('sized');
	expect(await hash(page)).toContain('c311=sized');
	for (const k of ['Noise (commercial)', 'Drinking', 'Outdoor dining', 'Other (health, smoking and more)']) await page.locator('fieldset[data-group="311"]').getByRole('checkbox', { name: k }).uncheck();
	await expect(page.locator('.panel')).toContainText('0 311 complaints');
	await context.close();
});

test('district map: schools that share a spot can each be opened, and a link opens the same one', async ({ browser }) => {
	const list = JSON.parse(readFileSync(`static/data/${d}/schools-worship.geojson`, 'utf8')).features.filter((/** @type {any} */ f) => f.properties.k === 'school');
	const at = list.map((/** @type {any} */ f) => f.geometry.coordinates.join());
	const spot = at.find((/** @type {string} */ c, /** @type {number} */ i) => at.indexOf(c) !== i);
	test.skip(!spot, 'no shared school spot in this build');
	const names = list.filter((/** @type {any} */ f) => f.geometry.coordinates.join() === spot).length;
	const [x, y] = spot.split(',');
	// Zoomed out, where the map's own coordinates are a meter or more off.
	const { page, context } = await open(browser, `/${d}/map/#v=12.00/${y}/${x}&on=school`);
	await page.goto(`/${d}/map/#v=18.50/${y}/${x}&on=school`); // a link in the same tab starts the map over
	await page.waitForFunction(() => location.hash.includes('v=18.50') && location.hash.includes('c311='));
	await waitForMap(page);
	await page.waitForTimeout(500);
	await middle(page);
	const mates = page.locator('.mates button');
	await expect(mates).toHaveCount(names - 1);
	const want = await mates.last().innerText();
	await mates.last().click();
	await expect(page.locator('.panel h2')).toHaveText(want);
	await expect(page.locator('.panel h2')).toBeFocused();
	await page.reload();
	await waitForMap(page);
	await expect(page.locator('.panel h2')).toHaveText(want);
	await context.close();
});

test('Escape in an empty search box closes what the box is in, on both maps', async ({ browser }) => {
	for (const path of ['/', `/${d}/map/`]) {
		const { page, context } = await open(browser, path, [390, 844]);
		if (path !== '/') await page.getByRole('button', { name: 'Find an address or neighborhood' }).click();
		await page.locator('#addr-search-input').fill('x');
		await page.keyboard.press('Escape');
		await expect(page.locator('#addr-search-input')).toHaveValue('');
		await page.keyboard.press('Escape');
		await expect(page.locator('.float')).toHaveCount(0);
		await expect(page.getByRole('button', { name: 'Find an address or neighborhood' })).toBeFocused();
		await context.close();
	}
});

test('district map: a searched address keeps its words, with or without a page nearby', async ({ browser }) => {
	const id = busiestAddress();
	const a = JSON.parse(readFileSync(`static/data/address/${id}.json`, 'utf8'));
	const at = `pick=at/${a.lat.toFixed(6)}/${a.lon.toFixed(6)}&q=1%20Test%20St`;
	const { page, context } = await open(browser, `/${a.district}/map/#sel=${id}&${at}&m=29`);
	await expect(page.locator('.panel')).toContainText('You searched for 1 Test St.');
	await expect(page.getByRole('link', { name: 'Open the full address page' })).toHaveAttribute('href', /m=29/);
	await page.goto('about:blank');
	await page.goto(`/${a.district}/map/#${at}`);
	await waitForMap(page);
	await page.reload();
	await waitForMap(page);
	await expect(page.locator('.panel h2')).toHaveText('1 Test St');
	await context.close();
});

test('district map: tapping a neighbor offers its own map', async ({ browser }) => {
	const { page, context } = await open(browser, `/${d}/map/`);
	const L = JSON.parse(readFileSync(`static/data/lookup/outline-${d}.json`, 'utf8')).geometry.coordinates.flat(2);
	const [west, south] = [Math.min(...L.map((/** @type {number[]} */ c) => c[0])), Math.min(...L.map((/** @type {number[]} */ c) => c[1]))];
	await page.goto('about:blank'); // the map reloads itself for a new #
	await page.goto(`/${d}/map/#v=15/${south - 0.006}/${west + 0.03}`);
	await waitForMap(page);
	// The neighbors come after the last street, which takes a while on a busy machine.
	await expect.poll(async () => (await middle(page), page.locator('.card h2').count()), { timeout: 20_000 }).toBe(1);
	await expect(page.locator('.card')).toContainText('This map is only');
	await expect(page.locator('.card h2')).toBeFocused();
	const name = await page.locator('.card h2').innerText();
	await page.getByRole('button', { name: `Open ${name}'s map` }).click();
	await expect(page.locator('#area option:checked')).toHaveText(name);
	await context.close();
});

/** The hosts a page asks. @param {import('@playwright/test').BrowserContext} context */
const hostsOf = (context) => {
	/** @type {Set<string>} */
	const hosts = new Set();
	context.on('request', (r) => hosts.add(new URL(r.url()).host));
	return hosts;
};
const SAYS = { gray: 'Street map: Protomaps, from OpenStreetMap data.', fallback: 'OpenFreeMap (OpenStreetMap data) instead', plain: 'The street map could not load. The rest of the map still works.' };

for (const path of ['/', `/${d}/map/`])
	test(`street map (#178): ${path} draws BetaNYC's own, names OpenStreetMap and Protomaps, and asks nobody else for one`, async ({ browser }) => {
		/** @type {Set<string>} */
		let hosts = new Set();
		const { page, context } = await open(browser, path, undefined, async (c) => ((hosts = hostsOf(c)), smallStreets(c)));
		await expect(page.locator('.maplibregl-ctrl-attrib')).toHaveText('Protomaps © OpenStreetMap');
		await page.locator('aside .about summary').click();
		await expect(page.locator('.about')).toContainText(SAYS.gray);
		expect([...hosts].filter((h) => /arcgis|esri|openfreemap|nyc\.gov/.test(h))).toEqual([]);
		await context.close();
	});

for (const [what, broken] of /** @type {[string, (name: string) => boolean][]} */ ([
	['file is', (n) => n.endsWith('.pmtiles')],
	['letters are', (n) => n.endsWith('.pbf')],
	['icons are', (n) => n.startsWith('sprites/')]
]))
	test(`street map: if its ${what} missing from the start, the backup is drawn`, async ({ browser }) => {
		const { page, context } = await open(browser, `/${d}/map/`, undefined, (c) => smallStreets(c, broken));
		await page.locator('aside .about summary').click();
		await expect(page.locator('.about')).toContainText(SAYS.fallback);
		await expect(page.locator('.maplibregl-ctrl-attrib')).toContainText('OpenFreeMap');
		await context.close();
	});

for (const backup of [true, false])
	test(`district map: if the street map fails halfway, ${backup ? 'the backup' : 'a plain ground'} takes over and nothing of ours is lost`, async ({ browser }) => {
		let down = false;
		const { page, context } = await open(browser, `/${d}/map/`, undefined, (c) => smallStreets(c, () => down));
		if (!backup) await context.route('**://tiles.openfreemap.org/**', (r) => r.abort());
		/** @type {string[]} */
		const errors = [];
		page.on('pageerror', (e) => errors.push(e.message));
		await page.getByRole('button', { name: '3D' }).click();
		down = true;
		// Somewhere it has not drawn yet.
		for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Zoom out' }).click();
		await page.locator('aside .about summary').click();
		await expect(page.locator('.about')).toContainText(backup ? SAYS.fallback : SAYS.plain);
		await page.waitForLoadState('networkidle');
		await page.getByRole('button', { name: 'See big disks' }).click();
		await page.getByRole('button', { name: 'See whole towers' }).click();
		await expect(page.locator('.tag').first()).toBeVisible(); // the columns are drawn again
		expect(errors).toEqual([]);
		await context.close();
	});

for (const path of ['/', `/${d}/map/`])
	test(`street map: with none at all, ${path} still works on a plain ground`, async ({ browser }) => {
		const { page, context } = await open(browser, path, undefined, async (c) => {
			await smallStreets(c, () => true);
			await c.route('**://tiles.openfreemap.org/**', (r) => r.abort());
		});
		await expect(page.getByRole('status').first()).toContainText('Map loaded');
		await page.locator('aside .about summary').click();
		await expect(page.locator('.about')).toContainText(SAYS.plain);
		// Our own layers are there: a tap finds a district (Queens 5, in the middle of the city), 3D stands the columns up.
		if (path === '/') await page.locator('.map').click({ position: { x: 673, y: 371 } });
		else await page.getByRole('button', { name: '3D' }).click();
		await expect(page.locator(path === '/' ? '.card h2' : '.tag').first()).toBeVisible();
		await context.close();
	});

test('district map: 3D opens with whole towers, then big disks, and back', async ({ browser }) => {
	const { page, context } = await open(browser, `/${d}/map/`);
	const tilt = page.getByRole('button', { name: '3D' });
	await tilt.click();
	await expect(tilt).toHaveAttribute('aria-pressed', 'true');
	await expect(page.locator('.strip')).toContainText('One disk is one complaint');
	await expect(page.locator('.strip')).toContainText('Disks are squeezed so the tallest column fits.');
	await expect(page.locator('.tag').first()).toBeVisible();
	await expect.poll(() => hash(page)).toContain('whole=1');
	expect(await hash(page)).toContain('pitch=55');
	const most = fmt(await tallest(page));
	await expect(page.locator('.tag', { hasText: new RegExp(`^${most}$`) })).toBeVisible(); // its top is on the map
	await page.getByRole('button', { name: 'See big disks' }).click();
	await expect(page.locator('.strip')).toContainText('↑ means the column goes on past the screen.');
	await expect(page.locator('.tag', { hasText: `${most} ↑` })).toBeVisible();
	await expect.poll(() => hash(page)).not.toContain('whole');
	await page.getByRole('button', { name: 'See whole towers' }).click();
	await expect(page.locator('.tag', { hasText: new RegExp(`^${most}$`) })).toBeVisible();
	await expect.poll(() => hash(page)).toContain('whole=1');
	expect(await axe(page)).toEqual([]);
	await page.locator('.tag').first().click();
	await expect(page.locator('.card')).toBeVisible();
	await tilt.click();
	await expect(tilt).toHaveAttribute('aria-pressed', 'false');
	await expect(page.locator('.tag')).toHaveCount(0);
	await context.close();
	// On a phone, no number stays under the open options, where only the keyboard would find it.
	const phone = await open(browser, `/${d}/map/#pitch=55&whole=1&v=15.00/40.66200/-73.95200`, [390, 844]);
	const tags = () => phone.page.locator('.tag').evaluateAll((all) => all.map((e) => e.getBoundingClientRect().bottom));
	await expect.poll(async () => (await tags()).some((y) => y > 500)).toBe(true);
	await phone.page.getByRole('button', { name: 'Map options' }).tap();
	const top = (await phone.page.locator('aside').boundingBox())?.y ?? 0;
	await expect.poll(async () => (await tags()).filter((y) => y > top + 8)).toEqual([]);
	await phone.context.close();
});

test('district map: a 3D link opens with the disks it was shared with, from before and from now', async ({ browser }) => {
	const at = 'v=15.00/40.66200/-73.95200';
	const BIG = 'See big disks', WHOLE = 'See whole towers';
	/** What the button offers on a link. @param {string} link @param {string} says */
	const opens = async (link, says) => {
		const { page, context } = await open(browser, `/${d}/map/#${link}`);
		if (!link.includes('pitch')) await page.getByRole('button', { name: '3D' }).click();
		await expect(page.locator('#tower'), link).toHaveText(says);
		await expect(page.locator('.strip')).toContainText(says === BIG ? 'Disks are squeezed' : '↑ means');
		return { page, context };
	};
	// From before: 1.1 wrote whole=1 for the whole tower, and nothing for big disks. The view is the one that was shared.
	for (const [link, says] of [[`${at}&pitch=55&bearing=-20&whole=1`, BIG], [`${at}&pitch=55&bearing=-20&on=c311&c311=sized`, WHOLE], [`${at}&pitch=30&c311=stacks`, WHOLE]]) {
		const { page, context } = await opens(link, says);
		expect(await hash(page)).toContain(at);
		await context.close();
	}
	// From now: a flat link opens 3D with whole towers, and what is in the link after each press opens the same again.
	const { page, context } = await opens(at, BIG);
	await expect.poll(() => hash(page)).toContain('whole=1');
	const whole = (await hash(page)).slice(1);
	await page.locator('#tower').click();
	await expect.poll(() => hash(page)).not.toContain('whole');
	const big = (await hash(page)).slice(1);
	expect(big).toContain('pitch=55');
	await context.close();
	for (const [link, says] of [[whole, BIG], [big, WHOLE]]) await (await opens(link, says)).context.close();
});

test('district map: the menu opens another district with the same layers, and the whole city', async ({ browser }) => {
	const { page, context } = await open(browser, `/${d}/map/`);
	await box(page, 'Outdoor dining permits').check();
	await pick(page, 'Start', '2024', 'January');
	const other = districts().find((s) => s !== d && !M.districts[s].jia) ?? '';
	await page.locator('#area').selectOption(other);
	await page.waitForURL(new RegExp(`/${other}/map/`));
	await waitForMap(page);
	await expect(page.locator('#area')).toHaveValue(other);
	await expect(box(page, 'Outdoor dining permits')).toBeChecked();
	expect(await hash(page)).toContain('from=2024-01');
	await page.locator('#area').selectOption('');
	await expect(page.locator('h1')).toContainText('in each community district');
	await context.close();
});

test('district map: the report form posts a problem report (mocked endpoint)', async ({ browser }) => {
	const { page, context } = await open(browser, `/${d}/map/`);
	/** @type {any[]} */
	const posts = [];
	await page.route(ENDPOINT, async (route) => {
		posts.push(route.request().postDataJSON());
		await route.fulfill({ status: 201, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"ok":true}' });
	});
	await page.getByRole('button', { name: 'Report a data problem' }).click();
	expect(await axe(page)).toEqual([]);
	await page.getByLabel('What is the problem?').fill('Test report from the browser test.');
	await page.getByRole('button', { name: 'Send', exact: true }).click();
	await expect(page.locator('dialog [role=status]')).toContainText('Thank you');
	expect(posts).toEqual([{ schema: 'betanyc-data-issue/1', tool: 'slam', kind: 'problem-report', page_url: `https://slam.beta.nyc/${d}/map/`, website: '', credit_ok: false, record: 'district-map', description: 'Test report from the browser test.' }]);
	await context.close();
});

test('district map: by keyboard, from the menu to a layer, and Escape puts things away', async ({ browser }) => {
	const { page, context } = await open(browser, `/${d}/map/`);
	/** @type {string[]} */
	const seen = [];
	for (let i = 0; i < 40 && !seen.at(-1)?.startsWith('Active licenses'); i++) {
		await page.keyboard.press('Tab');
		const f = await page.evaluate(() => {
			const e = /** @type {HTMLElement} */ (document.activeElement);
			const s = getComputedStyle(e);
			return { name: (e.getAttribute('aria-label') || /** @type {any} */ (e).labels?.[0]?.textContent || e.textContent || e.id).replace(/\s+/g, ' ').trim(), ring: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0 };
		});
		seen.push(f.name);
		expect.soft(f.ring, `focus ring on "${f.name}"`).toBe(true);
	}
	for (const want of ['Community district', 'List', 'Zoom in', '3D', 'Close map options', 'Near me', 'Start Year', 'Start Month', 'End Year', 'End Month', 'Active licenses']) expect(seen.some((s) => s.startsWith(want)), `${want} in ${seen.join(' > ')}`).toBe(true);
	await page.keyboard.press('Space');
	await expect(box(page, 'Active licenses')).not.toBeChecked();
	await page.keyboard.press('Escape');
	await expect(page.locator('aside')).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Map options' })).toBeFocused();
	await context.close();
});

test('district map: axe with every layer on, a card open, and on a phone', async ({ browser }) => {
	const { page, context } = await open(browser, `/${d}/map/`);
	for (const b of await page.locator('aside input[type=checkbox]').all()) await b.check();
	await page.locator('aside summary').click();
	expect(await axe(page)).toEqual([]);
	await context.close();
	const phone = await open(browser, `/${d}/map/#sel=${busiestAddress()}`, [390, 844]);
	await expect(phone.page.locator('.panel h2')).not.toHaveText('Loading…');
	expect(await axe(phone.page)).toEqual([]);
	await phone.page.getByRole('button', { name: 'Map options' }).tap();
	expect(await axe(phone.page)).toEqual([]);
	await phone.context.close();
});

for (const size of SIZES)
	test(`district map: at ${size.join('x')}, the map fills the screen and every control can be tapped`, async ({ browser }) => {
		const { page, context } = await open(browser, `/${d}/map/`, size);
		const edge = size[0] === 466 ? 84 : 0;
		/** Controls that are off screen, small, covered, or under Safari's own buttons on a folded Duo. */
		const bad = () =>
			page.evaluate((edge) => {
				const out = [];
				for (const e of document.querySelectorAll('.topbar select, .topbar nav a, .stage button, .shut-key, .top button, .card button, .card a')) {
					if (!e.checkVisibility({ visibilityProperty: true }) || e.closest('.addr-search')) continue;
					const r = e.getBoundingClientRect();
					const scrolled = e.closest('.card, aside')?.getBoundingClientRect();
					if (scrolled && (r.bottom > scrolled.bottom || r.top < scrolled.top)) continue;
					const t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
					const name = e.getAttribute('aria-label') || e.textContent?.trim().slice(0, 30);
					if (r.left < 0 || r.top < 0 || r.right > innerWidth - edge + 0.5 || r.bottom > innerHeight + 0.5) out.push(`off: ${name}`);
					else if (r.height < (innerWidth < 1000 ? 28 : 24)) out.push(`small: ${name} ${r.height}`);
					else if (!e.contains(t)) out.push(`covered: ${name} by ${t?.className || t?.tagName}`);
				}
				return out;
			}, edge);
		/** What the disk button lies on: the source line, a button, the open options. */
		const over = () => page.evaluate(() => {
			const t = /** @type {Element} */ (document.querySelector('#tower')).getBoundingClientRect();
			return [...document.querySelectorAll('.maplibregl-ctrl-attrib, .stage .open, .tools button, aside, .strip')].filter((e) => {
				const r = e.getBoundingClientRect();
				return r.width && r.left < t.right && t.left < r.right && r.top < t.bottom && t.top < r.bottom;
			}).map((e) => e.className || e.tagName);
		});
		const map = /** @type {any} */ (await page.locator('.map').boundingBox());
		expect(map.x).toBe(0);
		expect(map.height).toBeGreaterThan(size[1] * 0.45);
		expect(await bad()).toEqual([]);
		expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
		const small = size[0] < 768 || size[1] < 600;
		await expect(page.locator('aside')).toHaveCount(small ? 0 : 1); // phones start with the map alone
		if (small) {
			await page.getByRole('button', { name: 'Map options' }).tap();
			await expect(page.locator('aside')).toBeVisible();
			expect(await bad()).toEqual([]);
			await page.getByRole('button', { name: 'Close map options' }).tap();
			await page.getByRole('button', { name: 'Find an address or neighborhood' }).tap();
			await expect(page.locator('#addr-search-input')).toBeFocused();
			await page.getByRole('button', { name: 'Close search' }).tap();
		}
		await page.getByRole('button', { name: '3D' }).click();
		for (const says of ['See big disks', 'See whole towers']) {
			await expect(page.locator('#tower')).toHaveText(says);
			expect(await bad()).toEqual([]);
			expect(await over(), says).toEqual([]);
			await page.locator('#tower').click();
		}
		// In its corner: at the left, above the source line. On a phone on its side, to the right of the two columns of buttons.
		const tower = /** @type {any} */ (await page.locator('#tower').boundingBox());
		expect([tower.x - map.x, tower.height]).toEqual([size[1] < 480 ? 114 : 10, 44]);
		// Beside the open options, in 3D: the key is wide and short, under the totals, and the map keeps half of the screen.
		if ([820, 844].includes(size[0])) {
			if (small) await page.getByRole('button', { name: 'Map options' }).tap();
			await expect(page.locator('aside')).toBeVisible();
			await expect(page.locator('.strip li').last()).toContainText('One disk is one complaint.');
			const [stage, strip, total, key] = await Promise.all(['.stage', '.strip', '.strip > p', '.strip ul'].map(async (s) => /** @type {any} */ (await page.locator(s).boundingBox())));
			expect(stage.height).toBeGreaterThanOrEqual(size[1] / 2);
			expect(key.y).toBeGreaterThanOrEqual(total.y + total.height);
			expect(key.width).toBeGreaterThan(strip.width * 0.9);
			expect(key.height).toBeLessThan(100);
			expect(await page.locator('.strip ul').evaluate((e) => e.scrollHeight - e.clientHeight)).toBe(0); // all of it shows
			expect(await bad()).toEqual([]);
		}
		await page.goto('about:blank'); // the map reloads itself for a new #
		await page.goto(`/${d}/map/#sel=${busiestAddress()}`);
		await waitForMap(page);
		await expect(page.locator('.panel h2')).not.toHaveText('Loading…');
		expect(await bad()).toEqual([]);
		await context.close();
	});

test('district map: the side of a 311 column is drawn as dark as its contrast is worked out with', async ({ browser }) => {
	// tests/mapPalette.test.js takes 0.86 of a kind's color for it, and finds 3:1 or better on every land.
	const { page, context } = await open(browser, `/${d}/map/#pitch=55&v=15.00/40.66200/-73.95200&on=noise`);
	const tag = page.locator('.tag').first();
	await expect(tag).toBeVisible();
	const at = /** @type {any} */ (await tag.boundingBox());
	const shot = (await page.screenshot({ clip: { x: at.x + at.width / 2 - 30, y: at.y + at.height, width: 60, height: 60 } })).toString('base64');
	/** How much of the kind's own color each pixel of the column has. */
	const share = await page.evaluate(async ([png, hex]) => {
		const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
		const pen = /** @type {CanvasRenderingContext2D} */ (Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext('2d'));
		pen.drawImage(img, 0, 0);
		const px = pen.getImageData(0, 0, img.width, img.height).data;
		const own = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
		const out = [];
		for (let i = 0; i < px.length; i += 4) {
			const k = (px[i] + px[i + 1] + px[i + 2]) / (own[0] + own[1] + own[2]);
			if (own.every((v, j) => Math.abs(px[i + j] - v * k) < 10)) out.push(k);
		}
		return out;
	}, [shot, C311_GROUPS[0].color]);
	expect(share.length).toBeGreaterThan(500);
	expect(share.reduce((a, b) => a + b, 0) / share.length).toBeLessThan(0.89);
	await context.close();
});

/** An address the search will find: its words, and where. @param {any} page @param {{label: string, lon: number, lat: number, bin?: string}} o */
const finds = (page, { label, lon, lat, bin }) => page.route('https://geosearch.planninglabs.nyc/**', (/** @type {any} */ r) => r.fulfill({ json: { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { label, addendum: bin ? { pad: { bin } } : {} } }] } }));
/** @param {import('@playwright/test').Page} page */
const type = async (page) => {
	await page.locator('#addr-search-input').fill('12 any st');
	await page.locator('#addr-search-list li').first().click();
};

for (const how of ['with no page of its own', 'with its own page', 'found on another district\'s map'])
	test(`district map: a looked-up address, ${how}, is in the link, and the link opens its card (#182)`, async ({ browser }) => {
		const id = busiestAddress();
		const a = JSON.parse(readFileSync(`static/data/address/${id}.json`, 'utf8'));
		const other = districts().find((s) => s !== a.district && !M.districts[s].jia) ?? '';
		const nearby = { label: '12 TYPED STREET, New York, NY', lon: a.lon + 0.0001, lat: a.lat }; // no page of its own
		/** @type {any} */
		const at = how === 'with its own page' ? { ...nearby, label: a.street, bin: a.bin } : nearby;
		const path = `/${how.startsWith('found') ? other : a.district}/map/`;
		const { page, context } = await open(browser, path);
		await finds(page, at);
		await type(page);
		await page.waitForURL(`**/${a.district}/map/**`);
		await waitForMap(page);
		await expect(page.locator('.panel h2')).toHaveText(a.street);
		await expect(page.locator('.panel')).not.toContainText('stays out of the link');
		await expect.poll(() => hash(page)).toContain('v=17.00/');
		await page.getByRole('button', { name: 'Zoom in' }).click(); // the map writes its place again
		await expect.poll(() => hash(page)).toContain('v=18.00/');
		const shared = page.url();
		expect(new URL(shared).search).toBe(''); // only after the #, which no server gets
		expect(shared).toContain(`sel=${id}`);
		expect(shared).toContain(`pick=at/${a.lat.toFixed(6)}/${at.lon.toFixed(6)}`);
		if (!at.bin) expect(decodeURIComponent(shared)).toContain('q=12 TYPED STREET');
		expect(await page.evaluate(() => JSON.stringify([{ ...sessionStorage }, { ...localStorage }]))).not.toMatch(/typed|lon/i);

		await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (/** @type {string} */ t) => void (/** @type {any} */ (window).copied = t) } })); // not every browser lets a test read the real one
		await page.getByRole('button', { name: 'Copy a link to this address' }).click();
		await expect(page.locator('.panel')).toContainText('Link copied. Anyone with it can see this address.');
		expect(await page.evaluate(() => /** @type {any} */ (window).copied)).toBe(shared);
		// With the card closed the link has no address, and the shared one opens the same card, and keeps it.
		await page.keyboard.press('Escape');
		await expect(page.locator('.card')).toHaveCount(0);
		expect(page.url()).not.toMatch(/sel=|pick=|q=/);
		await page.goto('about:blank');
		await page.goto(shared);
		await waitForMap(page);
		await expect(page.locator('.panel h2')).toHaveText(a.street);
		if (!at.bin) await expect(page.locator('.panel')).toContainText('You searched for 12 TYPED STREET');
		expect(page.url()).toBe(shared);
		expect(await axe(page)).toEqual([]);
		await context.close();
	});

for (const from of ['map/', ''])
	test(`a typed address on its way from ${from ? 'another map' : 'a list'} is never stored, and is forgotten when that map does not open`, async ({ browser }) => {
		const there = '/bk-jia355/'; // Prospect Park
		const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
		const page = await context.newPage();
		await page.addInitScript(() => {
			const put = Storage.prototype.setItem;
			Storage.prototype.setItem = function (k, v) {
				if (/typed/i.test(v)) window.name += `${k} `; // it stays through every page of the tab
				put.call(this, k, v);
			};
		});
		const kept = () => page.evaluate(() => JSON.stringify([window.name, { ...sessionStorage }, { ...localStorage }, history.state]));
		await page.goto(`/bk-cd1/${from}`);
		await (from ? waitForMap(page) : page.waitForLoadState('networkidle')); // the search box works only then
		await finds(page, { label: 'THE TYPED LAWN, Brooklyn, NY', lon: -73.9691, lat: 40.6613 });
		const down = (/** @type {URL} */ url) => url.pathname.startsWith(there);
		await page.route(down, (r) => r.fulfill({ status: 503, body: 'try later' }));
		await type(page);
		await page.waitForURL(down);
		await expect(page.locator('body')).toHaveText('try later'); // the server's own words: that map did not open
		expect(await kept()).not.toMatch(/typed|slam/i);
		await page.unroute(down);
		await page.goto('/about/');
		await page.goto(`${there}map/`);
		await waitForMap(page);
		await expect(page.locator('.card')).toHaveCount(0);
		expect(await kept()).not.toMatch(/typed|slam.found/i);
		await context.close();
	});

test('a typed address with nothing on file, from another page: the map opens on it, and so does its link (#182)', async ({ browser }) => {
	const [lon, lat] = [-73.9691, 40.6613]; // in Prospect Park
	const { page, context } = await open(browser, '/');
	await page.goto('/glossary/');
	await finds(page, { label: 'THE TYPED LAWN, Brooklyn, NY', lon, lat });
	await type(page);
	await page.waitForURL('**/map/**');
	await waitForMap(page);
	await expect(page.locator('.panel h2')).toHaveText('THE TYPED LAWN, Brooklyn, NY');
	await expect.poll(() => hash(page)).toContain('v=17.00/');
	await expect.poll(() => hash(page)).toContain('pick=at/40.661300/-73.969100&q=THE%20TYPED%20LAWN');
	expect(new URL(page.url()).search).toBe('');
	await page.reload();
	await waitForMap(page);
	await expect(page.locator('.panel h2')).toHaveText('THE TYPED LAWN, Brooklyn, NY');
	// An older link that holds the place still opens it.
	await page.goto(`/bk-cd9/map/?lon=${lon}&lat=${lat}`);
	await waitForMap(page);
	await expect(page.locator('.maplibregl-marker')).toHaveCount(1);
	expect(await hash(page)).toContain('v=17.00/40.66130/-73.96910');
	await context.close();
});

test('district map: 3D and a found address asked for before the map is there are done when it is', async ({ browser }) => {
	const a = JSON.parse(readFileSync(`static/data/address/${busiestAddress()}.json`, 'utf8'));
	const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
	const page = await context.newPage();
	let let_go = () => {};
	const held = new Promise((ok) => (let_go = () => ok(null)));
	await page.route('**/maplibre-gl.*.mjs', async (r) => { await held; await r.continue(); });
	await finds(page, { label: a.street, lon: a.lon, lat: a.lat, bin: a.bin });
	await page.goto(`/${a.district}/map/`, { waitUntil: 'commit' }); // Firefox's "load" waits for the held file
	const tilt = page.getByRole('button', { name: '3D' });
	await tilt.click();
	await expect(tilt).toHaveAttribute('aria-pressed', 'true');
	await type(page);
	await expect(page.locator('.panel h2')).toHaveText(a.street);
	let_go();
	await waitForMap(page);
	await expect.poll(() => hash(page)).toContain('pitch=55');
	expect(await hash(page)).toContain('v=17.00/');
	await expect(tilt).toHaveAttribute('aria-pressed', 'true');
	await expect(page.locator('.panel h2')).toHaveText(a.street);
	await context.close();
});

test('district map: "has not loaded" stays, with its button, when a switch fails after it', async ({ browser }) => {
	const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
	const page = await context.newPage();
	await page.route('**/dots.json', (r) => r.fulfill({ status: 503, body: '' }));
	await page.goto(`/${d}/map/`);
	await expect(page.locator('.status')).toContainText('The map has not loaded', { timeout: 20_000 });
	await box(page, 'Past licenses').click();
	await expect(box(page, 'Past licenses')).not.toBeChecked();
	await page.getByRole('button', { name: 'Reset to default' }).click();
	await expect(page.locator('.status')).toContainText('The map has not loaded');
	await expect(page.locator('.status').getByRole('button', { name: 'Try again' })).toBeVisible();
	await context.close();
});

test('both maps: a card stays in sight when the window gets as narrow as a phone', async ({ browser }) => {
	for (const path of ['/', `/${d}/map/#sel=${busiestAddress()}`]) {
		const { page, context } = await open(browser, path);
		if (path === '/') await page.locator('#area').selectOption(d);
		await expect(page.locator('.card')).toBeVisible();
		await page.setViewportSize({ width: 390, height: 844 });
		await expect(page.locator('aside')).toHaveCount(0);
		await expect(page.locator('.card')).toBeVisible();
		await context.close();
	}
});

test('both maps: on a phone on its side, no button is over the source line or under the strip', async ({ browser }) => {
	for (const path of ['/', `/${d}/map/`]) {
		const { page, context } = await open(browser, path, [844, 390]);
		const close = page.getByRole('button', { name: 'Close search' });
		if (await close.count()) await close.click();
		const line = /** @type {any} */ (await page.locator('.maplibregl-ctrl-attrib').boundingBox());
		const buttons = await page.locator('.tools button').evaluateAll((all) => all.map((e) => e.getBoundingClientRect().bottom));
		expect(buttons.length).toBeGreaterThan(3);
		expect(Math.max(...buttons)).toBeLessThanOrEqual(line.y);
		// Also with the options open, from before the phone was turned.
		await page.setViewportSize({ width: 390, height: 844 });
		await page.getByRole('button', { name: 'Map options' }).first().click();
		await page.setViewportSize({ width: 844, height: 390 });
		await expect(page.locator('aside')).toBeVisible();
		await expect.poll(() => page.evaluate(() => {
			const at = /** @type {Element} */ (document.querySelector('.maplibregl-ctrl-attrib')).getBoundingClientRect();
			const over = [...document.querySelectorAll('.tools button, aside, .strip')].map((e) => e.getBoundingClientRect()).filter((r) => r.left < at.right && r.right > at.left && r.top < at.bottom - 0.5 && r.bottom > at.top);
			return [at.width > 100, over.length];
		})).toEqual([true, 0]);
		await context.close();
	}
});
