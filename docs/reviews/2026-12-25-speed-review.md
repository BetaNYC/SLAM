# SLAM Speed, Deploy, and Modularity Review (2026-12-25)

## Recommendation: Option A — Keep SLAM's code and fix its four biggest costs

**Keep SLAM's architecture and codebase (Option A). Do not rebuild (Option B).**

SLAM is already the fastest of the four BetaNYC maps because its Python + DuckDB spatial pipeline (`pipeline/build.py`) precomputes static per-district and per-address files, leaving zero database engine or WebAssembly in the browser. On a throttled phone (390×844, 1.6 Mbps, 150 ms RTT, 4× CPU), the live front page reaches first paint in **1.24 s** and finishes in **8.22 s** (**0.93 s** on repeat visit), and the largest address page (`/address/?id=1082908`, 153 KB raw / 8 KB gzip) is usable in **1.49 s** (**0.29 s** repeat). Interactive filtering on the busiest 311 district (`bk-cd1`, 18,963 complaints) takes **86 ms** on a phone, and 3D WebGL2 instanced columns (`site/src/lib/columns.js`) stand up in **167 ms**.

| Criterion | Option A: Keep & fix targeted costs | Option B: Full or partial rebuild |
|---|---|---|
| Worst district list (`/mn-cd5/`, phone) | **4.15 s → 2.69 s** usable (**proven locally**); HTML 5.25 → 3.61 MB | Same static architecture; no structural gain over Option A |
| Worst district map (`/mn-cd5/map/`, phone) | **9.51 s → 7.79 s** usable (**proven locally**); ~6.0–6.5 s estimated with MapLibre preload + compact 311 | Same MapLibre + City basemap floor (~511 KB basemap + ~294 KB MapLibre + ~148 KB worker) |
| All-layers toggle (`/bk-cd1/map/`, phone) | **1,097 ms → 543 ms** (**proven locally**, 2.0× faster) | Same client-side filtering/rendering work |
| Push-to-live deploy time | **13–17 min → ~2–3 min** (reuse nightly data on code pushes + cache Chromium, estimated) | Unchanged unless deploy workflow is split the same way |
| Published site size (vs 1 GB Pages limit) | **455.7 MB → ~429 MB** (proven) → **~260 MB** with dead-file cleanup & compact 311 (estimated) | Same 27,045 address JSONs unless moved to an API |
| Effort & regression risk | **Low–medium** (surgical edits; 236 unit tests + 52 Playwright/axe checks pass) | **High** (re-implementing ~11,400 lines of tested domain rules, PAD matching, WCAG 2.2 AA) |

---

## Worst Pages & Where Phone Time Goes

1. **Busiest district list — `/mn-cd5/` (Midtown–Flatiron–Union Square):** Live phone `measure.py` FCP/LCP is **4.77 s**, done **5.84 s**, TBT **0.32–0.34 s** (even on repeat visits!). `site/src/routes/[district]/+page.server.js:14` passes the entire 3.03 MB `list.json` into SvelteKit's `load()`, so `mn-cd5/index.html` is **5.25 MB raw (632 KB gzip)**: 2.45 MB of SSR table HTML (2,709 pending + active rows) plus **2.79 MB** of inline `<script>` data for tabs that are not even rendered on load (2,103 inactive liquor licenses, 3,143 restaurants, 252 events, 200 311 rows, 112 schools/worship). It also writes a duplicate 2.57 MB `mn-cd5/__data.json`.
2. **Busiest district maps — `/mn-cd5/map/` (2,548 active + 2,103 inactive liquor) and `/bk-cd1/map/` (18,963 311 complaints):** Live phone `measure.py` done is **11.62 s** (1.94 MB) and **11.23 s** (1.87 MB); usable time (`Map loaded`) is **9.84 s** and **9.33 s**. Resource waterfalls show three self-inflicted costs:
   - **Giant `Promise.all` waterfall (`site/src/routes/[district]/map/+page.svelte:190-198`):** `new ml.Map()` waits until `list.json` (458 KB gzip in `mn-cd5`), `points-311.geojson` (222 KB gzip in `bk-cd1`), `schools-worship.geojson`, `maplibre-gl` (298 KB), and `chooseBasemap()` all finish — leaving `maplibre-gl-worker.js` (149 KB), `sprite@2x.png` (257 KB PNG, **3.15 s** on slow 4G), vector tiles, and fonts idle for **4.5–5.0 s**.
   - **Over-fetching unused data:** The map loads `list.json` (3.03 MB raw) instead of a slim active-records file, and eagerly loads `schools-worship.geojson` even though all five place/ring toggles start OFF.
   - **Unmemoized `paint()` (`site/src/routes/[district]/map/+page.svelte:264-268`):** Every non-311 checkbox toggle recomputes `pointSummaries()` across all 18,963 311 features and re-uploads GeoJSON to the worker, pushing all-layers toggling to **1,047 ms** on phone.
