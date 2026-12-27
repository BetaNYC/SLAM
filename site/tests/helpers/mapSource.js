// The district map's own source, wherever its parts live, for tests that read the code: colors, words and defaults.
// The shared core shows no words and is not SLAM's to change, so it is not here.
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const all = (/** @type {string} */ dir) => (existsSync(dir) ? readdirSync(dir).sort().map((f) => `${dir}/${f}`) : []);
export const MAP_FILES = [
	'src/routes/[district]/map/+page.svelte',
	...all('src/lib/district'),
	...['districtData.svelte.js', 'districtView.js', 'cards.js', 'columns.js'].map((f) => `src/lib/${f}`),
	...all('src/lib/layers').filter((f) => !f.endsWith('cityAreas.js')) // the front page's
];
/** With the styles both maps share. */
export const mapSource = () => [...MAP_FILES, 'src/lib/fullmap.css'].map((f) => readFileSync(f, 'utf8')).join('\n');
/** The code alone, without the pages' markup and styles. */
export const mapScript = () => MAP_FILES.map((f) => readFileSync(f, 'utf8').split('</script>')[0]).join('\n');
