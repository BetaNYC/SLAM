// 311 complaints. On a flat map: a circle for each spot, sized by count, or a dot each. On a tilted one: columns.
// See ground.js for add and update.
import { c311DotPaint, groupColorExpr, pointSummaries, sizedRadiusExpr } from '../c311Display.js';
import { columnsFrom } from '../columns.js';
import { columnLayer, diskSize, tooTall } from '../core/columns.js';
import { C311_GROUPS } from '../format.js';
import { DOT_EDGE, fc, show } from './ground.js';

export function callSpots() {
	/** @type {any} */ let map;
	/** @type {any} */ let last;
	let mode = '';
	/** @type {any[]} */ let spots = [];
	return {
		/** The circles, one for each spot. */
		get spots() {
			return spots;
		},
		/** @param {any} m @param {import('./ground.js').Look} look */
		add(m, { font }) {
			map = m;
			map.addSource('c311', { type: 'geojson', data: fc([]), generateId: true });
			map.addSource('c311-each', { type: 'geojson', data: fc([]), generateId: true });
			map.addLayer({ id: 'c311-each', type: 'circle', source: 'c311-each', paint: c311DotPaint() });
			map.addLayer({ id: 'c311', type: 'circle', source: 'c311', paint: { 'circle-radius': sizedRadiusExpr(), 'circle-color': groupColorExpr(), 'circle-opacity': 0.8, 'circle-stroke-color': DOT_EDGE, 'circle-stroke-width': 1 } });
			map.addLayer({ id: 'c311-n', type: 'symbol', source: 'c311', filter: ['>=', ['get', 'n'], 10], layout: { 'text-field': ['to-string', ['get', 'n']], 'text-font': font, 'text-size': 11, 'text-allow-overlap': true, 'text-ignore-placement': true }, paint: { 'text-color': '#fff', 'text-halo-color': '#1f2937', 'text-halo-width': 1.2 } });
		},
		/** @param {import('./ground.js').Now} now */
		update({ shown, dots, up }) {
			if (shown !== last) {
				const all = pointSummaries({ features: shown });
				spots = all.features;
				map.getSource('c311').setData(all);
			}
			if (shown !== last || dots !== mode) map.getSource('c311-each').setData(fc(dots === 'dots' ? shown : []));
			last = shown;
			mode = dots;
			for (const id of ['c311', 'c311-n']) show(map, id, !up && dots !== 'dots');
			show(map, 'c311-each', !up && dots === 'dots');
		}
	};
}

/** @param {() => boolean} calm no moving pictures, please */
export function callColumns(calm) {
	/** @type {any} */ let map;
	/** @type {ReturnType<typeof columnLayer>} */ let layer;
	/** The complaints the columns were last built from. @type {any} */ let built = null;
	/** @type {import('../columns.js').Column[]} */ let tallest = [];
	/** @type {import('../columns.js').Column | undefined} */ let top;
	/** @type {import('./ground.js').Now | null} */ let last = null;
	/** Squeeze every column until the tallest fits, how far along that is (0 to 1), and when it was last worked out. */
	let whole = false, squeeze = 0, looked = 0;

	function put() {
		layer = columnLayer({
			id: 'columns',
			colors: C311_GROUPS.map((g) => g.color),
			size(most, h) {
				const now = performance.now(), step = Math.min(50, now - looked) / 600, goal = whole ? 1 : 0;
				looked = now;
				if (squeeze !== goal) {
					squeeze = calm() ? goal : whole ? Math.min(1, squeeze + step) : Math.max(0, squeeze - step);
					map.triggerRepaint();
				}
				return diskSize(most, h, squeeze);
			}
		});
		built = null;
		map.addLayer(layer);
	}
	/** @param {import('./ground.js').Now} now */
	function update(now) {
		last = now;
		if (now.up && built !== now.shown) {
			built = now.shown;
			const list = columnsFrom({ features: now.shown });
			layer.set(list);
			tallest = list.filter((x) => x.n > 50).sort((x, y) => y.n - x.n).slice(0, 60);
			top = list.find((x) => x.n === layer.most);
		}
		show(map, 'columns', now.up);
	}
	return {
		/** @param {any} m */
		add(m) {
			map = m;
			put();
		},
		update,
		/** A new street map cannot carry our own kind of layer along: put it back. */
		again() {
			if (!map?.getSource('c311') || map.getLayer('columns')) return;
			put();
			if (last) update(last);
		},
		/** @param {boolean} yes @param {boolean} [now] at once, as when a link opens */
		squeezeAll(yes, now = false) {
			whole = yes;
			if (now) squeeze = yes ? 1 : 0;
			looked = performance.now();
			map?.triggerRepaint();
		},
		/** The map is too short to show the tallest column. @param {number} h the map's height */
		tooTall: (h) => !!last?.up && tooTall(layer.most, h),
		/** The tallest column. */
		get top() {
			return top;
		},
		/** The columns with a number, tallest first. */
		get tallest() {
			return tallest;
		},
		ends: (/** @type {import('../columns.js').Column} */ c) => layer.ends(c),
		hit: (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ slop) => layer.hit(x, y, slop)
	};
}
