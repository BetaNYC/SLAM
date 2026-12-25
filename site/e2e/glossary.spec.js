// The Glossary is long: a list of its sections at the top, and a way back up from each one.
import { test, expect } from '@playwright/test';

test('glossary: the contents list has every section, and every section links back to the top', async ({ page }) => {
	await page.goto('/glossary');
	const sections = page.locator('main section');
	const titles = await sections.locator('h2').allInnerTexts();
	expect(await page.getByRole('navigation', { name: 'On this page' }).getByRole('link').allInnerTexts()).toEqual(titles);
	for (const [i, title] of titles.entries()) {
		await page.getByRole('navigation', { name: 'On this page' }).getByRole('link', { name: title, exact: true }).click();
		await expect(sections.nth(i).locator('h2')).toBeInViewport();
		await sections.nth(i).getByRole('link', { name: 'Back to top' }).click();
		await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
	}
});

test('a saved link to the old Rules page opens the Rules section of the Glossary', async ({ page }) => {
	await page.goto('/rules/');
	await expect(page).toHaveURL(/\/glossary\/#rules-h$/);
	await expect(page.locator('#rules-h')).toBeInViewport();
	await expect(page.getByRole('navigation', { name: 'Site' }).getByRole('link', { name: 'Rules' })).toHaveCount(0);
});
