import { error, json } from '@sveltejs/kit';
import { liveMapRecords } from '#lib/records.js';
import { readData } from '#lib/server/data.js';

export const prerender = true;

export function entries() {
	return Object.keys(readData('manifest.json').districts).map((district) => ({ district }));
}

/** @param {{params: {district: string}}} e */
export function GET({ params }) {
	if (!readData('manifest.json').districts[params.district]) error(404, 'Unknown district');
	return json(liveMapRecords(readData(`${params.district}/list.json`)));
}
