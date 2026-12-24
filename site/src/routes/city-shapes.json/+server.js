import { json } from '@sveltejs/kit';
import { thinShapes } from '#lib/cityMap.js';
import { readData } from '#lib/server/data.js';

/** The district shapes the front page's map draws (#152), written once at build time. */
export const prerender = true;

export const GET = () => json(thinShapes(readData('districts.geojson')));
