# SLAM v2

SLAM, the Street License and Activity Map, puts the open data a New York City community board looks up for a liquor license application in one place: State Liquor Authority licenses and applications, cannabis licenses, outdoor dining, permitted street events, 311 complaints, health inspections, certificates of occupancy, and nearby schools and houses of worship. It shows facts as the City and State publish them; it does not decide whether a law or rule applies.

- **Live:** https://slam.beta.nyc (covering the whole city: all 59 community districts, and the parks and airports that are in none of them)
- **On the site:** a map of the whole city on the front page (#152), where you pick a district; a full-screen map and a page of lists for each of the 71 (#141, #142); an About page (sources, history, how we used AI tools) and a Glossary of every term and calculation.
- **What's changed:** [`WHATS-CHANGED.md`](WHATS-CHANGED.md), new data, fixes and corrections since 2018, newest first; on the site at https://slam.beta.nyc/whats-changed/ (built from the file by `npm run whats-changed` in `site/`, and checked in CI).
- **Detailed build notes:** [`PROTOTYPE.md`](PROTOTYPE.md), section by section, with the numbers from each run. Its older sections describe the site as it was then.
- **Plans and work:** [epic #56](https://github.com/BetaNYC/SLAM/issues/56), [what v1 had, #58](https://github.com/BetaNYC/SLAM/issues/58), [citywide, #93](https://github.com/BetaNYC/SLAM/issues/93).
- **The name:** SLAM began in 2018 as the SLA Mapper, named for the State Liquor Authority. In 2026 it became the Street License and Activity Map, because it now covers more than liquor licenses.
- **The first SLAM (2018-2023)** lives on the `main` branch (`v2` is now the default branch), Its old source (`src/`, `public/`) is kept in this branch for reference only; its build files were removed (#129). It ran on Carto, which is gone; v2 is `pipeline/` and `site/`.

## How it works

A small Python program (`pipeline/`) downloads open data, places every record in today's community district lines with DuckDB spatial (see "District lines" below), groups records by building, finds what is near each address, and writes plain JSON and GeoJSON files. A SvelteKit site (`site/`) turns those files into static pages. Address pages are one page, `/address/?id=<id>`, that loads that address's JSON file in the browser, so the site does not grow by one HTML page per address; old `/address/<id>/` links are forwarded by `site/static/404.html` (#84). There is no database server and no API key. GitHub Actions rebuilds and publishes it to GitHub Pages (`.github/workflows/v2-deploy.yml`).

| Layer | Tools |
|---|---|
| Data | NYC Open Data and data.ny.gov (Socrata, read-only, keyless) |
| Pipeline | Python 3.11+, [uv](https://docs.astral.sh/uv/), [DuckDB](https://duckdb.org) with the spatial extension, pytest |
| Site | [SvelteKit](https://svelte.dev) (static adapter), [MapLibre GL](https://maplibre.org) |
| Street map | [Protomaps](https://docs.protomaps.com/), from [OpenStreetMap](https://www.openstreetmap.org/copyright) data; [OpenFreeMap](https://openfreemap.org/) if it does not load |
| Hosting | GitHub Pages, `slam.beta.nyc` |

### The maps

**Fonts:** Poppins and Roboto, as BetaNYC's style guide asks, from `site/static/fonts/` (three small files, no other site is asked). Only weights 400 and 700 of Poppins and 700 of Roboto are there, so use no others. Pages to read (About, Glossary, What's changed) have the guide's sizes: `.reading` in `site/src/routes/app.css`.

Every map fills the window: the options are on the right, a strip with the totals and the key is at the bottom, and on a phone the options start closed (`site/src/lib/fullmap.css`). Every page has the same blue bar (`site/src/lib/TopBar.svelte`; `/404.html` and `/rules/` copy it in `site/static/plain.css`, and `/review/` in its own `review.css`). The street map is the gray one BoardStat uses (see "Street map" below).

A district's map (`site/src/routes/[district]/map/`) opens with liquor and 311 on. On a flat map, each spot's 311 complaints are one circle, bigger for more. In 3D they stand up in a column, one disk per complaint, with no limit: one spot has over 3,400. The columns are one MapLibre custom layer (`site/src/lib/columns.js`), drawn by the graphics card at one size on the screen at every zoom. 3D opens with whole towers, squeezed until the tallest fits; "See big disks" and "See whole towers" switch, as on BoardStat. In a link, a tilted view with `whole=1` opens with whole towers, and one without it with big disks, as links shared before did ([#177](https://github.com/BetaNYC/SLAM/issues/177)).

The link keeps the view, layers, dates and open card after the `#` (`site/src/lib/mapState.js`), so none of it is sent to the web host. Links from the older maps still work, and `/bk-cd9/map2/`, the test map, forwards to `/bk-cd9/map/`. After "Near me", the link leaves out any view or map point close to the person.

### Street map

Every map draws BetaNYC's own copy of New York City's streets, the one BoardStat draws ([#178](https://github.com/BetaNYC/SLAM/issues/178)): a cut of a [Protomaps](https://docs.protomaps.com/) daily build of [OpenStreetMap](https://www.openstreetmap.org/copyright) data (ODbL) in one file, `nyc.pmtiles`, in Protomaps' `grayscale` colors, with Noto Sans letters (SIL OFL 1.1). The settings are BoardStat's: `pmtiles` 4.5.0, `@protomaps/basemaps` 5.7.2, `layers('protomaps', namedFlavor('grayscale'), { lang: 'en' })`. SLAM reads parts of the file as the map moves. The file is not in this repository; BoardStat's `v2/pipeline/basemap_build.sh` makes it.

Its address is in one place, `STREETS_URL` in `site/src/lib/basemap.js`. The file's name has the day of its cut and the file never changes, so browsers keep it for a year; a new cut gets a new name. `fonts/` and `sprites/` are in the same folder. The server must:

- send parts of a file (`Range`, with status 206);
- let `slam.beta.nyc` read it: `Access-Control-Allow-Origin`, `Access-Control-Allow-Headers: Range` and `Access-Control-Expose-Headers: ETag, Content-Range`;
- allow many small requests in a row: about 10 to 25 for one view.

If the file, its letters or its icons do not answer in 8 seconds, or a part fails later, the map changes once to OpenFreeMap and keeps everything of ours. If that fails too, the ground is plain, and the dots, lines, numbers and cards still work. "About this map" says which one is drawn. No map asks Esri or the City for streets.

To try another copy, put its address in front of the build: `VITE_STREETS_URL=http://127.0.0.1:4720/nyc.pmtiles npm run build`. The browser tests bring a small cut of their own (`site/e2e/streets/`).

The gray land is darker than the City's map was, so seven of the dot colors alone are under the 3:1 contrast that WCAG 2.2 asks. Every dot and 311 circle therefore has a dark edge (`tests/mapPalette.test.js`).

### Matching addresses to buildings

Every address is matched to a building (BIN), a tax lot (BBL) and a map point with **the City's own address file**: NYC Planning Labs' normalized copy of City Planning's Property Address Directory (PAD), the same file the GeoSearch service is built from. The pipeline downloads it once per release, keeps it as Parquet, and matches in DuckDB (`pipeline/slam_pipeline/padmatch.py`). It also tries the common ways addresses are written: Queens numbers without the hyphen (`104 30` for `104-30`), ranges, half numbers, "AKA" addresses, trailing text, the borough taken from the ZIP, and named places. Readings that could land on the wrong building must be within 1,000 ft of the record's own map point. Only what the file cannot match is sent to [GeoSearch](https://geosearch.planninglabs.nyc), slowly and cached.

Tested citywide on 2026-11-05: 97.2% of active liquor licenses, 98.5% of restaurant inspection addresses (agreeing with the Health Department's own BIN 99.4% of the time) and 91.9% of 311 addresses (agreeing with 311's own BBL 99.3% of the time). Details in `PROTOTYPE.md`, "Address matching with the City's own address file".

### District lines

City Planning's Community Districts dataset (`5crt-au7u`) has 71 rows: the 59 community districts and 12 Joint Interest Areas (large parks, airports and similar places outside every community district). As in BetaNYC's BoardStat v2, any `boro_cd` above its borough's highest district (`MAX_CD = {1: 12, 2: 12, 3: 18, 4: 14, 5: 3}`) is a Joint Interest Area and is listed as its own district (#87; `pipeline/slam_pipeline/districts.py`). SLAM has built all 71 since December 2026 (#92; `BUILT_BORO_CDS` in `pipeline/slam_pipeline/sources.py`).

An address whose City point is within 100 ft of another district's line (`BOUNDARY_FT`) is listed in every district on that line that SLAM builds, and its page says, for example, "On the line between Brooklyn CD 3 and CD 4". Its records, map dots and counts are in each of those districts (#88). 100 ft, not half a street width, because the City's point sits inside the lot: 906 Broadway, Brooklyn is 92 ft from the CD 4 line. The reasoning and the numbers are in `districts.py`.

### Distances are approximate

The laws SLAM quotes (ABC Law §64(7) for liquor, Cannabis Law §72(6) for cannabis) measure from entrance to entrance. SLAM has no entrances: it measures straight lines between building points, so every distance on the site is approximate and says so.

### Asking the portals politely

The pipeline asks NYC Open Data and data.ny.gov one question at a time, at least 2 seconds apart, waits longer when a portal says it is busy (HTTP 429 or 503, honoring `Retry-After`), and retries a few times before it gives up (`pipeline/slam_pipeline/net.py`, #106). It needs no key. If `SOCRATA_APP_TOKEN` is set, it is sent as `X-App-Token` to those two portals only.

## Run it

Requirements: uv (Python 3.11 to 3.15) and Node 22.17 or newer.

```sh
# 1. Pipeline: fetch the open data and write site/static/data/
cd pipeline
uv sync
uv run python build.py             # live fetch; the first run also downloads the City's address file (~35 s)
uv run python build.py --offline   # rebuild from pipeline/.cache/, no network
uv run pytest -q                   # tests against recorded real responses

# 2. Site
cd ../site
npm install
npm test
npm run check
npm run build                      # writes site/build/
npx playwright install chromium    # once per machine
npm run test:a11y                  # axe, keyboard and phone-size checks on site/build/ (#53)

# 3. Look at it
cd build && python3 -m http.server 4173 --bind 127.0.0.1
# open http://127.0.0.1:4173/
```

`site/static/data/`, `site/build/` and `pipeline/.cache/` are not committed.

**What a browser loads.** The pipeline writes full files to `site/static/data/`. The site build makes small ones from them ([#170](https://github.com/BetaNYC/SLAM/issues/170)): for each district, the map's dots (`dots.json`, `past.json`, `c311.json`) and one file for each tab of its list (`list-*.json`), and `shapes.json` for the whole city. The code is in `site/src/lib/districtFiles.js` and `dotFile.js`, and `site/tests/dotFile.test.js` checks that nothing is lost or counted another way. The full files that no page asks for are then left out of the published site (`site/scripts/unpublish.js`), but those that a page of release 1.1 may still ask for only two weeks after 2.0 is live ([#175](https://github.com/BetaNYC/SLAM/issues/175)). They all stay in the kept data ("Publishing the site", below). Last, the build writes its own number in every data file (`site/scripts/stamp.js`), and a page uses only files with the number it has itself (`site/src/lib/siteData.js`). A page left open past the nightly update does not mix two nights: it says the data was updated and asks to be reloaded.

## Visit counting (GoatCounter)

SLAM counts visits with [GoatCounter](https://www.goatcounter.com/), an open-source counter that sets no cookies, on BetaNYC's shared account (`betanyc.goatcounter.com`). The About page ("What we measure about visits") says the same in plain language.

- `site/static/betanyc-count.js` is BetaNYC's counter, copied **unchanged** from `BetaNYC/betanyc-ai-workspace` (`team/engineering/goatcounter/betanyc-count.js`). Change that copy first, then this one. It posts to `https://betanyc.goatcounter.com/count` with only host + path (never the `?query` or `#hash`), the title, the referring site (its origin only, unless it is SLAM), and screen width. It counts only on live hosts (`*.beta.nyc`, `betanyc.github.io`): never on localhost, `vite preview`, the Playwright server or in a frame. It never loads GoatCounter's own `count.js`, which always sends the query string.
- `site/static/slam-count.js` holds SLAM's settings. It switches the counter to counting by hand (SvelteKit changes pages without a full load) and counts the first page at load. **Every address page counts as `/address/` with the title `Address — SLAM`**, because its real title is the street, and an old `/address/<id>/` link carries an id that maps to a street through the public data files. Everything else is counted as its path and title.
- Both load from `site/src/app.html` with `defer`, `slam-count.js` first. Later pages are counted from `afterNavigate` in `site/src/routes/+layout.svelte`; a change of the `#hash` alone (the map moving, an in-page link) is not a new page.
- The address search sends what you type only to GeoSearch, never to the counter.
- SLAM sets no Content-Security-Policy. If one is added, it must allow `https://betanyc.goatcounter.com` in `img-src` and `connect-src`.

Tests: `npm test` (`site/tests/visitCount.test.js`: the counter's own tests, SLAM's address rules, and what a page load sends) and `npm run test:a11y` (`site/e2e/visit-count.spec.js`: on the test server nothing goes to GoatCounter).

## Publishing the site, and updating the data

Data and site are apart ([#170](https://github.com/BetaNYC/SLAM/issues/170)). Changing words on a page does not rebuild the data or ask the City's servers for anything.

| Workflow | When | What it does |
|---|---|---|
| `v2-data.yml`, "SLAM v2 data" | Nightly at 10:17 UTC (about 5 to 6 am in New York, about six hours after data.beta.nyc begins its own refresh), by hand, and when `pipeline/` changes on `v2` | Builds the data, builds and tests the site's code on it, keeps it, then starts the next one |
| `v2-deploy.yml`, "SLAM v2 build and deploy" | Every push to `v2` that changes more than notes, when new data is ready, and by hand | Builds the site from the last good data, runs every test, publishes. **The only workflow that publishes a build** |
| `v2-site-a11y.yml` | Every pull request | The same build and tests, on the last good data. Does not publish |
| `put-back.yml`, "Put back a saved version" | By hand | Puts a saved version of the whole site back |

They need no secrets; every source is open and keyless. `v2` is the default branch, so the nightly run is on (#90).

**Where the data is kept:** as files on the [`data` release](https://github.com/BetaNYC/SLAM/releases/tag/data), which does not expire. The last five are there. Each name says when it was made, by which version of `pipeline/`, and the start of its SHA-256; a file that does not match its name did not arrive whole and is never used (`scripts/data_store.py`). When a push changes `pipeline/`, the site waits for the data that code makes. If a data build fails, nothing is kept and the site stays as it is. The same when a source comes back empty, or with less than half the rows it had in the last data kept: the run stops and names it (see "When a source is empty"). A new file never replaces one that is there, and an old one goes only when the new one has arrived whole. If the newest data turns out to be bad, run "SLAM v2 build and deploy" by hand and type the name of an older file: it is used even if older pipeline code made it. The next push or nightly run goes back to the newest.

**When a source is empty, or far smaller than last time:** the run fails and names the source. The site stays up, on the last good data, and does not refresh until someone acts.

1. Look at the dataset on its own page (the links are in About). If it has rows there, this was a fault: run "SLAM v2 data" again later, with nothing ticked.
2. If it really has no rows, or that few, run it once with the override, which lets **every** source through, so read the run's warnings after:

   ```bash
   gh workflow run v2-data.yml -R BetaNYC/SLAM --ref v2 -f anyway=true
   ```

   Or: Actions tab, "SLAM v2 data", Run workflow, tick "Keep it even if".
3. Every test still runs on that data. A few of them look up a real address, such as 111 Fulton St with its cannabis license (`site/tests/seeOnMap.test.js`). If one stops the run, it names the address: give it another one with a pull request.
4. The nightly run never uses the override. So while a source is empty it stops every night, and each refresh needs that command. If the source is gone for good, take it out of `pipeline/` with a pull request.

**To put an earlier site back,** the quick way: Actions tab, "Put back a saved version", Run workflow, and type the version, such as `release-1.0`. It gets the saved site and checks that it is whole (every district's pages and data, every address, and every file that a page names: `scripts/whole_site.py`); if not, nothing changes. Then it turns `v2-deploy.yml` off, so no push and no nightly data can replace the old site. The nightly data is still made and kept. To go back to normal: fix or undo the code with a pull request, then Enable "SLAM v2 build and deploy" and run it.

To put back only the last few days: each run's site is kept for a week.

1. In the Actions tab, open the last good run of "SLAM v2 build and deploy" and re-run its `publish` job alone, or run `gh run rerun --job <publish job id> -R BetaNYC/SLAM`. The old site is back in a minute or two.
2. Then undo the change that broke it with a pull request to `v2`, but keep its What's changed entry (a check only lets entries be added). Without that, the next push or the nightly run publishes the broken version again.

The checks (`.github/workflows/site-build.yml`, shared by the deploy and pull requests) are the unit tests, and axe-core against WCAG 2.0, 2.1 and 2.2 A and AA on every kind of page, at desktop size and at 360 x 800 and 390 x 844; keyboard use of the maps; and the maps at six screen sizes, from a small phone to a desktop. Any serious or critical axe violation fails the run, and nothing is published.

## Data sources

Every dataset is read through [data.beta.nyc](https://data.beta.nyc/group/slam), BetaNYC's data server, which copies each one from its publisher every night at 11:15 pm in New York ([#160](https://github.com/BetaNYC/SLAM/issues/160), `pipeline/slam_pipeline/pool.py`). The build asks for the server's file lists first, then checks every file's size and sha256 and that it has the columns SLAM reads (`pipeline/slam_pipeline/sources.py`).

**If data.beta.nyc has a problem, the site still builds.** When the server is down, its last refresh is more than 36 hours old, or one file is missing, damaged or was not refreshed, the build reads that dataset from the publisher's own API, as it did before, and the run's page on GitHub shows a yellow warning that says which dataset and why. `uv run python build.py --direct` reads everything from the publishers.

**To stop using data.beta.nyc,** change `uv run python build.py` to `uv run python build.py --direct` in `.github/workflows/v2-data.yml` and merge that to `v2`. The next build reads every dataset from its publisher and gives the same counts. Fix the sentence about data.beta.nyc on About (`site/src/routes/about/+page.svelte`) in the same change. Don't revert the merge of [#161](https://github.com/BetaNYC/SLAM/pull/161): that would delete its What's changed entry, and the check on pull requests only lets entries be added.

Two things still come from their publishers every night: SLA's LAMP web map (to check that the per-license links work) and GeoSearch, for the few addresses the City's address file cannot match.

| What | Dataset | ID |
|---|---|---|
| Liquor license applications | SLA Pending Licenses (data.ny.gov) | `f8i8-k2gm` |
| Liquor licenses | SLA Active Licenses (data.ny.gov) | `9s3h-dpkz` |
| Past liquor licenses | SLA Inactive Licenses (data.ny.gov) | `6dg3-2z7i` |
| Registered cannabis retail dealers | NYS Registered Retail Dealers of Adult-use Cannabis Products (data.ny.gov) | `gttd-5u6y` |
| Cannabis licenses (and applicants with proximity protection) | Current OCM Licenses (data.ny.gov) | `jskf-tt3q` |
| Outdoor dining | Dining Out NYC Locations (NYC Open Data) | `fpeh-f7ci` |
| Street events | NYC Permitted Event Information (NYC Open Data) | `tvpp-9vvx` |
| 311 complaints | 311 Service Requests from 2020 to Present (NYC Open Data) | `erm2-nwe9` |
| Health inspections | DOHMH New York City Restaurant Inspection Results (NYC Open Data) | `43nn-pn8j` |
| Certificates of occupancy | DOB NOW: Certificate of Occupancy (NYC Open Data) | `pkdm-hqz6` |
| Schools (K-12) | Facilities Database (NYC Open Data) | `ji82-xba5` |
| Houses of worship | PLUTO, building classes M1-M4 and M9 (NYC Open Data) | `64uk-42ks` |
| Community districts | Community Districts (NYC Open Data) | `5crt-au7u` |
| Neighborhood names on the front page | 2020 Community District Tabulation Areas (NYC Open Data), kept in `site/src/lib/cityMap.js` because they change only with the census | `xn3r-zk6y` |
| Addresses | City Planning's Property Address Directory, as normalized by NYC Planning Labs | [CSV](https://planninglabs.nyc3.digitaloceanspaces.com/geosearch-data/latest/labs-geosearch-pad-normalized.csv) |

Each license links to its record on SLA's [LAMP](https://lamp.sla.ny.gov/) map. An address page shows every date and ID the three SLA datasets publish for a license (first issued, last issued, effective and expiration dates; legacy serial number; parent license; AKA address). None of the three publishes hours or method of operation (column lists checked 2026-11-07, [#63](https://github.com/BetaNYC/SLAM/issues/63)), and SLAM does not copy them from other pages; a test fails if the State adds such a column.

## Community review (draft)

`/review/` (`site/static/review/`) is a standalone page where volunteers check what a computer read from New York State's Cannabis Control Board PDFs: one small picture of the page at a time, the value read, and three answers (Matches, Doesn't match, Can't tell). It is plain HTML, CSS and JavaScript copied into the build as-is; it does not touch the map, the pipeline or the SvelteKit app, and nothing links to it yet.

- **Data:** `items.json`, `batches.json` and `img/*.webp` are exported from BetaNYC's workspace, where the cannabis decision trail dataset is tracked; each item is in two batches of about 20. Pictures are cut from the State's own PDFs. Business information only, as the State publishes it; e-mail addresses and phone numbers inside a picture are blacked out.
- **Answers** stay in the browser (`localStorage`, per batch) until the volunteer downloads them or, once `ENDPOINT` in `review-core.js` is set, sends them. They are suggestions; BetaNYC staff decide. Contact fields are optional and never stored in the browser.
- **Guarded:** a Content-Security-Policy allows only this site's files (plus `https://www.beta.nyc` for sending), no analytics or third-party scripts, no `innerHTML`, `?batch=` checked against `batches.json`.
- **Framing:** a CSP in a `<meta>` tag cannot set `frame-ancestors`, and GitHub Pages cannot send that header (or `X-Frame-Options`). So `review.js` checks `window.top !== window.self` and, when the page is framed, hides every control and says to open it directly. That is a best-effort guard: a framing site that blocks scripts in the frame (`sandbox` without `allow-scripts`) gets a page that does nothing, which is also safe. A real `frame-ancestors 'none'` header needs a host that can send headers.
- **Sending:** after a successful send the batch is marked as sent in the browser, Send disappears, and "Send again" appears only after an answer changes. On HTTP 429 the page reads `Retry-After` for how long to wait, and says about an hour without it (the endpoint's limit window). The endpoint must list `Retry-After` in `Access-Control-Expose-Headers`, or the browser hides it from the page.
- **Tests:** `site/tests/communityReview.test.js` (request body, data shape, no `innerHTML`, CSP, sent state, Retry-After wording) and `site/e2e/review.spec.js` (axe on each screen, keyboard, the downloaded file, no requests to other sites, and with the endpoint mocked: send once, Send again after a change, 429 waits, framing).

## Contributing

Open an issue or a pull request against `v2`. Write facts, not verdicts: the site never says a place "violates", "meets" or is "eligible" for anything (a test checks). Every number on a page should come from a named source with a date.

## License and credit

GNU General Public License v3.0 (see [`LICENSE`](LICENSE)). Made by [BetaNYC](https://beta.nyc). Not an official City of New York product.

Lindsay Poirier of BetaNYC built the first SLAM in 2018, with and for community boards, on Carto.js and Chart.js. Zhi Keng He rebuilt it in Svelte in 2020. The site's About page tells the full history, issue by issue.

SLAM v2 was built by BetaNYC staff with the help of Claude, an AI coding assistant; see the site's About page for how.
