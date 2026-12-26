// Takes the pipeline's working files out of the built site (#170). The pages load small files made from
// them (src/routes/[district]/[file].json, src/routes/shapes.json), so nobody would ever ask for these. The build itself
// reads them from static/data, and the deploy keeps them with that run (v2-deploy.yml).
// Not yet each district's list.json, points.geojson and points-311.geojson: a page of release 1.1 that is still open, or
// in a browser's cache, asks for them. They go two weeks after 2.0 is live (#175).
import { rmSync } from 'node:fs';

const DATA = 'build/data';
const files = ['districts.geojson', 'address/index.json'];
for (const f of files) rmSync(`${DATA}/${f}`); // fails if one is missing: then this list is out of date
console.log(`unpublish: ${files.length} working files left out of the site`);
