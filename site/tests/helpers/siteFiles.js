// The files a browser loads, as the build makes them, from the pipeline's data in static/data. So a test sees what a
// visitor's browser gets, without a built site.
import { readFileSync } from 'node:fs';
import { packShapes, thinShapes } from '../../src/lib/cityMap.js';
import { DISTRICT_FILES } from '../../src/lib/districtFiles.js';

const read = (/** @type {string} */ f) => JSON.parse(readFileSync(`static/${f}`, 'utf8'));

/** @param {string} path as a page asks for it, like "bk-cd9/dots.json" */
export async function load(path) {
	const [, slug, file] = path.match(/^([a-z]+-(?:cd|jia)\d+)\/([\w-]+)\.json$/) ?? [];
	const made = path === 'shapes.json' ? packShapes(thinShapes(read('data/districts.geojson'))) : slug ? DISTRICT_FILES[file]((f) => read(`data/${slug}/${f}`)) : read(path);
	return JSON.parse(JSON.stringify(made)); // through text, as it is sent
}
