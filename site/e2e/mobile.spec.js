// Phone layout (#53), at 360 x 800 and 390 x 844: nothing wider than the screen, wide tables
// scroll inside their own box. The maps' own phone tests are in city-map and district-map.spec.js.
import { test, expect } from '@playwright/test';
import { pages, ready } from './pages.js';

test.beforeEach(({}, info) => test.skip(info.project.name === 'desktop', 'phone sizes only'));

for (const p of pages()) {
	test(`phone: ${p.name} page is no wider than the screen`, async ({ page }) => {
		await page.goto(p.path);
		await ready(page, p);
		const { scroll, width } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, width: innerWidth }));
		expect(scroll).toBeLessThanOrEqual(width);
	});
}

test('phone: wide tables scroll in a box that the keyboard can reach', async ({ page }) => {
	await page.goto(pages().find((p) => p.name === 'district')?.path ?? '/');
	const box = page.locator('.table-scroll').first();
	const { scroll, client } = await box.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
	expect(scroll).toBeGreaterThan(client);
	await expect(box).toHaveAttribute('tabindex', '0');
	await expect(box).toHaveAttribute('role', 'region');
	await expect(box).toHaveAttribute('aria-label', /scrolls sideways/);
});
