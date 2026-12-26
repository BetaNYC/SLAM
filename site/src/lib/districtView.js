// The map of one district: its layers, its tilt and what a tap finds. It keeps no records of its own: the page says
// how things are now (update) and is told what to show around the map (`tell`).
// MapLibre GL JS 6.16 API used: Map, Marker, easeTo, jumpTo, queryRenderedFeatures, project
// (https://maplibre.org/maplibre-gl-js/docs/API/).
import { asPlace, asRecord, asSpot } from './cards.js';
import { bounds, PIN } from './cityMap.js';
import { placeTags } from './columns.js';
import { chipView } from './core/piles.js';
import { distanceM } from './core/shapes.js';
import { callColumns, callSpots } from './layers/calls.js';
import { placeDots, recordDots } from './layers/dots.js';
import { districtLine, neighbors, pickedRing } from './layers/ground.js';
import { ringLines } from './layers/ringLines.js';
import { drawn, streetMap } from './streetMap.js';

/** How far "3D" tilts and turns the map. */
const TILT = { pitch: 55, bearing: -20 };
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** @typedef {import('./layers/ground.js').Now} Now
 * @typedef {{note: (line: string) => void, up: (yes: boolean) => void, tall: (yes: boolean) => void, tags: (list: import('./columns.js').Tag[]) => void, room: () => any, keepOff: () => {left: number, top: number, right: number, bottom: number}[], width: () => number}} Tell
 * `room`: space to leave around what the map shows. `keepOff`: boxes no number may be under. `width`: how much of the map no browser button covers. */

/**
 * @param {Awaited<ReturnType<typeof import('./streetMap.js').streetFiles>>} files @param {HTMLElement} container
 * @param {any} outline the district's own, a GeoJSON feature @param {Tell} tell
 */
export function districtView(files, container, outline, tell) {
	const { ml } = files;
	const spots = callSpots(), columns = callColumns(calm);
	const layers = [neighbors(), districtLine(), ringLines(), spots, placeDots(), recordDots(), pickedRing(), columns];
	const street = streetMap(files, { container, bounds: bounds([outline.geometry]), fitBoundsOptions: { padding: tell.room() }, minZoom: 9 }, {
		note: tell.note,
		// The columns are our own kind of layer, which a style cannot carry over.
		swapped: (m) => m.on('styledata', () => columns.again())
	});
	const { map } = street;
	/** Every street is drawn. */
	const streets = new Promise((ok) => map.once('load', ok));
	/** @type {Now | null} */ let now = null;
	let up = false, tagged = false;

	/** Circles on a flat map, columns on a tilted one. */
	function stand() {
		if (!now) return;
		const was = up;
		up = chipView(map.getPitch(), up ? '3d' : 'flat') === '3d';
		if (up !== was) {
			now = { ...now, up };
			for (const l of layers) l.update(now);
			tell.up(up);
		}
		tell.tall(columns.tooTall(container.clientHeight));
		if (!up) tag([]);
	}
	/** @param {import('./columns.js').Tag[]} list */
	function tag(list) {
		if (list.length || tagged) tell.tags(list);
		tagged = list.length > 0;
	}
	/** The numbers on the tallest columns follow the map. */
	function placeNumbers() {
		if (up) tag(placeTags(columns.tallest, columns.ends, { w: tell.width(), h: container.clientHeight }, tell.keepOff()));
	}

	/** What is under a point on the map: records first, then places, then 311, then another district.
	 * @param {{x: number, y: number}} p @param {number} slop how far off a finger may be @returns {import('./cards.js').Sel | null} */
	function under(p, slop) {
		if (!now) return null;
		const { records, places, shown } = now;
		/** @param {string} id @param {any[]} list */
		const closest = (id, list) => {
			if (map.getLayoutProperty(id, 'visibility') === 'none') return null;
			const d = (/** @type {any} */ f) => {
				const q = map.project(f.geometry.coordinates);
				return Math.hypot(q.x - p.x, q.y - p.y);
			};
			const hit = map.queryRenderedFeatures([[p.x - slop, p.y - slop], [p.x + slop, p.y + slop]], { layers: [id] }).sort((/** @type {any} */ a, /** @type {any} */ b) => d(a) - d(b))[0];
			// The map draws from tiles, with coordinates up to a few meters off: use the list's own feature.
			const f = hit && list[hit.id];
			return f && distanceM(f.geometry.coordinates[0], f.geometry.coordinates[1], hit.geometry.coordinates[0], hit.geometry.coordinates[1]) < 10 ? f : null;
		};
		const r = closest('records', records);
		if (r) return asRecord(r);
		const s = closest('sw', places);
		if (s) return asPlace(s);
		const col = up ? columns.hit(p.x, p.y, slop) : null;
		if (col) return asSpot(shown, [col.lon, col.lat]);
		const n = closest('c311', spots.spots);
		if (n) return { kind: 'c311point', aid: n.properties.aid || undefined, at: n.geometry.coordinates };
		// Dots at one spot are drawn one on another, so a dot opens its whole spot.
		const e = closest('c311-each', shown);
		if (e) return asSpot(shown, e.geometry.coordinates);
		const o = map.queryRenderedFeatures(p, { layers: ['others'] })[0];
		return o ? { kind: 'area', props: { slug: o.properties.slug } } : null;
	}

	return {
		map,
		Marker: ml.Marker,
		/** Our own layers can go on. */
		styled: street.styled,
		streets,
		/** Put the layers on, and start where a link says. @param {import('./rings.js').RingFt} ringFt @param {Omit<Now, 'up'>} first
		 * @param {import('./mapState.js').MapState} link @param {[number, number] | null} pin a searched address */
		start(ringFt, first, link, pin) {
			for (const l of layers) l.add(map, { outline, font: street.font(), ringFt });
			if (pin) new ml.Marker({ color: PIN }).setLngLat(pin).addTo(map);
			if (link.view) map.jumpTo({ center: [link.view.lon, link.view.lat], zoom: link.view.z, pitch: link.view.pitch ?? 0, bearing: link.view.bearing ?? 0 });
			else if (pin) map.jumpTo({ center: pin, zoom: 17 });
			columns.squeezeAll(link.whole, true);
			now = { ...first, up };
			for (const l of layers) l.update(now);
			stand();
			map.on('pitch', stand);
			map.on('resize', stand);
			map.on('render', placeNumbers);
			map.on('mousemove', (/** @type {any} */ e) => (map.getCanvas().style.cursor = under(e.point, 4) ? 'pointer' : ''));
			return drawn(map, ['records', 'c311']);
		},
		/** Show how things are now. @param {Omit<Now, 'up'>} next */
		update(next) {
			if (!now) return;
			now = { ...next, up };
			for (const l of layers) l.update(now);
			stand();
		},
		under,
		placeNumbers,
		/** Tilt a flat map, or lay a tilted one flat. Says which it will be. */
		tilt() {
			const flat = map.getPitch() < 10;
			map.easeTo({ pitch: flat ? TILT.pitch : 0, bearing: flat ? TILT.bearing : 0, duration: calm() ? 0 : 900 });
			return flat;
		},
		/** "See whole tower": squeeze every disk alike until the tallest column fits, and bring it on screen. Gives back
		 * that column, if there is one. @param {boolean} whole */
		seeWhole(whole) {
			columns.squeezeAll(whole);
			const top = columns.tallest[0];
			if (!whole || !top) return null;
			const h = container.clientHeight;
			map.easeTo({ center: [top.lon, top.lat], offset: [0, Math.min(h * 0.25, h / 2 - 80)], duration: calm() ? 0 : 600 });
			return top;
		}
	};
}
