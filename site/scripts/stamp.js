// Writes in every data file of the built site which build it is from (#170), so that a page never joins its own rows
// with a file of another night (src/lib/siteData.js reads it). `version` is SvelteKit's own name for this build.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync('build/_app/version.json', 'utf8'));
const inside = (/** @type {string} */ dir) => readdirSync(dir).filter((f) => f.endsWith('.json') && f !== '__data.json').map((f) => `${dir}/${f}`);
const districts = Object.keys(JSON.parse(readFileSync('build/data/manifest.json', 'utf8')).districts);
const files = ['build/shapes.json', ...inside('build/data/address'), ...inside('build/data/lookup'), ...districts.flatMap((d) => [...inside(`build/${d}`), `build/data/${d}/schools-worship.geojson`])].filter((f) => existsSync(f));
const stamp = `{"build":${JSON.stringify(version)},`;
// A list says it in a first row of its own. It stays a list, which a page of release 1.1 can still read (#175).
const list = `[["build",${JSON.stringify(version)}],`;
for (const f of files) {
	const text = readFileSync(f, 'utf8').trim();
	if (text.startsWith(stamp) || text.startsWith(list)) continue;
	writeFileSync(f, text.startsWith('{') ? stamp + text.slice(1) : `${list}${text.slice(1)}`);
}
console.log(`stamp: ${files.length} data files say they are from build ${version}`);