3. **3D & "See whole tower":** Already fast. `site/src/lib/columns.js` renders unlimited disks in one instanced WebGL2 draw call: **167 ms** to enter 3D and **109 ms** for "See whole tower" on `/bk-cd1/map/` (phone, 18,963 complaints).
4. **Largest address page — `/address/?id=1082908` (153 KB raw / 8 KB gzip):** Live phone `measure.py` done **2.38 s** (0.13 MB), usable **1.49 s** (real heading painted after JSON fetch), repeat **0.29 s**. No bottleneck.

*Comparison to `BASELINE.md`:* Live phone medians match closely (front page 1.24 s / 8.22 s / 1.30 MB vs 1.2 s / 8.3 s / 1.30 MB; `bk-cd9/map` 1.42 s / 9.25 s / 1.43 MB vs 1.4 s / 9.5 s / 1.43 MB). Our desktop median for `/` is **0.51 s** vs `1.3 s` in `BASELINE.md` (exact same **1.32 MB** wire size); `BASELINE.md` was a single run, likely affected by cold DNS/TLS or network variance.

---

## Should SLAM's Pattern Be the Pattern for the Other Three Sites?

**Partially — use SLAM's precomputed-files pattern for landing pages, default district views, and fixed summaries, but do not force it where ad-hoc slicing is required.**

