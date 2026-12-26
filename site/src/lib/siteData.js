// This site's own files, for every page: one request for each file in a visit, a few polite tries when the line is
// bad, and nothing kept of a failure, so "Try again" asks again (core/load.js).
// A page and its files must be from the same build (#170): each file says which one it is from (scripts/stamp.js), and
// one from another build is never used. A page that was left open past the nightly update says so instead.
import { version } from '$app/env';
import { asset } from '$app/paths';
import { createLoader } from './core/load.js';

const loader = createLoader();

class OtherBuild extends Error {}
/** Is a file from another build than this page? @param {any} file */
export const otherBuild = (file) => !!file?.build && file.build !== version;
/** Did a load fail because of that? Then only opening the page again helps. @param {any} err @returns {boolean} */
export const isOld = (err) => err instanceof OtherBuild || (!!err?.cause && isOld(err.cause));
export const OLD = 'SLAM updated its data after this page opened. Reload the page to see the new data.';
/** What to say about a failed load. @param {any} err @param {string} words when it is only that it did not load */
export const sayWhy = (err, words) => (isOld(err) ? OLD : words);

/** @param {Uint8Array} bytes */
function read(bytes) {
	const file = JSON.parse(new TextDecoder().decode(bytes));
	if (otherBuild(file)) throw new OtherBuild(OLD);
	return file.rows ?? file; // a file that is a list has its stamp around it
}

/** @param {string} path like "bk-cd9/dots.json" @returns {Promise<any>} */
export async function load(path) {
	const url = asset(/** @type {any} */ (path));
	try {
		return await loader.load(url, { as: read });
	} catch (err) {
		if (!isOld(err)) throw err;
		return loader.load(url, { as: read, init: { cache: 'reload' } }); // it may be the browser's own older copy
	}
}

/** Why a file did not load, in a few words. @param {any} err a LoadError */
export const why = (err) => (err?.status ? `HTTP ${err.status}` : (err?.cause?.message ?? err?.message ?? String(err)));
