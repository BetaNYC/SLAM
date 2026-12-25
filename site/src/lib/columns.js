// 311 complaints on a tilted map (#142): one column per spot, one disk per complaint, no limit, and the same
// size on the screen at every zoom. The deepest spot in the city has over 3,400 complaints, so the columns are
// drawn by the graphics card in one MapLibre custom layer, not as a map layer per level.
// API: https://maplibre.org/maplibre-gl-js/docs/API/interfaces/CustomLayerInterface/ (MapLibre GL JS 6.16, WebGL 2).
//
// A column's disks are sorted by kind, so each kind is one run of color: a column is at most four pieces.
import { C311_GROUPS, c311Group } from './format.js';
import { groupByPoint } from './c311Display.js';

/** @typedef {{lon: number, lat: number, n: number, runs: number[], s: string, x?: number, y?: number}} Column
 * `runs`: how many of each kind, in C311_GROUPS order, bottom first. `x`, `y`: set by the layer. */

/** One column per spot. @param {{features: any[]}} fc points-311.geojson, or part of it @returns {Column[]} */
export function columnsFrom(fc) {
	return groupByPoint(fc).map((p) => {
		const runs = C311_GROUPS.map(() => 0);
		for (const it of p.items) runs[C311_GROUPS.indexOf(c311Group(it.t))]++;
		return { lon: p.coords[0], lat: p.coords[1], n: p.items.length, runs, s: p.items.find((it) => it.s)?.s ?? '' };
	});
}

/** The tallest column takes this much of the map's height once "See whole tower" squeezes it. */
export const WHOLE = 0.3;
/** A disk's thickness in pixels, on a map this many pixels tall. @param {number} h */
export const diskPx = (h) => Math.min(5, Math.max(2.5, h / 160));
/** Is the tallest column taller than "See whole tower" would make it? @param {number} most @param {number} h */
export const tooTall = (most, h) => most * diskPx(h) > WHOLE * h;

const SIDES = 16;
const VERTEX = `#version 300 es
in vec4 a_corner; in vec2 a_at; in vec2 a_run; in vec3 a_color;
uniform mat4 u_matrix; uniform float u_radius, u_step;
out float v_level; out vec3 v_color; flat out float v_top; out float v_light;
void main() {
	float level = mix(a_run.x, a_run.y, a_corner.z);
	v_level = level; v_color = a_color; v_top = a_corner.w;
	v_light = 0.86 + 0.14 * dot(a_corner.xy, vec2(-0.6, 0.8));
	gl_Position = u_matrix * vec4(a_at + a_corner.xy * u_radius, level * u_step, 1.0);
}`;
// A dark seam between disks, which fades when the disks get too thin to see.
const FRAGMENT = `#version 300 es
precision highp float;
in float v_level; in vec3 v_color; flat in float v_top; in float v_light;
uniform float u_seam; out vec4 color;
void main() {
	float seam = v_top > 0.5 ? 1.0 : mix(0.89, fract(v_level) > 0.72 ? 0.62 : 1.0, u_seam);
	color = vec4(v_color * seam * (v_top > 0.5 ? 1.12 : v_light), 1.0);
}`;

/** @param {string} hex */
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

/**
 * The layer. `whole()` says how squeezed the columns are now, 0 (big disks) to 1 (the tallest fits).
 * @param {any} MercatorCoordinate from maplibre-gl @param {string} id @param {() => number} whole
 */
