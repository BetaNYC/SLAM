// The About page (#170): a list of its sections at the top, a way back to it from each one, and the date once.
// And BetaNYC's two fonts, which every page loads from SLAM itself.
import { test, expect } from '@playwright/test';
import { pages, ready, waitForMap } from './pages.js';

const contents = (/** @type {import('@playwright/test').Page} */ page) => page.getByRole('navigation', { name: 'On this page' });

test('about: every link of the contents goes to its heading, and no section is left out', async ({ page }) => {
	await page.goto('/about/');
	expect(await contents(page).locator('> ul > li > a').allInnerTexts()).toEqual(await page.locator('main section h2').allInnerTexts());
	const links = await contents(page).getByRole('link').all();
	expect(links.length).toBeGreaterThan(5);
	for (const a of links) {
		const h = page.locator(`main :is(h2, h3)${await a.getAttribute('href')}`);
		await expect(h).toHaveText(await a.innerText());
		await a.click();
		await expect(h).toBeInViewport();
	}
});

test('about: every section ends with a link back to the contents, by keyboard too', async ({ page, browserName }) => {
	await page.goto('/about/');
	const first = contents(page).getByRole('link').first();
	const sections = await page.locator('main section').all();
	for (const s of sections) {
		const back = s.getByRole('link', { name: 'Back to “On this page”' });
		expect(await back.evaluate((a) => a.closest('section')?.lastElementChild?.contains(a))).toBe(true);
		await back.focus();
		await page.keyboard.press('Enter');
		await expect(first).toBeInViewport();
		await expect(page.locator('#contents')).toBeFocused();
		// At the top of the page, also where the box is in view all the time.
		await expect.poll(() => page.locator('#contents').evaluate((e) => Math.abs(e.getBoundingClientRect().top))).toBeLessThan(120);
		await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab'); // Safari's key for links
		await expect(first).toBeFocused();
	}
});

test('about: the contents stay in view on a wide screen', async ({ page }, info) => {
	test.skip(info.project.name !== 'desktop');
	await page.goto('/about/');
	await page.locator('#tools-h').scrollIntoViewIfNeeded();
	await expect(contents(page)).toBeInViewport({ ratio: 1 });
});

test('about: the update day is said once, and there is no address search', async ({ page }) => {
	await page.goto('/about/');
	await expect(page.locator('h1 + p')).toHaveText(/^Data last updated \w+ \d+, \d{4}\. 311 complaints\s+cover \w+ \d+, \d{4} to \w+ \d+, \d{4}\.$/);
	expect((await page.locator('body').innerText()).match(/updated/g)).toHaveLength(2); // and "SLAM's queries were updated", in 2019
	for (const path of ['/about/', '/whats-changed/']) {
		await page.goto(path);
		await expect(page.getByRole('combobox', { name: /address/i })).toHaveCount(0);
	}
});

/** The fonts the browser really drew the page's words with. @param {import('@playwright/test').Page} page */
async function drawn(page) {
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('DOM.enable');
	await cdp.send('CSS.enable');
	const { root } = await cdp.send('DOM.getDocument');
	const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: 'body :not(option, optgroup, code, :has(code))' });
	/** @type {Record<string, number>} */
	const out = {};
	for (const nodeId of nodeIds.slice(0, 1500))
		for (const f of (await cdp.send('CSS.getPlatformFontsForNode', { nodeId })).fonts) {
			const k = f.isCustomFont ? f.postScriptName : 'other';
			out[k] = (out[k] ?? 0) + f.glyphCount;
		}
	return out;
}

for (const p of [...pages(), { name: 'not-found', path: '/404.html' }, { name: 'review', path: '/review/' }]) {
	test(`fonts: ${p.name} page is drawn in Poppins and Roboto, from this site`, async ({ page, baseURL, browserName }, info) => {
		test.skip(browserName !== 'chromium' || info.project.name !== 'desktop');
		/** @type {string[]} */
		const asked = [];
		page.on('request', (r) => r.resourceType() === 'font' && asked.push(r.url()));
		await page.goto(p.path);
		if (p.name === 'home') await waitForMap(page);
		else await ready(page, p);
		await page.evaluate(() => document.fonts.ready);
		const { other = 0, ...ours } = await drawn(page);
		expect(Object.keys(ours).sort()).toEqual(['Poppins-Bold', 'Poppins-Regular', 'Roboto-Bold']);
		// Arrows are in the computer's own font (and `code`, which is left out).
		expect(other).toBeLessThan(0.01 * Object.values(ours).reduce((a, b) => a + b));
		expect(asked.length).toBe(3);
		for (const u of asked) expect(u.startsWith(`${baseURL}/fonts/`), u).toBe(true);
	});
}
