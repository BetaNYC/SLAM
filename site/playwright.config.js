// Browser tests for accessibility (#53): axe-core checks and mobile layout, against the
// built static site in build/. Run `npm run build` first, then `npm run test:a11y`.
// Docs: https://playwright.dev/docs/test-configuration and https://playwright.dev/docs/test-webserver
import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.PORT ?? 4173);
/** To try another browser: BROWSER=webkit npm run test:a11y -- --project=desktop */
const browserName = /** @type {'chromium' | 'firefox' | 'webkit'} */ (process.env.BROWSER ?? 'chromium');

/** Files whose every test is skipped but on "desktop". */
const OWN_SIZES = /(district-map|near-me|small-files)\.spec\.js$/;

export default defineConfig({
	testDir: 'e2e',
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 1 : 0,
	workers: process.env.CI ? 3 : undefined, // GitHub's machines have 4 processors
	reporter: process.env.CI ? [['list'], ['github']] : 'list',
	timeout: 60_000, // the maps are drawn without a graphics card here, which is slow
	use: { baseURL: `http://127.0.0.1:${PORT}`, browserName },
	// A desktop and the two phone sizes from #53 (360 x 800 and 390 x 844), all in Chromium.
	// The phones leave out the files that set their own sizes, so tests can be shared out evenly (scripts/test-part.sh).
	projects: [
		{ name: 'desktop', use: { ...devices['Desktop Chrome'] } },
		{ name: 'phone-360', testIgnore: OWN_SIZES, use: { ...devices['Desktop Chrome'], viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true } },
		{ name: 'phone-390', testIgnore: OWN_SIZES, use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } }
	],
	webServer: {
		// The same static server the README uses to look at a build.
		command: `python3 -m http.server ${PORT} --bind 127.0.0.1 --directory build`,
		url: `http://127.0.0.1:${PORT}/`,
		reuseExistingServer: !process.env.CI,
		timeout: 30_000,
		stderr: 'ignore'
	}
});
