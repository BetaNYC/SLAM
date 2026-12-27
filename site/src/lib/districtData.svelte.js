// One district's records on the map page: what is loaded, what is switched on, and the counts that follow from both.
// Everything is counted here in memory, from the small files (#lib/districtFiles.js). It knows nothing of the map.
import { CALLS, RECORDS, unpack } from './dotFile.js';
import { C311_GROUPS, c311Group } from './format.js';
import { MAP_DEFAULTS, toggles } from './mapState.js';
import { monthName, monthsBetween, perMonth, unfinished } from './months.js';
import { DRAW, expiringDatesSoon, nycToday } from './records.js';
import { load, sayWhy } from './siteData.js';

export const MISSED = 'Those places did not load. Please try the switch again.';

/** A ring needs its schools and houses of worship. An older link can ask for the rings alone. @param {Record<string, boolean>} t */
export const withPlaces = (t) => ((t.rings_liquor || t.rings_cannabis) && !t.school && !t.worship ? { ...t, school: true, worship: true } : t);

export class DistrictData {
	/** Every switch in Map options. */
	on = $state(toggles(MAP_DEFAULTS.on));
	/** How a flat map shows 311: "sized" circles or "dots". */
	dots = $state(MAP_DEFAULTS.c311);
	from = $state(0);
	to = $state(1e6);
	/** Every 311 complaint, record and place that is loaded, as GeoJSON points. @type {any[]} */
	calls = $state.raw([]);
	/** @type {any[]} */
	records = $state.raw([]);
	/** @type {any[]} */
	places = $state.raw([]);
	/** The totals are ready. */
	loaded = $state(false);
	/** Active liquor licenses that come up for renewal in the next six months. */
	expiring = $state(0);
	#past = false;
	#places = false;
	/** The first files. Whatever is asked for later waits for them, so they cannot overwrite it. @type {Promise<any>} */
	first = Promise.resolve();

	/** @param {string} slug @param {any} manifest */
	constructor(slug, manifest) {
		this.slug = slug;
		this.months = monthsBetween(manifest.complaints_311.start, manifest.complaints_311.through);
		/** The newest month is not over. */
		this.part = unfinished(manifest.complaints_311.through);
	}

	end = $derived(Math.min(this.to, this.months.length - 1));
	span = $derived(this.from === this.end ? monthName(this.months[this.from]) : `${monthName(this.months[this.from])} to ${monthName(this.months[this.end])}`);
	inDates = $derived(this.calls.filter((f) => f.properties.d.slice(0, 7) >= this.months[this.from] && f.properties.d.slice(0, 7) <= this.months[this.end]));
	/** The complaints on the map: in the dates, and of a kind that is on. */
	shown = $derived(this.inDates.filter((f) => this.on[c311Group(f.properties.t).key]));
	kinds = $derived(Object.fromEntries(C311_GROUPS.map((g) => [g.key, this.inDates.filter((f) => c311Group(f.properties.t) === g).length])));
	bars = $derived(perMonth(this.months, this.calls.filter((f) => this.on[c311Group(f.properties.t).key])));
	/** How many of each record have a spot on the map. */
	mapped = $derived(Object.fromEntries(DRAW.map((k) => [k, this.records.filter((f) => f.properties.source === k).length])));

	needsPlaces = () => ['school', 'worship', 'religious', 'rings_liquor', 'rings_cannabis'].some((k) => this.on[k]);

	/** Start from a link, then saved choices, then the defaults (#75). @param {import('./mapState.js').MapState} link @param {{on: string[], c311: string | null} | null} saved */
	open(link, saved) {
		this.on = withPlaces(toggles(link.on ?? saved?.on ?? MAP_DEFAULTS.on));
		this.dots = link.c311 ?? saved?.c311 ?? MAP_DEFAULTS.c311;
		const month = (/** @type {string | null} */ k, /** @type {number} */ none) => (k && this.months.includes(k) ? this.months.indexOf(k) : none);
		this.from = month(link.from, 0);
		this.to = month(link.to, this.months.length - 1);
		if (this.from > this.to) [this.from, this.to] = [0, this.months.length - 1];
		this.first = this.#begin(this.on.liquor_inactive || link.pick?.kind === 'rec' || !!link.sel, this.needsPlaces() || link.pick?.kind === 'sw');
		this.first.catch(() => {}); // handled where it is awaited
	}

	/** @param {boolean} past @param {boolean} places */
	async #begin(past, places) {
		const [dots, c311, old, sw] = await Promise.all([load(`${this.slug}/dots.json`), load(`${this.slug}/c311.json`), past ? load(`${this.slug}/past.json`) : null, places ? load(`data/${this.slug}/schools-worship.geojson`) : null]);
		this.#past = past;
		this.#places = places;
		this.records = [...unpack(dots, RECORDS), ...(old ? unpack(old, RECORDS) : [])];
		this.expiring = expiringDatesSoon(dots.expiring_dates ?? [], nycToday());
		this.calls = unpack(c311, CALLS);
		if (sw) this.places = sw.features;
		this.loaded = true;
	}

	/** Past licenses, only when someone wants them. */
	async #ensurePast() {
		if (this.#past) return;
		const [old] = await Promise.all([load(`${this.slug}/past.json`), this.first]);
		if (this.#past) return;
		this.#past = true;
		this.records = [...this.records, ...unpack(old, RECORDS)];
	}

	/** Schools and houses of worship, only when someone wants them. */
	async #ensurePlaces() {
		if (this.#places) return;
		const [sw] = await Promise.all([load(`data/${this.slug}/schools-worship.geojson`), this.first]);
		this.#places = true;
		this.places = sw.features;
	}

	/** After a switch: rings need their places, places take their rings along, and what is on is loaded. `say` gets the
	 * words for it. @param {string} k @param {(words: string) => void} say */
	async flip(k, say) {
		const on = this.on;
		say('');
		if (k.startsWith('rings_') && on[k] && !on.school && !on.worship) {
			on.school = on.worship = true;
			say('Schools and houses of worship are on now too.');
		} else if ((k === 'school' || k === 'worship') && !on.school && !on.worship && (on.rings_liquor || on.rings_cannabis)) {
			on.rings_liquor = on.rings_cannabis = false;
			say('The distance rings are off now too.');
		}
		// Never a switch that is on with nothing drawn. Each file answers for its own switches only.
		await Promise.all([
			on.liquor_inactive && this.#ensurePast().catch((err) => {
				on.liquor_inactive = false;
				say(sayWhy(err, MISSED));
			}),
			this.needsPlaces() && this.#ensurePlaces().catch((err) => {
				on.school = on.worship = on.religious = on.rings_liquor = on.rings_cannabis = false;
				say(sayWhy(err, MISSED));
			})
		]);
	}

	/** @param {number} a @param {number} b */
	pickMonths(a, b) {
		[this.from, this.to] = a <= b ? [a, b] : [b, a];
	}

	/** Layers, 311 style and dates as the map first opens (#114). */
	reset() {
		this.on = toggles(MAP_DEFAULTS.on);
		this.dots = MAP_DEFAULTS.c311;
		[this.from, this.to] = [0, this.months.length - 1];
	}
}
