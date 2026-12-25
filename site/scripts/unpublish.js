// Takes the pipeline's working files out of the built site (#170). The pages load small files made from
// them (src/routes/[district]/[file].json, src/routes/shapes.json), so nobody would ever ask for these. The build itself
// reads them from static/data, and the deploy keeps them with that run (v2-deploy.yml).
import { readFileSync, rmSync } from 'node:fs';

const DATA = 'build/data';
const files = ['districts.geojson', 'address/index.json'];
for (const d of Object.keys(JSON.parse(readFileSync(`${DATA}/manifest.json`, 'utf8')).districts)) files.push(...['list.json', 'points.geojson', 'points-311.geojson'].map((f) => `${d}/${f}`));
for (const f of files) rmSync(`${DATA}/${f}`); // fails if one is missing: then this list is out of date
console.log(`unpublish: ${files.length} working files left out of the site`);