export function columnLayer(MercatorCoordinate, id, whole) {
	const palette = C311_GROUPS.map((g) => rgb(g.color));
	/** @type {any} */ let map;
	/** @type {WebGL2RenderingContext} */ let gl;
	/** @type {WebGLProgram} */ let program;
	/** @type {WebGLVertexArrayObject} */ let shape;
	/** @type {WebGLBuffer} */ let pieces;
	/** @type {Record<string, WebGLUniformLocation | null>} */ let uniform = {};
	/** @type {Column[]} */ let list = [];
	let most = 0, count = 0, dirty = false;
	let origin = { x: 0, y: 0 };
	/** What was drawn last: the matrix, a disk's radius in pixels and its thickness on the map. @type {{m: number[], r: number, step: number} | null} */
	let last = null;

	/** Where a column's foot and top are on the screen, [x, y, depth] each, or null when it is behind the viewer. A
	 * very tall column rises past the viewer's eye, so its top is taken just before that. @param {Column} c */
	function ends(c) {
		if (!last) return null;
		const { m, step } = last;
		const { clientWidth: W, clientHeight: H } = map.getCanvas();
		const at = (/** @type {number} */ k, /** @type {number} */ z) => m[k] * /** @type {number} */ (c.x) + m[4 + k] * /** @type {number} */ (c.y) + m[8 + k] * z + m[12 + k];
		const to = (/** @type {number} */ z) => {
			const w = at(3, z);
			return [((at(0, z) / w + 1) * W) / 2, ((1 - at(1, z) / w) * H) / 2, w];
		};
		const w0 = at(3, 0);
		return w0 > 0 ? { foot: to(0), top: to(Math.min(c.n * step, m[11] < 0 ? (0.8 * w0) / -m[11] : Infinity)) } : null;
	}

	return {
		id,
		type: /** @type {const} */ ('custom'),
		renderingMode: /** @type {const} */ ('3d'),
		/** @param {Column[]} columns */
		set(columns) {
			list = columns;
			most = columns.reduce((m, c) => Math.max(m, c.n), 0);
			dirty = true;
			map?.triggerRepaint();
		},
		/** The tallest column. */
		get most() {
			return most;
		},
		/** @param {any} m @param {WebGL2RenderingContext} g */
		onAdd(m, g) {
			map = m;
			gl = g;
			const part = (/** @type {number} */ kind, /** @type {string} */ source) => {
				const s = /** @type {WebGLShader} */ (gl.createShader(kind));
				gl.shaderSource(s, source);
				gl.compileShader(s);
				return s;
			};
			program = gl.createProgram();
			gl.attachShader(program, part(gl.VERTEX_SHADER, VERTEX));
			gl.attachShader(program, part(gl.FRAGMENT_SHADER, FRAGMENT));
			gl.linkProgram(program);
			if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`311 columns: ${gl.getProgramInfoLog(program)}`);
			uniform = Object.fromEntries(['u_matrix', 'u_radius', 'u_step', 'u_seam'].map((k) => [k, gl.getUniformLocation(program, k)]));
			// One drum: its side, then its lid. Each corner is x, y, top or bottom, lid or side.
			const corners = [];
			const rim = (/** @type {number} */ i) => [Math.cos((2 * Math.PI * i) / SIDES), Math.sin((2 * Math.PI * i) / SIDES)];
			for (let i = 0; i < SIDES; i++) {
				const [a, b] = [rim(i), rim(i + 1)];
				corners.push(...a, 0, 0, ...b, 0, 0, ...a, 1, 0, ...a, 1, 0, ...b, 0, 0, ...b, 1, 0, 0, 0, 1, 1, ...a, 1, 1, ...b, 1, 1);
			}
			shape = gl.createVertexArray();
			gl.bindVertexArray(shape);
			const attribute = (/** @type {string} */ name, /** @type {number} */ size, /** @type {number} */ stride, /** @type {number} */ offset, /** @type {number} */ each) => {
				const at = gl.getAttribLocation(program, name);
				gl.enableVertexAttribArray(at);
				gl.vertexAttribPointer(at, size, gl.FLOAT, false, stride, offset);
				gl.vertexAttribDivisor(at, each);
			};
			gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
			gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(corners), gl.STATIC_DRAW);
			attribute('a_corner', 4, 0, 0, 0);
			pieces = gl.createBuffer();
			gl.bindBuffer(gl.ARRAY_BUFFER, pieces);
			attribute('a_at', 2, 28, 0, 1);
			attribute('a_run', 2, 28, 8, 1);
			attribute('a_color', 3, 28, 16, 1);
			gl.bindVertexArray(null);
			dirty = true;
		},
		/** @param {WebGL2RenderingContext} _ @param {any} args */
		render(_, args) {
			if (dirty) {
				// Positions are kept relative to the first column: whole-world numbers are too coarse for the card.
				const o = [];
				for (const [i, c] of list.entries()) {
					const p = MercatorCoordinate.fromLngLat([c.lon, c.lat]);
					if (!i) origin = { x: p.x, y: p.y };
					c.x = p.x - origin.x;
					c.y = p.y - origin.y;
					let from = 0;
					for (const [k, n] of c.runs.entries()) {
						if (n) o.push(c.x, c.y, from, from + n, ...palette[k]);
						from += n;
					}
				}
				gl.bindBuffer(gl.ARRAY_BUFFER, pieces);
				gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(o), gl.STATIC_DRAW);
				count = o.length / 7;
				dirty = false;
			}
			last = null;
			if (!count) return;
			const M = args.defaultProjectionData.mainMatrix;
			const m = /** @type {number[]} */ (Array.from(M));
			for (let i = 0; i < 4; i++) m[12 + i] = M[i] * origin.x + M[4 + i] * origin.y + M[12 + i];
			const h = map.getCanvas().clientHeight;
			const world = 512 * 2 ** map.getZoom();
			const t = whole();
			const thick = diskPx(h) * Math.min(1, (WHOLE * h) / (most * diskPx(h) || 1)) ** (t * t * (3 - 2 * t));
			const radius = Math.min(7, Math.max(5, h / 110));
			last = { m, r: radius, step: thick / world };
			gl.useProgram(program);
			gl.bindVertexArray(shape);
			gl.uniformMatrix4fv(uniform.u_matrix, false, new Float32Array(m));
			gl.uniform1f(uniform.u_radius, radius / world);
			gl.uniform1f(uniform.u_step, thick / world);
			gl.uniform1f(uniform.u_seam, Math.max(0, Math.min(1, thick - 1)));
			gl.enable(gl.DEPTH_TEST);
			gl.depthFunc(gl.LEQUAL);
			gl.depthMask(true);
			gl.disable(gl.BLEND);
			gl.disable(gl.CULL_FACE);
			gl.drawArraysInstanced(gl.TRIANGLES, 0, SIDES * 9, count);
			gl.bindVertexArray(null);
		},
		ends,
		/** The front column under a point on the screen. @param {number} x @param {number} y @param {number} slop how far off a finger may be @returns {Column | null} */
		hit(x, y, slop) {
			if (!last) return null;
			let best = null, score = Infinity;
			for (const c of list) {
				const e = ends(c);
				if (!e) continue;
				const [ax, ay, depth] = e.foot, [bx, by] = e.top;
				const long = (bx - ax) ** 2 + (by - ay) ** 2;
				const t = long ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / long)) : 0;
				const off = Math.max(0, Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)) - last.r);
				if (off <= slop && off * 1e6 + depth < score) [best, score] = [c, off * 1e6 + depth];
			}
			return best;
		}
	};
}

