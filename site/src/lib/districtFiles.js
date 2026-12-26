// The small files a browser loads for one district (#170), made from the pipeline's data when the site is built
// (src/routes/[district]/[file].json). The pipeline's own files stay out of the published site (scripts/unpublish.js).
import { CALLS, RECORDS, pack } from './dotFile.js';
import { LIST_PARTS, liveMapRecords, recordPoints } from './records.js';

/** Each file by name, from a district's own files. `read` gives a file of the pipeline's for that district.
 * @type {Record<string, (read: (file: string) => any) => any>} */
export const DISTRICT_FILES = {
	/** Every record dot but past licenses, and when each active license expires. */
	dots: (read) => {
		const { features, expiring_dates } = liveMapRecords(read('list.json'));
		return { ...pack(features, RECORDS), expiring_dates };
	},
	past: (read) => pack(recordPoints(read('list.json'), ['liquor_inactive']).features, RECORDS),
	c311: (read) => pack(read('points-311.geojson').features, CALLS),
	// The names release 1.1's map asks for (scripts/unpublish.js). Nothing here asks for them; they go with #175.
	'map-records': (read) => liveMapRecords(read('list.json')),
	'map-inactive': (read) => recordPoints(read('list.json'), ['liquor_inactive']),
	// One file for each tab of the List, so a tap loads that tab alone.
	...Object.fromEntries(
		Object.entries(LIST_PARTS).map(([tab, keys]) => [
			`list-${tab}`,
			(/** @type {(file: string) => any} */ read) => {
				const list = read('list.json');
				return Object.fromEntries(keys.map((k) => [k, list[k]]));
			}
		])
	)
};
