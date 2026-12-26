// The name release 1.1's maps ask for (scripts/unpublish.js). Nothing here asks for it; it goes with #175.
import { json } from '@sveltejs/kit';
import { thinShapes } from '#lib/cityMap.js';
import { readData } from '#lib/server/data.js';

export const prerender = true;

export const GET = () => json(thinShapes(readData('districts.geojson')));