- **What SLAM's pattern excels at:** Fixed geography (71 community districts/JIAs), bounded point counts per district (≤19k 311 rows, ≤5k licenses), fixed summary windows, and instant cold starts (**1–2 MB wire**, zero WASM download). It is ideal for district landing views, overview choropleths, and detail pages.
- **What SLAM's pattern cannot do:**
  1. **Arbitrary date ranges over multi-year millions-of-rows datasets** (e.g., BoardStat's full 311 history across every complaint type or BikeStat/a sister site's citywide multi-year tables): precomputing every `(district, start_month, end_month, agency, type)` slice explodes combinatorially.
  2. **Arbitrary user-drawn polygons or custom intersection buffers** (as a sister site supports): a static build cannot precompute spatial joins for shapes drawn at runtime.
  3. **Multi-dimensional cross-filtering with exclusions** (e.g., BoardStat's cascading Agency → Problem → Description with exclude and resolution text lookup): requires either an in-browser query engine (DuckDB-WASM on partitioned Parquet) or a lightweight read-only query API.
- **Best hybrid across the four sites:** Serve SLAM-style tiny static JSONs for the initial map/totals view so first paint happens in ~1–2 s on a phone, and only lazy-load DuckDB-WASM (or a shared query endpoint) when a user changes dates, applies custom filters, or draws a shape.

---

## Deploy Speed (13–17 Minutes) & GitHub Pages Limits

- **Why a push takes 13–17 minutes (measured from Actions runs `51769790564` and `51748138232`):** `.github/workflows/v2-deploy.yml` runs the **entire live data pipeline** (`uv run python build.py`: **7m 20s – 8m 27s**) AND installs Playwright Chromium with OS deps from scratch (`npx playwright install --with-deps chromium`) + runs the full e2e suite (**5m 20s – 6m 37s**) on **every push to `v2`** — even documentation-only PRs (`#167` took **16m 26s**). Actual `npm run build` + unit tests take **52–78 s**; packing and deploying to Pages take **17–45 s**.
- **Failure modes & resilience:**
  - *Data source down:* `pipeline/slam_pipeline/pool.py` reads nightly copies from `data.beta.nyc` (with a 36-hour freshness limit and 600 s budget) and falls back per-dataset to NYC Open Data / `data.ny.gov` with GitHub Actions warnings (`pipeline/build.py:217-230, 505-520`). If a publisher is also down or drops a required column (`check_columns` / `check_rows`), the build fails loudly before `publish`, so the live site stays on the last good build (though open issue `#140` notes failures currently send no Discord alert).
  - *Rollback:* Re-running the `publish` job on any successful run from the past 7 days restores that site in ~1–2 min (`README.md:99-103`), followed by a PR to `v2` (keeping `WHATS-CHANGED.md` append-only).
  - *Single-computer dependence:* **None** for SLAM's own build/deploy (runs entirely in GitHub Actions with zero secrets; nightly cron `17 10 * * *`). Indirectly relies on `data.beta.nyc` for faster nightly pulls, with automatic fallback to the City/State portals.
- **Published site size vs GitHub Pages limits:** The live `github-pages` artifact (`51769790564`) is **455.71 MB uncompressed** across **28,093 files** (**72.7 MB** compressed upload). GitHub Pages enforces a **1 GB** published-site soft limit (and 100 GB/month bandwidth). SLAM sits at **45.6%** of the 1 GB limit today:
  - `data/address/*`: **228.99 MB** (27,045 files, 50.2%) — including `data/address/index.json` (**3.89 MB**, unused in browser!).
  - `<district>/index.html` + `<district>/__data.json`: **102.95 MB** (22.6%) — triple-storing `list.json`.
  - `data/<district>/points-311.geojson`: **43.91 MB** (9.6%) — grows every month as 311 accrues since 2022.
  - `data/<district>/list.json`: **39.70 MB** (8.7%); `points.geojson`: **14.46 MB** (3.2%); `data/districts.geojson`: **3.79 MB** (unused in browser!).
  - Growth risk: At ~8–12 MB/year for 311 GeoJSON + gradual address growth, SLAM has ~2–3 years of headroom as-is, or **5+ years** once triple-stored HTML data, unused build files (`districts.geojson`, `address/index.json`), and verbose 311 GeoJSON keys are trimmed. No paid host is needed today.

---

## Modularity & Cross-Site Sharing

- **Mixed responsibilities inside SLAM:**
  - `pipeline/build.py` (1,530 lines) mixes CLI orchestration, geocoding, spatial joins, restaurant/CO/311 joins, and JSON/GeoJSON emission in one monolithic `main()`.
  - `site/src/routes/[district]/map/+page.svelte` (944 lines) mixes MapLibre lifecycle, data fetching, filter state, 3D column management, Near Me, and URL hash sync.
  - Redundant artifacts: `pipeline/build.py` writes both `points.geojson` (used only by `nearMe.js`) and `list.json` (used by both list and map), plus build-only files (`districts.geojson`, `address/index.json`) inside `static/data/`.
- **Duplicated across the four sites & package candidates:**
  1. **`basemap.js` (NYC OTI VectorTileServer + OpenFreeMap fallback):** Copied directly from SLAM into BikeStat (with lighter colors & `positron` fallback) and conceptually shared across all four. **High value as a small shared JS package** (`@betanyc/nyc-basemap` with style-transform hooks).
  2. **Socrata polite client (`net.py` / `HostPacer`) & standard boundaries (`districts.py`, open issue `#143`):** Duplicated across SLAM, BoardStat, BikeStat, and a sister site. **High value as a shared Python package** (`betanyc-open-data` / `nyc-boundaries`).
  3. **Data-issue report client (`feedback.js` in SLAM, `report.js` in BoardStat) & GoatCounter/What's Changed scripts:** Already manually copy-synced (`betanyc-count.js`, `whats_changed.py`). Easy to version cleanly.
  4. **Full-screen map CSS (`fullmap.css`) & 3D columns (`columns.js` / `piles.js` / `chips.js`):** **Keep separate or share only pure math helpers.** Each site has different rendering constraints (SLAM: unlimited WebGL2 instanced disks; BoardStat: `fill-extrusion` capped at 50; BikeStat: scaled bands + grid fallback). Forcing one UI/layer framework across SvelteKit (SLAM, BikeStat, a sister site) and no-build vanilla ES modules (BoardStat) would add build coupling and slow down accessibility fixes.

---

## Ranked Fixes (by Phone Time Saved)

| Rank | Fix | Phone time / size saved | Effort | Risk | Status |
|---:|---|---|---|---|---|
| 1 | **Slim district map records (`map-records.json` + lazy `map-inactive.json`), decouple `new ml.Map()` from data fetches, lazy `schools-worship.geojson`, memoize `paint()`** | **`-1.72 s` usable on `/mn-cd5/map/`** (9.51 → 7.79 s), **`-0.97 s` on `/bk-cd1/map/`** (9.11 → 8.14 s), **`2.0–2.5×` faster all-layers toggle** (1,097 → 543 ms; 908 → 357 ms), **-331 KB wire** on `mn-cd5` | Small (1 day) | Low | **Built & measured in this PR** |
| 2 | **Slim `/[district]/` SSR payload (default Liquor tab only; lazy-load `list.json` for inactive & other tabs with hover prefetch)** | **`-1.46 s` usable on `/mn-cd5/`** (4.15 → 2.69 s), **TBT 81 → 0 ms**, **-266 KB wire**, **-1.63 MB raw HTML**, **-26.9 MB** net build size | Small (0.5 day) | Low | **Built & measured in this PR** |
| 3 | **Preload `maplibre-gl` + `maplibre-gl-worker` on map routes & parallelize `chooseBasemap()` resource probes** | **~1.0–1.5 s** on every map page (eliminates 1.2 s delay before MapLibre download starts + 1 extra RTT to ArcGIS) *(estimated)* | Small (0.5 day) | Low | Not built |
| 4 | **Compact 311 format (columnar/tuple JSON `[lon, lat, yyyymmdd, typeIdx, street, aid]` instead of verbose GeoJSON)** | **~0.5–0.8 s** parse+wire on `bk-cd1`/`mn-cd3` + **~30 MB** published size *(estimated)* | Medium (1–2 days) | Medium (touches pipeline + map + `nearMe`) | Not built |
| 5 | **Split `v2-deploy.yml`: reuse latest nightly data artifact on code-only pushes + cache Playwright Chromium** | **13–17 min → ~2–3 min** deploy on pushes (0 s user impact, huge contributor win) *(estimated)* | Small (0.5 day) | Low | Not built |
| 6 | **Exclude build-only files (`districts.geojson`, `address/index.json`) from `site/build/data/` & unify `points.geojson` with `map-records.json`** | **~22 MB** published site size saved *(estimated)* | Small (0.5 day) | Low | Not built |

### Proof Summary (Local Gzip-Served BEFORE vs AFTER, Median of 3 Runs)

Built in this branch (`site/src/lib/records.js`, `site/src/routes/[district]/map-records.json/+server.js`, `site/src/routes/[district]/map-inactive.json/+server.js`, `site/src/routes/[district]/map/+page.svelte`, `site/src/routes/[district]/+page.server.js`, `site/src/routes/[district]/+page.svelte`). All **236 unit tests**, `svelte-check` (0 errors), and **52 Playwright e2e / mobile / WCAG 2.2 AA axe checks** pass.

| Page / Action (Phone 390×844, 1.6 Mbps, 150 ms, 4× CPU) | Local BEFORE | Local AFTER | Change |
|---|---:|---:|---:|
| `/mn-cd5/` usable (load + hydrate) | 4.15 s | **2.69 s** | **-1.46 s (-35%)** |
| `/mn-cd5/` wire size / raw HTML | 707 KB / 5.25 MB | **441 KB / 3.61 MB** | **-38% / -31%** |
| `/mn-cd5/map/` usable (`Map loaded`) | 9.51 s | **7.79 s** | **-1.72 s (-18%)** |
| `/mn-cd5/map/` wire size (data share) | 1,500 KB (567 KB) | **1,168 KB (236 KB)** | **-22% (-58% data)** |
| `/mn-cd5/map/` enable all layers + rings | 908 ms | **357 ms** | **2.5× faster** |
| `/bk-cd1/map/` usable (`Map loaded`) | 9.11 s | **8.14 s** | **-0.97 s (-11%)** |
| `/bk-cd1/map/` enable all layers + rings (18.9k 311 + 273 SW) | 1,097 ms | **543 ms** | **2.0× faster** |
| Site build size (excl. `data/address/`) | 226.72 MB | **199.77 MB** | **-26.94 MB** |

### Second Check (same day, separate test, all traffic slowed, web workers too)

Today's site and this branch, one after the other, 2 to 3 runs each, phone settings as above.

| Page | Today | This branch |
|---|---:|---:|
| `/mn-cd5/` first paint | 4.4 s | **3.1 s** |
| `/mn-cd5/map/` map loaded | 10.2 s | **9.0 s** |
| `/mn-cd5/map/` totals on screen | 6.5 s | **2.8 s** |
| `/bk-cd1/map/` map loaded | 10.1 s | **9.3 s** |
| `/bk-cd1/map/` totals on screen | 6.2 s | **3.9 s** |

The check found three problems in the first version of this branch, now fixed: the totals waited for the whole map (9.3 s on `/bk-cd1/map/`), a switch stayed on with nothing drawn when its file failed to load, and a very early tap on "Past licenses" could lose those dots.

### What Was Not Tested
- Real physical phones (iOS Safari / Android Chrome) and real screen readers (VoiceOver, NVDA); all phone timings used Chromium with CDP 1.6 Mbps / 150 ms / 4× CPU emulation on macOS.
- Live GeoSearch autocomplete latency, live "Report a data problem" POST to `www.beta.nyc`, live GoatCounter beacon delivery, and full `pipeline/build.py` live execution against `data.beta.nyc` / Socrata portals (per review rules).
- `phone-360` Playwright project and `review.spec.js` / `whats-changed.spec.js` / `near-me.spec.js` were not re-run locally after our edit (`a11y.spec.js`, `mobile.spec.js`, and `district-map.spec.js` on `desktop` and `phone-390` were run and passed 52/52; `site/tests/` ran all 236 tests).

### Ideas for New Features (Out of Scope for Today)
- Deploy-failure Discord alerting (`#140`).
- Fix `rem` text-only zoom (`#164`) and tablet key wrapping (`#165`).
- Migrate build-time address matching to Geosupport after review (`#145`) and shared 6-layer boundary fetching (`#143`).
- Optional pagination / virtualized table rendering on the largest district lists (`mn-cd5` has 2,548 active liquor rows and 3,143 restaurants) once UX approves.

---

## Behavioral Contract (What Any Rebuild or Optimization Must Preserve)

Every behavior below was verified in the codebase; the final column names the test covering it today (`site/tests/`, `site/e2e/`, `pipeline/tests/`) or `no test`.

| # | Area | Contract requirement | Code reference | Test coverage |
|---:|---|---|---|---|
| 1 | Front page (`/`) | Full-screen choropleth map of all 59 community districts + 12 JIAs (parks/airports gray), 5 selectable measures (`?show=`), district numbers & neighborhood names, click/select opens summary card with links to district map & list. | `site/src/routes/+page.svelte:1-510`, `site/src/lib/cityMap.js:1-211` | `site/tests/cityMap.test.js`, `site/e2e/city-map.spec.js` |
| 2 | Front page List (`/#list`) & no-JS | Sortable table of all 71 areas (never summed across districts); works with JS disabled (`<noscript>` shows `#list`). | `site/src/routes/+page.svelte:265-307` | `site/e2e/city-map.spec.js` |
| 3 | District list (`/[district]/`) | 7 tabs (Liquor, Cannabis, Dining Out, Street events, 311 complaints, Health grades, Schools & worship), text filter, grade filter, sports toggle, inactive liquor toggle, per-tab RFC 4180 CSV download, LAMP links, no-location borough note. | `site/src/routes/[district]/+page.svelte:1-301`, `RecordTable.svelte` | `site/tests/format.test.js`, `cannabisInProcess.test.js`, `noLocation.test.js`, `slaLicense.test.js`; tab switching/CSV: `no test` |
| 4 | District map (`/[district]/map/`) | Full-screen map; defaults to active/pending liquor + all 4 311 groups (`sized` circles); Map options right panel (closed on phone), bottom totals/key strip with draggable `MonthBars`, 15 layer toggles (6 records, 4 311, 3 places, 2 rings), 311 `sized`/`dots` switch, Reset to default, neighbor district click-through. | `site/src/routes/[district]/map/+page.svelte:1-944`, `mapState.js`, `MonthBars.svelte` | `site/tests/mapDefaults.test.js`, `mapState.test.js`, `c311Display.test.js`, `districtMap.test.js`; `site/e2e/district-map.spec.js` |
| 5 | 3D 311 columns | Tilt / 3D button renders uncapped 3D columns (one disk per complaint, sorted by 311 group) via custom WebGL2 instanced layer; "See whole tower" squeezes disks proportionally; floating count tags avoid UI chrome. | `site/src/lib/columns.js:1-235`, `[district]/map/+page.svelte:279-307` | `site/tests/columns.test.js`, `c311Display.test.js`; `site/e2e/district-map.spec.js` |
| 6 | Distance rings | Approximate circles around K-12 schools & M1 houses of worship (200 ft liquor solid navy; 500 ft school / 200 ft worship cannabis dashed green; shared ring overlaid); tapping one place shows only its rings. | `site/src/lib/rings.js:1-249` | `site/tests/distanceRings.test.js`, `mapPalette.test.js`; `site/e2e/district-map.spec.js` |
| 7 | Map link & preference state | URL `#hash` preserves `v` (zoom/lat/lon), `pitch`, `bearing`, `whole`, `on`, `c311`, `from`, `to`, `sel`, `pick`, `q`, `m`; legacy keys (`c311`, `sw`, `rings`, `c311=stacks`) and `/bk-cd9/map2/` redirect work; `localStorage` (`slam.map.v1`) saves user changes only after interaction (`prefsGate`). | `site/src/lib/mapState.js:1-239`, `site/static/bk-cd9/map2/index.html` | `site/tests/mapState.test.js`, `seeOnMap.test.js`; `site/e2e/district-map.spec.js` |
| 8 | Address page (`/address/?id=<id>`) | Single static shell fetching `data/address/<id>.json`; quick answers, records grouped (waiting / now / before), 311 counts & recent, health grades & ABC Eats links, DOB NOW + BIS CO links, nearby schools/worship/liquor/other/311 in feet, 200-ft rule license-kind sorting, district-line notice, Boundaries Map & "See on map" links, folds open on `#hash` and `beforeprint`. | `site/src/routes/address/+page.svelte`, `AddressView.svelte`, `addressPage.js`, `addressGroups.js`, `liquorKind.js`, `districtLine.js` | `site/tests/addressPage.test.js`, `addressGroups.test.js`, `liquorKind.test.js`, `districtLine.test.js`, `seeOnMap.test.js`, `schoolsWorship.test.js`, `cannabisDistance.test.js`; `site/e2e/address.spec.js` |
| 9 | Legacy redirects | `/address/<id>/` redirects via `site/static/404.html` to `/address/?id=<id>` (keeping `?q=&m=` and `#hash`); `/rules/` redirects to `/glossary/#rules-h`; `/bk-cd9/map2/` redirects to `/bk-cd9/map/`. | `site/static/404.html`, `site/static/rules/index.html`, `site/static/bk-cd9/map2/index.html` | `site/tests/addressPage.test.js`; `site/e2e/district-map.spec.js`; `/rules/` redirect: `no test` |
| 10 | Address & area search | WAI-ARIA combobox matching district/neighborhood names locally + GeoSearch v2 (`no-store`, `omit`, `no-referrer`); resolves BIN via `lookup/bins-<b>.json`, nearest page via `points-<d>.json`, or miss via `outline-<d>.json`. | `site/src/lib/AddressSearch.svelte`, `site/src/lib/addressSearch.js` | `site/tests/addressSearch.test.js`; `site/e2e/city-map.spec.js`, `district-map.spec.js` |
| 11 | "Near me" & location privacy | Geolocation asked only on tap (`maximumAge: 0`), never stored or sent to any server; omits `v=`/`pick=`/`?lon=&lat=` from URL within 1 km of any reading; counts within 1,000 ft on district map. | `site/src/lib/nearMe.js`, `NearMe.svelte`, `NearCard.svelte` | `site/tests/nearMe.test.js`; `site/e2e/near-me.spec.js` |
| 12 | Street basemap & fallback | NYC OTI `NYC_Basemap_v3` in grays (transit hidden), with startup probe + runtime error failover to OpenFreeMap (`liberty`) preserving all overlays and 3D columns. | `site/src/lib/basemap.js:1-259` | `site/tests/basemap.test.js`; `site/e2e/district-map.spec.js` |
| 13 | Info & standalone pages | `/about/` (sources, dates, visit privacy, history, AI disclosure), `/glossary/` (terms, rules, calculations), `/no-location/` (unmapped SLA licenses), `/whats-changed/` (`csr = false` HTML with tag filter), `/review/` (standalone CSP-guarded cannabis PDF review). | `site/src/routes/{about,glossary,no-location,whats-changed}/`, `site/static/review/` | `site/tests/aboutPalette311.test.js`, `noLocation.test.js`, `communityReview.test.js`; `site/e2e/{whats-changed,glossary,review}.spec.js` |
| 14 | Data problem report | Modal form on district map posting `betanyc-data-issue/1` JSON (`credentials: 'omit'`, honeypot) to `www.beta.nyc/wp-json/betanyc-data/v1/report`. | `site/src/lib/ReportProblem.svelte`, `site/src/lib/feedback.js` | `site/tests/districtMap.test.js`; `site/e2e/district-map.spec.js` |
| 15 | Visit counting privacy | GoatCounter via `slam-count.js` + `betanyc-count.js`; live hosts only, no cookies, drops `?query` & `#hash`; all address pages counted as `/address/` with fixed title `Address — SLAM`. | `site/static/slam-count.js`, `betanyc-count.js`, `+layout.svelte:34-39` | `site/tests/visitCount.test.js`; `site/e2e/visit-count.spec.js` |
| 16 | Accessibility & responsive sizes | WCAG 2.0/2.1/2.2 A & AA (zero serious/critical axe violations), keyboard navigation, skip links, focus rings, scrollable table regions, tested at 360×800, 377×580, 390×844, 466×678 (84px Safari margin), 669×820, 951×537, 1440×900. Note: 820×1180 tablet key (`#165`) and text-only zoom (`#164`) are open issues. | `site/src/lib/fullmap.css`, `scrollRegion.js`, `TopBar.svelte` | `site/tests/accessibility.test.js`, `mapPalette.test.js`; `site/e2e/{a11y,mobile,city-map,district-map,near-me,address}.spec.js` |
| 17 | Facts-only disclaimer & credits | Never uses verdict words ("violates", "eligible", etc.); cites NYC Open Data, `data.ny.gov`, `data.beta.nyc`, NYC OTI/Esri, OpenFreeMap/OSM, BetaNYC, GPL v3. | `site/src/routes/{about,glossary}/`, `+layout.svelte`, `AddressView.svelte` | `site/tests/aboutPalette311.test.js`, `seeOnMap.test.js`, `slaLicense.test.js`, `schoolsWorship.test.js` |
| 18 | Data pipeline integrity | `data.beta.nyc` first with sha256/row-count/freshness checks + publisher fallback; Socrata pacing & `Retry-After`; PAD + GeoSearch matching; 100 ft boundary dual-listing; EPSG:2263 axis-order guard. | `pipeline/build.py`, `pipeline/slam_pipeline/*.py` | `pipeline/tests/test_{pool,pacing,padmatch,districts,lookup,pipeline}.py` |

---

## Raw Measurements

### 1. Live Site (`measure.py`, 3 Runs Each, 2026-12-25)

Phone = 390×844, 1.6 Mbps, 150 ms RTT, 4× CPU. Desktop = 1440×900, unthrottled.

| Page | Device | 1st FCP | 1st LCP | 1st Done | 1st TBT | 1st Size | Reqs | 2nd Done | 2nd Size | Top Hosts (1st, MB) |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `/` | Phone | 1.24 s | 1.55 s | 8.22 s | 0.08 s | 1.30 MB | 46 | 0.93 s | 0.01 MB | slam 0.70, arcgis 0.59 |
| `/mn-cd5/` | Phone | 4.77 s | 4.77 s | 5.84 s | 0.32 s | 0.74 MB | 30 | 1.41 s | 0.00 MB | slam 0.73 |
| `/bk-cd1/map/` | Phone | 1.38 s | 1.63 s | 11.23 s | 0.14 s | 1.87 MB | 53 | 1.00 s | 0.01 MB | slam 1.22, arcgis 0.64 |
| `/mn-cd5/map/` | Phone | 1.47 s | 1.75 s | 11.62 s | 0.13 s | 1.94 MB | 53 | 0.95 s | 0.01 MB | slam 1.30, arcgis 0.62 |
| `/bk-cd9/map/` | Phone | 1.42 s | 1.67 s | 9.25 s | 0.06 s | 1.43 MB | 53 | 0.92 s | 0.01 MB | slam 0.80, arcgis 0.62 |
| `/address/?id=1082908` | Phone | 1.31 s | 1.31 s | 2.38 s | 0.07 s | 0.13 MB | 34 | 0.29 s | 0.00 MB | slam 0.12 |
| `/` | Desktop | 0.13 s | 0.13 s | 0.51 s | 0.00 s | 1.32 MB | 46 | 0.16 s | 0.01 MB | slam 0.70, arcgis 0.61 |
| `/mn-cd5/` | Desktop | 0.28 s | 0.28 s | 0.66 s | 0.03 s | 0.74 MB | 30 | 0.37 s | 0.00 MB | slam 0.73 |
| `/bk-cd1/map/` | Desktop | 0.21 s | 0.21 s | 0.78 s | 0.00 s | 2.06 MB | 57 | 0.25 s | 0.01 MB | slam 1.22, arcgis 0.83 |
| `/mn-cd5/map/` | Desktop | 0.14 s | 0.14 s | 0.55 s | 0.00 s | 2.08 MB | 57 | 0.18 s | 0.01 MB | slam 1.30, arcgis 0.76 |
| `/bk-cd9/map/` | Desktop | 0.14 s | 0.14 s | 0.54 s | 0.00 s | 1.60 MB | 57 | 0.24 s | 0.01 MB | slam 0.80, arcgis 0.79 |
| `/address/?id=1082908` | Desktop | 0.24 s | 0.24 s | 0.61 s | 0.00 s | 0.13 MB | 34 | 0.12 s | 0.00 MB | slam 0.12 |

### 2. Live Load Breakdown & Interactive Actions (`scripts/measure_actions.py`, 3 Runs)

| Load metric (live) | Phone Usable | Phone Wire (Data / JS / Basemap / HTML) | Desktop Usable |
|---|---:|---|---:|
| `/` | 7.35 s | 1,047 KB (132 / 372 / 507 / 19 KB) | 0.44 s |
| `/mn-cd5/` | 4.26 s | 724 KB (0 / 70 / 0 / 649 KB; raw HTML 5,245 KB) | 0.37 s |
| `/bk-cd1/map/` | 9.33 s | 1,437 KB (497 / 391 / 511 / 19 KB) | 0.40 s |
| `/mn-cd5/map/` | 9.84 s | 1,524 KB (585 / 391 / 511 / 19 KB) | 0.46 s |
| `/address/?id=1082908` | 1.49 s | 110 KB (9 / 81 / 0 / 15 KB) | 0.24 s |

| Interactive action (live, click/input → painted frame) | Phone median | Desktop median |
|---|---:|---:|
| Front page: pick district (`mn-cd5`) | 144 ms | 49 ms |
| `/mn-cd5/`: switch to Health grades tab (3,143 rows) | 305 ms | 327 ms |
| `/mn-cd5/`: filter Health grades (`"pizza"`) | 652 ms | 50 ms |
| `/bk-cd1/map/`: change 311 date range (Jan 2025+) | 86 ms | 59 ms |
| `/bk-cd1/map/`: enable all remaining layers + rings | 1,047 ms | 511 ms |
| `/bk-cd1/map/`: switch to 3D columns (18,963 complaints) | 167 ms | 69 ms |
| `/bk-cd1/map/`: click "See whole tower" | 109 ms | 67 ms |
| `/mn-cd5/map/`: enable all remaining layers + rings | 916 ms | 423 ms |

### 3. Local BEFORE vs AFTER Proof (Gzip-Served `127.0.0.1:4179`, 3 Runs)

| Metric | Phone BEFORE | Phone AFTER | Desktop BEFORE | Desktop AFTER |
|---|---:|---:|---:|---:|
| `/mn-cd5/` usable | 4.15 s | **2.69 s** | 0.37 s | 0.50 s |
| `/mn-cd5/` `domInteractive` / TBT | 3.90 s / 81 ms | **2.53 s / 0 ms** | 0.23 s / 29 ms | 0.28 s / 53 ms |
| `/mn-cd5/` wire / raw HTML | 707 KB / 5,245 KB | **441 KB / 3,611 KB** | 707 KB | **442 KB** |
| `/bk-cd1/map/` usable | 9.11 s | **8.14 s** | 0.40 s | 0.40 s |
| `/bk-cd1/map/` wire (data) | 1,416 KB (483 KB) | **1,227 KB (294 KB)** | 1,546 KB (613 KB) | **1,357 KB (424 KB)** |
| `/mn-cd5/map/` usable | 9.51 s | **7.79 s** | 0.39 s | 0.41 s |
| `/mn-cd5/map/` wire (data) | 1,500 KB (567 KB) | **1,168 KB (236 KB)** | 1,630 KB (697 KB) | **1,299 KB (366 KB)** |
| Action: `/mn-cd5/` Health tab | 308 ms | **265 ms** | 308 ms | 334 ms |
| Action: `/bk-cd1/map/` all layers + rings | 1,097 ms | **543 ms** | 480 ms | **348 ms** |
| Action: `/mn-cd5/map/` all layers + rings | 908 ms | **357 ms** | 399 ms | **376 ms** |

### 4. GitHub Actions Deploy Breakdown & Published Artifact Size

| Workflow run (`v2-deploy.yml`) | Trigger | Total | Build data (live) | Site tests & build | Accessibility tests (+ Chromium install) | Pack & Publish |
|---|---|---:|---:|---:|---:|---:|
| `51769790564` (2026-12-25) | `schedule` | 15m 40s | 8m 27s | 52s | 5m 20s | 17s |
| `51748138232` (2026-12-25, docs PR `#167`) | `push` | 16m 26s | 7m 20s | 1m 18s | 6m 37s | 45s |

Published `github-pages` artifact (`51769790564`): **28,093 files**, **455.71 MB uncompressed** (**72.72 MB** compressed).
Top categories: `data/address/*` 228.99 MB (27,045 files, incl. `index.json` 3.89 MB); `<district>/index.html` 65.68 MB; `data/<d>/points-311.geojson` 43.91 MB; `data/<d>/list.json` 39.70 MB; `<district>/__data.json` 37.27 MB; `data/<d>/points.geojson` 14.46 MB; `<d>/map/index.html` + `__data.json` 8.44 MB; `review/*` 4.29 MB; `data/districts.geojson` 3.79 MB; `data/lookup/*` 3.68 MB; `_app/*` 2.13 MB; `schools-worship.geojson` 1.99 MB; `city-shapes.json` 0.76 MB.
