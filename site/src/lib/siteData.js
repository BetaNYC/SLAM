// This site's own files, for every page: one request for each file in a visit, a few polite tries when the line is
// bad, and nothing kept of a failure, so "Try again" asks again (core/load.js).
import { asset } from '$app/paths';
import { createLoader } from './core/load.js';

const loader = createLoader();

/** @param {string} path like "bk-cd9/dots.json" @returns {Promise<any>} */
export const load = (path) => loader.load(asset(/** @type {any} */ (path)));

/** Why a file did not load, in a few words. @param {any} err a LoadError */
export const why = (err) => (err?.status ? `HTTP ${err.status}` : (err?.cause?.message ?? err?.message ?? String(err)));
