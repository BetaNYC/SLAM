import { version } from '$app/env';
import { readData } from '#lib/server/data.js';

export function load() {
	// This goes into every page, so only what pages use. schools_worship (#60) is loaded by the pages
	// that need it, and the lists of addresses in these two are for checking a build: 150 KB (#92).
	const { schools_worship, district_lines, restaurant_inspections, ...manifest } = readData('manifest.json');
	void schools_worship;
	const { restaurants, placed } = restaurant_inspections.without_a_board ?? {};
	// `build`: a page's data says which build it is from too (+layout.svelte checks it, #170).
	return { build: version, manifest: { ...manifest, district_lines: { boundary_ft: district_lines?.boundary_ft },
		restaurants_without_a_board: { restaurants, placed } } };
}