/** @typedef {{c: Column, x: number, y: number, past: boolean}} Tag */

/**
 * Where to write the number of the tallest columns on screen: at a column's top, or at the edge of the map when
 * the column goes on past it. None under `keepOff` boxes (the bar, the buttons), none on top of another.
 * @param {Column[]} tall the columns, tallest first @param {(c: Column) => {foot: number[], top: number[]} | null} ends
 * @param {{w: number, h: number}} size @param {{left: number, top: number, right: number, bottom: number}[]} keepOff
 * @returns {Tag[]}
 */
export function placeTags(tall, ends, { w, h }, keepOff, max = 5) {
	/** @type {Tag[]} */
	const out = [];
	for (const c of tall) {
		if (out.length === max) break;
		const e = ends(c);
		if (!e) continue;
		const [fx, fy] = e.foot, [tx, ty] = e.top;
		if (fy < 0 || fx < -40 || fx > w + 40) continue;
		const xAt = (/** @type {number} */ y) => fx + ((tx - fx) * (fy - y)) / Math.max(1, fy - ty);
		const y = Math.max(22, ty - 12); // a tag is 44px tall
		const x = xAt(y);
		if (y > h - 20 || y > fy || x < 24 || x > w - 24) continue;
		if (keepOff.some((b) => b.left - 40 < x && x < b.right + 40 && b.top - 16 < y && y < b.bottom + 16)) continue;
		if (out.some((o) => Math.abs(o.x - x) < 58 && Math.abs(o.y - y) < 48)) continue;
		out.push({ c, x, y, past: y > ty });
	}
	return out;
}
