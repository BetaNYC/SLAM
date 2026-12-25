import { error } from '@sveltejs/kit';
import { readData } from '#lib/server/data.js';

/** Prerender one page per district in the manifest. https://svelte.dev/docs/kit/page-options#entries */
export function entries() {
	return Object.keys(readData('manifest.json').districts).map((district) => ({ district }));
}

/** @param {{params: {district: string}}} e */
export function load({ params }) {
	const manifest = readData('manifest.json');
	const district = manifest.districts[params.district];
	if (!district) error(404, 'Unknown district');
	const list = readData(`${params.district}/list.json`);
	// Only the default Liquor tab (pending + active) is rendered on first load; past licenses
	// and the other tabs each have a file of their own, loaded when they are opened (LIST_PARTS).
	return {
		slug: params.district,
		district,
		initial: {
			liquor_pending: list.liquor_pending,
			liquor_active: list.liquor_active,
			liquor_inactive_count: list.liquor_inactive.length,
			c311_total: list.complaints_311.total,
			c311_start: list.complaints_311.start
		}
	};
}
