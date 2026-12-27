import { error, json } from '@sveltejs/kit';
import { DISTRICT_FILES } from '#lib/districtFiles.js';
import { readData } from '#lib/server/data.js';

export const prerender = true;

export function entries() {
	return Object.keys(readData('manifest.json').districts).flatMap((district) => Object.keys(DISTRICT_FILES).map((file) => ({ district, file })));
}

/** @param {{params: {district: string, file: string}}} e */
export function GET({ params }) {
	const make = DISTRICT_FILES[params.file];
	if (!make || !readData('manifest.json').districts[params.district]) error(404, 'No such file');
	return json(make((file) => readData(`${params.district}/${file}`)));
}
