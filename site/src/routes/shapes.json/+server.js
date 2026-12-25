// The district shapes for the maps, thinned and packed when the site is built (#152, #170).
import { json } from '@sveltejs/kit';
import { packShapes, thinShapes } from '#lib/cityMap.js';
import { readData } from '#lib/server/data.js';

export const prerender = true;

export const GET = () => json(packShapes(thinShapes(readData('districts.geojson'))));
