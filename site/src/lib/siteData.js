// This site's own files, for every page: one request for each file in a visit, a few polite tries when the line is
// bad, and nothing kept of a failure, so "Try again" asks again (core/load.js).
// A page and its files must be from the same build (#170): each file says which one it is from (scripts/stamp.js), and
// one from another build is never used, nor one that does not say. Right after a publish the servers on the way still
// hand out old copies for about ten minutes, so such a file is asked for once more, past them, before the page says it.
import { dev, version } from '$app/env';
import { asset } from '$app/paths';
import { createLoader } from './core/load.js';

const loader = createLoader();

class OtherBuild extends Error {}
/** Is a file from another build than this page? @param {any} file */
export const otherBuild = (file) => !dev && file?.build !== version;
/**
 * The same file, past every copy on the way. GitHub's servers keep a copy for each address, and look past a ?query and
 * past "no-cache" (measured 2026-12-25), but not past another spelling: %64ots.json is dots.json too. Each build has
 * its own, so nobody has asked for it before. @param {string} url
 */
export function fresh(url) {
	const at = new URL(url, location.href);
	let bits = (Number(version) % 255) + 1;
	at.pathname = at.pathname.replace(/[a-z]/g, (c) => {
		const other = bits & 1;
		bits >>= 1;
		return other ? `%${c.charCodeAt(0).toString(16)}` : c;
	});
	return at.href;
}
/** Did a load fail because of that? Then only opening the page again helps. @param {any} err @returns {boolean} */
export const isOld = (err) => err instanceof OtherBuild || (!!err?.cause && isOld(err.cause));
export const OLD = 'SLAM has new data, and not all of it has reached this page yet. Reload the page, or try again in a few minutes.';
/** What to say about a failed load. @param {any} err @param {string} words when it is only that it did not load */
export const sayWhy = (err, words) => (isOld(err) ? OLD : words);

/** @param {Uint8Array} bytes */
function read(bytes) {
	const file = JSON.parse(new TextDecoder().decode(bytes));
	const list = file[0]?.[0] === 'build'; // a list says it in its first row
	if (otherBuild(list ? { build: file[0][1] } : file)) throw new OtherBuild(OLD);
	return list ? file.slice(1) : file;
}

/** @param {string} path like "bk-cd9/dots.json" @returns {Promise<any>} */
export async function load(path) {
	const url = asset(/** @type {any} */ (path));
	try {
		return await loader.load(url, { as: read });
	} catch (err) {
		if (!isOld(err)) throw err;
		return loader.load(fresh(url), { as: read, init: { cache: 'reload' } });
	}
}

/** Why a file did not load, in a few words. @param {any} err a LoadError */
export const why = (err) => (err?.status ? `HTTP ${err.status}` : (err?.cause?.message ?? err?.message ?? String(err)));
