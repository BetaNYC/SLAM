import { existsSync } from 'node:fs';
import { readData } from '#lib/server/data.js';

/** Licenses no district can list (#92). `rows` is null when the data was built before this list
 * existed (the pull request check reads the last published data). */
export function load() {
	return { rows: existsSync('static/data/no-location.json') ? readData('no-location.json').rows : null };
}
