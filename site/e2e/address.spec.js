// The address page's folded parts (#148): by keyboard, by link, on paper, and under axe when open.
import { test, expect } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';
import { busiestAddress, waitForAddress } from './pages.js';

const path = `/address/?id=${busiestAddress()}`;

test('address: folds open by keyboard, and pass axe when open', async ({ page }) => {
	await page.goto(path);
	await waitForAddress(page);
	const folds = page.locator('main details');
	const n = await folds.count();
	expect(n).toBeGreaterThan(4);
	for (let i = 0; i < n; i++) {
		await folds.nth(i).locator('summary').focus();
		await page.keyboard.press('Enter');
		await expect(folds.nth(i)).toHaveAttribute('open');
	}
	const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
	expect(violations.map((v) => v.id)).toEqual([]);
	expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test('address: a link to a folded note opens it, from this page and from a shared link', async ({ page }) => {
	await page.goto(path);
	await waitForAddress(page);
	await page.getByRole('link', { name: 'How SLAM measures', exact: true }).click();
	await expect(page.locator('#measure')).toBeVisible();
	await page.goto('/');
	await page.goto(`${path}#rules`);
	await waitForAddress(page);
	await expect(page.locator('#rules')).toBeVisible();
});

test('address: printing opens every fold, then puts it back', async ({ page }) => {
	await page.goto(path);
	await waitForAddress(page);
	const closed = page.locator('main details:not([open])');
	const n = await closed.count();
	expect(n).toBeGreaterThan(4);
	await page.evaluate(() => dispatchEvent(new Event('beforeprint')));
	await expect(closed).toHaveCount(0);
	await page.evaluate(() => dispatchEvent(new Event('afterprint')));
	await expect(closed).toHaveCount(n);
});
