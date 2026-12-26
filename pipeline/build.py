"""SLAM v2 prototype pipeline.

    uv run python build.py            # fetch live, build site/static/data/
    uv run python build.py --offline  # rebuild from .cache/raw (no network)
    uv run python build.py --direct   # read every dataset from the City and the State

Reads NYC + NYS open data for the districts in sources.DISTRICTS from data.beta.nyc, BetaNYC's
nightly copies (slam_pipeline/pool.py). A dataset that cannot be read there comes from its publisher,
assigns points to districts with DuckDB spatial (an address on a district line is listed in
every district it touches, #88), groups records by address, finds what is nearby,
and writes static JSON/GeoJSON for the SvelteKit site. Safe to re-run: every
output file is rewritten whole; the geocode cache only ever grows.
"""

from __future__ import annotations

import argparse
import collections
import csv
import json
import sys
import time
import urllib.parse
from datetime import UTC, datetime
from pathlib import Path

import duckdb

from slam_pipeline import districts as dmod
from slam_pipeline import lookup, net, padmatch, spatial
from slam_pipeline import pool as poolmod
from slam_pipeline.net import log
from slam_pipeline.sources import (
    COMPLAINTS_311_LOCATION_TYPES,
    COMPLAINTS_311_TYPES,
    COMPLAINTS_311_START,
    COMPLAINTS_311_END,
    DISTRICT_SOURCE,
    DISTRICTS,
    CITY_ZIPS,
    COUNTY_NAMES,
    LICENSE_COUNT_EXTRA_COUNTIES,
    PLACE_OF_WORSHIP_CLASSES,
    SCHOOL_NOTES,
    SLA_LICENSE,
    SLA_RULES,
    CANNABIS_RULES,
    SOURCES,
    SOURCES_BY_KEY,
    WORSHIP_CLASSES,
    _sql_list,
)
from slam_pipeline.transform import (
    GEOSEARCH_MIN_CONFIDENCE,
    GEOSEARCH_SIZE,
    GRADE_BUCKETS,
    GRADE_LABEL,
    LIQUOR_COUNT_FT,
    LICENSE_POINT_SLACK_FT,
    CANNABIS_SCHOOL_FT,
    CANNABIS_WORSHIP_FT,
    CANNABIS_SOURCES,
    SW_BUFFER_FT,
    SW_LIST_FT,
    accept_geosearch,
    address_query,
    building_street,
    bbox_with_margin,
    board_311_slug,
    verify_lamp_layers,
    check_columns,
    check_rows,
    drop_repeats,
    count_by_type,
    count_by_type_year,
    events_for_district,
    grade_bucket,
    group_addresses,
    house_number,
    is_on_premises_liquor,
    key_pages,
    normalize_311,
    normalize_address,
    normalize_co,
    normalize_event,
    normalize_record,
    normalize_school,
    normalize_worship,
    page_co_bin,
    pick_address_hit,
    place_restaurant,
    recent_311,
    reduce_inspections,
    same_street,
    slim_geosearch,
    street_name,
)

HERE = Path(__file__).resolve().parent
CACHE = HERE / ".cache"
RAW = CACHE / "raw"
GEOCODE_CACHE = CACHE / "geocode.json"
ADDRESS_GEOCODE_CACHE = CACHE / "geocode-address.json"  # address pages, keyed by query text
OUT = HERE.parent / "site" / "static" / "data"

NEARBY_FT = LIQUOR_COUNT_FT  # one distance for everything "around" an address (#148)
C311_RECENT_DISTRICT = 200  # rows in the district tab
C311_RECENT_ADDRESS = 10  # rows listed on an address page
C311_COMPARE_M = 25  # reported only: how many complaints a 25 m radius would have matched
GEOSEARCH = "https://geosearch.planninglabs.nyc/v2/search"  # https://geosearch.planninglabs.nyc/docs/
GEOCODE_MIN_INTERVAL = 0.25  # seconds between requests -> at most 4 req/s
ADDRESS_GEOCODE_INTERVAL = 0.35  # address pages: serial, a little gentler still
# The site's search box falls back to the nearest address page within this many metres
# when the BIN it picked has no page (site/src/lib/addressSearch.js reads it from
# lookup/index.json). Small on purpose: on a dense block 25 m reaches the next building, but
# SLA points sit about 25 m from the PAD address point (44 Wilson Ave: 25 m), so 30 m it is;
# the page then says it is the nearest page and how far away.
NEAREST_PAGE_M = 30

# Fields whose absence anywhere in the returned rows means the build is wrong.
REQUIRED_IN_ROWS = {
    "liquor_pending": ["application_id", "actual_address_of_premises", "georeference"],
    "liquor_active": ["licensepermitid", "actualaddressofpremises", "georeference"],
    "liquor_inactive": ["license_permit_id", "actual_address_of_premises", "georeference"],
    "cannabis_retail": ["ocm_license_number", "physical_address", "georeference"],
    "cannabis_license": ["application_number", "address_line_1", "license_status"],
    "dining_out": ["street", "latitude", "longitude", "community_board"],
    "street_events": ["event_id", "event_name", "community_board", "event_borough"],
    "complaints_311": ["unique_key", "created_date", "complaint_type", "incident_address",
                       "latitude", "longitude", "community_board"],
    "restaurant_inspections": ["camis", "dba", "inspection_date", "grade", "community_board",
                               "latitude", "longitude", "bin"],
    "co_dobnow": ["bin", "c_of_o_number", "c_of_o_issuance_date"],
    "schools": ["uid", "facname", "factype", "latitude", "longitude", "xcoord", "ycoord"],
    "worship": ["bbl", "bldgclass", "latitude", "longitude", "xcoord", "ycoord"],
}
# handled by their own normalizers
NOT_RECORDS = ("street_events", "complaints_311", "restaurant_inspections", "co_dobnow",
               "schools", "worship")
RESTAURANT_RECENT_INSPECTIONS = 10  # all inspections listed per restaurant on an address page


RESTAURANT_BOARD_SLUG = {str(d["boro_cd"]): slug for slug, d in DISTRICTS.items()}


def _coords(geom: dict):
    """Every [lon, lat] in a GeoJSON Polygon / MultiPolygon."""
    c = geom["coordinates"]
    rings = c if geom["type"] == "Polygon" else [r for poly in c for r in poly]
    for ring in rings:
        yield from ring


def write_json(path: Path, obj) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(obj, separators=(",", ":"), default=str))
    tmp.replace(path)


def extra_county_where(box) -> str:
    """SoQL for active licenses in LICENSE_COUNT_EXTRA_COUNTIES inside box (min lon, min lat,
    max lon, max lat)."""
    return (f"upper(premisescounty) in {_sql_list(c.upper() for c in LICENSE_COUNT_EXTRA_COUNTIES)} AND "
            f"within_box(georeference, {box[3]:.6f}, {box[0]:.6f}, {box[1]:.6f}, {box[2]:.6f})")


def top_up_311(s, where: str, rows: list[dict]) -> list[dict]:
    """Guard against a stale page (seen 2026-11-05: a full paged fetch stopped at 2026-11-01
    while the portal already had complaints through 2026-11-04). Ask once more, sorted newest
    first, for anything created after the newest row we got, and add rows we do not have."""
    newest = max(r["created_date"] for r in rows)
    newer = net.fetch_all(s.domain, s.id, select=s.fields,
                          where=f"{where} AND created_date > '{newest}'",
                          order="created_date DESC, unique_key", page_size=5000)
    have = {r["unique_key"] for r in rows}
    add = [r for r in newer if r["unique_key"] not in have]
    if add:
        log("topped_up", source=s.key, rows=len(add), newest_before=newest[:10],
            newest_after=max(r["created_date"] for r in add)[:10])
    return rows + add


def check_outlines(got: dict) -> None:
    """Every district SLAM builds is there, once, with a shape."""
    cds = [int(f["properties"]["boro_cd"]) for f in got["features"]]
    dmod.check_citywide(cds)
    if missing := {d["boro_cd"] for d in DISTRICTS.values()} - set(cds):
        raise RuntimeError(f"no outline for {sorted(missing)}")
    for f in got["features"]:
        if not [(float(x), float(y)) for x, y in _coords(f["geometry"])]:
            raise RuntimeError(f"empty outline for {f['properties']['boro_cd']}")


def warn(text: str) -> None:
    """A line people see: on GitHub it is a yellow note on the run's own page."""
    print(f"::warning title=data.beta.nyc::{text}", flush=True)


def open_pool(direct: bool) -> "poolmod.Pool | None":
    if direct:
        return None
    try:
        return poolmod.Pool(CACHE / "pool")
    except Exception as exc:  # whatever is wrong there, the build goes on without it
        log("pool_unavailable", error=str(exc)[:300])
        warn(f"not used for this build, every dataset came from its publisher: {str(exc)[:300]}")
        return None


def open_dataset(pool, key: str, domain: str, did: str, fields: list[str]) -> dict:
    """A dataset's name, columns and update time, from our copy or else from its publisher.
    `via` in the answer says which one the rows must come from too."""
    if pool:
        try:
            meta = pool.open(did, since=int(COMPLAINTS_311_START[:4]))
            if "columns" in meta:
                check_columns(key, fields, meta)
            return meta
        except Exception as exc:
            log("pool_fallback", source=key, dataset=did, error=str(exc)[:300])
            warn(f"{key} ({did}) came from {domain} instead: {str(exc)[:300]}")
    meta = net.view_metadata(domain, did)
    check_columns(key, fields, meta)
    return meta


def load_or_fetch(key: str, offline: bool, fetch):
    p = RAW / f"{key}.json"
    if offline:
        if not p.exists():
            sys.exit(f"--offline but no cached raw data at {p}; run once without --offline")
        return json.loads(p.read_text())
    data = fetch()
    write_json(p, data)
    return data


# ------------------------------------------------------------------ geocode


def geocode_cannabis(records: list[dict], offline: bool) -> dict:
    cache = json.loads(GEOCODE_CACHE.read_text()) if GEOCODE_CACHE.exists() else {}
    stats = {"requested": 0, "cached": 0, "accepted": 0, "rejected": 0}
    last = 0.0
    for r in records:
        if r["lon"] is not None or not r.get("street"):
            continue
        q = f"{r['street']}, {r.get('city', '')}, NY {r.get('zip', '')}".strip()
        if q in cache:
            stats["cached"] += 1
            resp = cache[q]
        elif offline:
            continue
        else:
            wait = GEOCODE_MIN_INTERVAL - (time.monotonic() - last)
            if wait > 0:
                time.sleep(wait)
            last = time.monotonic()
            url = GEOSEARCH + "?" + urllib.parse.urlencode({"text": q, "size": 1})
            try:
                full = net.get_json(url)
            except RuntimeError as exc:
                log("geocode_error", query=q, error=str(exc))
                continue
            # Cache only what accept_geosearch reads, to keep the cache small.
            resp = {"features": [{"geometry": f["geometry"],
                                  "properties": {k: f["properties"].get(k) for k in
                                                 ("confidence", "accuracy", "housenumber",
                                                  "label")}}
                                 for f in full.get("features", [])[:1]]}
            cache[q] = resp
            stats["requested"] += 1
        hit = accept_geosearch(resp, house_number(r["street"]))
        if hit:
            r["lon"], r["lat"] = hit
            r["geocoded"] = True
            stats["accepted"] += 1
        else:
            stats["rejected"] += 1
    write_json(GEOCODE_CACHE, cache)
    log("geocode_done", **stats)
    return stats


def geocode_addresses(groups: dict[str, dict], offline: bool,
                      pad: "padmatch.PadIndex | None" = None, reg: dict | None = None,
                      geosearch: bool = True) -> tuple[dict, dict]:
    """Match every address group to a building. First the City's own address file in DuckDB
    (slam_pipeline/padmatch.py, BetaNYC/SLAM#86), then GeoSearch /v2/search for what the file
    cannot match (serial, polite, cached on disk). `reg` names every district a group can be in
    (districts.registry; default DISTRICTS). `geosearch=False` stops at the address file: used
    for boundary candidates (#88), so looking for them never adds GeoSearch requests.
    Returns (group id -> hit, stats)."""
    reg = reg or DISTRICTS
    cache = json.loads(ADDRESS_GEOCODE_CACHE.read_text()) if ADDRESS_GEOCODE_CACHE.exists() else {}
    stats = {"addresses": len(groups), "requested": 0, "cached": 0, "errors": 0,
             "not_in_cache_offline": 0, "matched": 0, "matched_with_bin": 0,
             "low_confidence": 0, "unmatched": 0, "matched_by_pad_file": 0,
             "matched_by_geosearch": 0, "pad_rules": {}}
    if pad:
        stats["pad_file"] = {**json.loads((CACHE / "pad" / "pad.json").read_text()),
                             "version": pad.version, "rows": pad.rows}
    geo: dict[str, dict] = {}
    last = 0.0
    for gid, g in sorted(groups.items()):
        borough = reg[g["district"]]["borough"]
        if pad:
            near = (g["lon"], g["lat"]) if g.get("lon") is not None else None
            # The group's point is the average of its records' own points. SLA's are generated by
            # data.ny.gov and can be far off (#96), so a group with an SLA record does not count
            # as a trusted point; others (DOT, OCM via GeoSearch) do (code review S1).
            trusted = not any(r["source"] in ("liquor_pending", "liquor_active", "liquor_inactive")
                              for r in g["records"])
            hit = pad.lookup(g["street"], padmatch.BORO_DIGIT[borough.upper()], g.get("zip"), near,
                             near_reliable=trusted)
            if hit:
                geo[gid] = hit
                stats["matched"] += 1
                stats["matched_by_pad_file"] += 1
                stats["matched_with_bin"] += bool(hit["bin"])
                stats["pad_rules"][hit["rule"]] = stats["pad_rules"].get(hit["rule"], 0) + 1
                continue
        q = address_query(g["street"], borough) if geosearch else None
        resp = None
        if not q:
            pass
        elif q in cache:
            stats["cached"] += 1
            resp = cache[q]
        elif offline:
            stats["not_in_cache_offline"] += 1
        else:
            wait = ADDRESS_GEOCODE_INTERVAL - (time.monotonic() - last)
            if wait > 0:
                time.sleep(wait)
            last = time.monotonic()
            url = GEOSEARCH + "?" + urllib.parse.urlencode({"text": q, "size": GEOSEARCH_SIZE})
            try:
                resp = slim_geosearch(net.get_json(url, retries=4))
                cache[q] = resp
                stats["requested"] += 1
                if stats["requested"] % 100 == 0:
                    write_json(ADDRESS_GEOCODE_CACHE, cache)  # keep progress if interrupted
                    log("address_geocode_progress", requested=stats["requested"])
            except RuntimeError as exc:
                stats["errors"] += 1
                log("address_geocode_error", query=q, error=str(exc))
        hit = pick_address_hit(resp, g["street"], borough)
        geo[gid] = hit
        stats[hit["status"]] += 1
        stats["matched_by_geosearch"] += hit["status"] == "matched"
        stats["matched_with_bin"] += bool(hit["bin"])
    write_json(ADDRESS_GEOCODE_CACHE, cache)
    log("address_geocode_done", **stats)
    return geo, stats


def record_boro(r: dict, pad: "padmatch.PadIndex | None") -> str | None:
    """The borough digit of a State record: its county's, or its ZIP's when the county is blank or
    not in the city. ZIPs shared with Nassau (11001, 11040) do not count."""
    z = (r.get("zip") or "")[:5]
    return padmatch.BORO_DIGIT.get((r.get("county") or "").upper()) or (
        pad.zip_boro.get(z) if pad and z.startswith(CITY_ZIPS) else None)


def shop_addresses(recs: list[dict], pad) -> list[dict]:
    """Put each cannabis shop where its license is. The State's retail-dealer list often has the
    owner's address, even an apartment: on 2026-12-24, 22 of 282 rows were not at the place the
    Office of Cannabis Management licensed (OCM-CAURD-24-000176 is at 151 Dyckman St; the dealer list
    has it on W 24th St), and a dozen had a cut-off or cluttered address. When the City's address file knows the licensed address and the row is
    somewhere else, the row takes the license's address. Rows licensed outside the city are dropped."""
    if not pad:
        return recs

    def outside(r) -> bool:
        return bool(r.get("zip")) and not r["zip"].startswith((*CITY_ZIPS, "110"))  # 110: both sides of the line

    def hit(r) -> dict | None:
        boro = pad.zip_boro.get((r.get("zip") or "")[:5]) or record_boro(r, pad)
        return pad.lookup(r["street"], boro, r["zip"]) if boro else None

    licensed: dict[str, list] = {}
    for r in recs:
        if r["source"] == "cannabis_license" and r.get("license_number") and r["street"]:
            licensed.setdefault(r["license_number"], []).append(r)
    moved, out = [], []
    for r in recs:
        lic = licensed.get(r["rid"], []) if r["source"] == "cannabis_retail" else []
        if r["source"] in CANNABIS_SOURCES and (outside(r) or lic and all(map(outside, lic))):
            moved.append(f"{r['rid']} {r['street']}: outside the city")
            continue
        out.append(r)
        here, there = lic and hit(r), [(x, h) for x in lic if (h := hit(x))]
        if there and not (here and any(h["bbl"] == here["bbl"] for _, h in there)):
            x, h = there[0]
            moved.append(f"{r['rid']} {r['street']}: {x['street']}")
            r.update({k: x[k] for k in ("street", "street2", "city", "zip", "county", "akey", "aid") if k in x},
                     lon=h["lon"], lat=h["lat"], geocoded=True)
    log("cannabis_at_licensed_address", rows=moved)
    return out


def place_without_point(con, recs: list[dict], pad: "padmatch.PadIndex | None") -> tuple[list[dict], dict]:
    """SLA licenses and applications the State gives no usable map point (#92): no
    `georeference` at all, or one that lands outside the city.

    Each is looked up in the City's address file. A match gives the record the City's point
    (`geocoded`), and it is placed in a district like any other. A point outside the city is
    second-guessed only when the ZIP is one the City's file knows, so a Buffalo store filed under
    Bronx County stays outside the city. Returns (records still without a place, stats); each of
    those carries `why`: "none" (no point) or "outside". They are listed, never dropped.
    Needs `districts_all` and `districts_sp` (spatial.load_districts)."""
    lic = {str(i): r for i, r in enumerate(recs) if r["source"] in SLA_LICENSE["fields"]}
    con.execute("CREATE OR REPLACE TEMP TABLE _lic (id VARCHAR, lon DOUBLE, lat DOUBLE)")
    pts = [[i, r["lon"], r["lat"]] for i, r in lic.items() if r["lon"] is not None]
    spatial.insert_points(con, "_lic", pts)
    # In no district by simple containment, then not even near one (piers, shoreline).
    off = con.execute("""SELECT id, lon, lat FROM _lic l WHERE NOT EXISTS (
        SELECT 1 FROM districts_all d WHERE ST_Contains(d.geom, ST_Point(l.lon, l.lat)))""").fetchall()
    near = spatial.districts_near(con, off, dmod.BOUNDARY_CANDIDATE_FT)
    outside = {i for i, _, _ in off if i not in near}
    todo, hits = [], {}
    for i, r in lic.items():
        if r["lon"] is not None and i not in outside:
            continue
        boro = record_boro(r, pad)
        todo.append((i, r, boro))
        if pad and boro and (i not in outside or (r.get("zip") or "")[:5] in pad.zip_boro):
            hits[i] = pad.lookup(r.get("street"), boro, r.get("zip"))
    # A City point off every district (Ellis Island, 833 ft out) would drop the license again, so it does not count.
    on_map = spatial.districts_near(con, [(i, h["lon"], h["lat"]) for i, h in hits.items() if h],
                                    dmod.BOUNDARY_FT)
    left, stats = [], {k: {"no_point": 0, "outside_city": 0, "placed_by_address_file": 0,
                           "in_airport_zip": 0, "listed": 0}
                       for k in SLA_LICENSE["fields"]}
    for i, r, boro in todo:
        why = "outside" if i in outside else "none"
        if why == "outside" and i not in on_map and r["county"] and r["county"].upper() not in padmatch.BORO_DIGIT:
            continue  # another county's license, pulled only for a mistyped ZIP (East Meadow, 111554)
        st = stats[r["source"]]
        st["outside_city" if why == "outside" else "no_point"] += 1
        if i in on_map:
            r["lon"], r["lat"], r["geocoded"] = hits[i]["lon"], hits[i]["lat"], True
            st["placed_by_address_file"] += 1
        elif why == "none" and (cd := dmod.AIRPORT_ZIPS.get((r.get("zip") or "")[:5])):
            r["district"] = dmod.slug(cd)  # still has no point, so it is on no map
            st["in_airport_zip"] += 1
        else:
            r["why"] = why
            boro = boro or padmatch.BORO_DIGIT.get(r.get("city", "").upper())  # 10163 is only mailboxes
            r["borough"] = dmod.BOROUGHS[int(boro)] if boro else r["county"]
            left.append(r)
            st["listed"] += 1
    log("licenses_without_point", **stats)
    return left, stats


def wrong_borough_hit(r: dict, at: set[str], pad) -> dict | None:
    """The City's file's answer for a license the State's map puts in another borough (`at`, borough
    digits) than its own county and city name both do. Tavern on the Green, New York, New York County
    had a point in Williamsburg (#92). A point still stands when the ZIP is not the county's and the
    address is in the point's borough: most often the county is the slip."""
    boro = padmatch.BORO_DIGIT.get(r["county"].upper())
    if not pad or not boro or boro in at or padmatch.BORO_DIGIT.get((r.get("city") or "").upper()) != boro:
        return None
    if pad.zip_boro.get((r.get("zip") or "")[:5]) != boro and any(
            (h := pad.lookup(r["street"], b, r["zip"])) and (h["bbl"] or "")[:1] in at for b in at):
        return None
    return pad.lookup(r["street"], boro, r["zip"])


def place_by_city_file(con, recs: list[dict], city_hit, pad=None) -> list[str]:
    """Two more ways a license can miss its district (#92), both answered by the City's address file:
    a cannabis row with no point that GeoSearch did not match, and a State point far from every
    built district for an address that is in one (10 Peter Minuit Plaza, placed on Staten Island).
    A State point is only overruled when the file's ZIP is the record's own, or its borough is the
    record's county (405 Lexington Ave has a ZIP of its own). Changes the records in
    place; returns "rid street: district" for each one placed. Needs the `districts` table."""
    built = [s for s, in con.execute("SELECT slug FROM districts").fetchall()]
    lic = {str(i): r for i, r in enumerate(recs)
           if r["source"] in SLA_LICENSE["fields"] or r["source"] in CANNABIS_SOURCES}
    pts = [(i, r["lon"], r["lat"]) for i, r in lic.items() if r["lon"] is not None]
    near = spatial.districts_near(con, pts, dmod.BOUNDARY_CANDIDATE_FT)
    hits = {}
    for i, r in lic.items():
        no_point = r["lon"] is None and r["source"] in CANNABIS_SOURCES
        far = r["lon"] is not None and not any(s in built for s, _ in near.get(i, []))
        if (no_point or far) and (hit := city_hit(r)) and (
                no_point or hit["zip"] == (r.get("zip") or "")[:5]
                or (hit["bbl"] or "")[:1] == padmatch.BORO_DIGIT.get(r["county"].upper())):
            hits[i] = hit
        elif i in near and pad:
            at = {str(dmod.BORO_OF[s[:2]]) for s, _ in near[i]}
            if hit := wrong_borough_hit(r, at, pad):
                hits[i] = hit
            elif r["source"] in SLA_LICENSE["fields"]:
                says = {record_boro(r, pad), padmatch.BORO_DIGIT.get((r.get("city") or "").upper()),
                        pad.zip_boro.get((r.get("zip") or "")[:5])}
                r["wrong_borough"] = len(says) == 1 and None not in says and not says & at
    placed = []
    for i, ds in spatial.districts_near(con, [(i, h["lon"], h["lat"]) for i, h in hits.items()], 0.01).items():
        if ds[0][0] in built and ds[0][0] not in {s for s, _ in near.get(i, [])}:
            r = lic[i]
            r["lon"], r["lat"], r["geocoded"] = hits[i]["lon"], hits[i]["lat"], True
            placed.append(f"{r['rid']} {r['street']}: {ds[0][0]}")
    log("placed_by_city_file", placed=placed)
    return placed


def place_dining_outside_city(con, rows: list[tuple[dict, dict]], pad) -> dict[str, str]:
    """Outdoor dining whose point is outside the city, placed by the City's address file. The row's
    own borough comes before its board's: 2339 & 2343 Arthur Ave, Bronx has a point in Massachusetts
    and a Brooklyn board; 113 Franklin St has a Brooklyn board, a New Jersey point and no borough
    (#92). Changes the points in place; returns {rid: district}. Needs `districts_sp`."""
    near = spatial.districts_near(con, [(str(i), r["lon"], r["lat"]) for i, (r, _) in enumerate(rows)
                                        if r["lon"] is not None], dmod.BOUNDARY_CANDIDATE_FT)
    placed = {}
    for i, (r, row) in enumerate(rows):
        if r["lon"] is None or str(i) in near or not pad:
            continue
        boro = padmatch.BORO_DIGIT.get((row.get("borough") or "").upper()) or (row.get("community_board") or "")[:1]
        hit = pad.lookup(r["street"], boro, r["zip"])
        at = hit and spatial.districts_near(con, [("x", hit["lon"], hit["lat"])], 0.01).get("x")
        if at:
            r["lon"], r["lat"], r["geocoded"] = hit["lon"], hit["lat"], True
            placed[r["rid"]] = at[0][0]
    log("dining_outside_city", placed=placed)
    return placed


# ------------------------------------------------------------------ main


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--offline", action="store_true", help="reuse .cache/raw, no network")
    ap.add_argument("--direct", action="store_true",
                    help="read every dataset from the City and the State, not from data.beta.nyc")
    ap.add_argument("--anyway", action="store_true",
                    help="go on when a source has no rows: only when you know that it really has none")
    args = ap.parse_args(argv)
    started = datetime.now(UTC)
    log("start", offline=args.offline, out=str(OUT))

    # ---- metadata + schema checks (fail loud before fetching rows)
    metas = {}
    pool = open_pool(args.direct or args.offline)
    for s in [DISTRICT_SOURCE, *[vars(x) | {"key": x.key} for x in SOURCES]]:
        key, dom, did = s["key"], s["domain"], s["id"]
        meta = load_or_fetch(f"views_{key}", args.offline,
                             lambda key=key, dom=dom, did=did, f=s["fields"]: open_dataset(pool, key, dom, did, f))
        if args.offline and "columns" in meta:
            check_columns(key, s["fields"], meta)
        metas[key] = {"id": did, "domain": dom, "name": meta.get("name") or s.get("title"),
                      "rowsUpdatedAt": meta.get("rowsUpdatedAt"),
                      "url": f"https://{dom}/d/{did}",
                      # the server the rows were read from, and when it copied them; else the publisher
                      "via": meta.get("via"), "copied": meta.get("copied")}
    pooled = {k for k, m in metas.items() if m["via"]}
    log("schema_ok", sources=len(metas), from_pool=len(pooled))

    def from_pool_or(key: str, ours, theirs, check=lambda got: None, only_part=False):
        """ours() for a dataset opened above; theirs() for the rest, or if our copy cannot be read or
        does not pass `check`. `only_part`: the dataset's main rows still came from our copy."""
        if key in pooled:
            try:
                check(got := ours())
                return got
            except Exception as exc:
                log("pool_fallback", source=key, error=str(exc)[:300])
                warn(f"{key} came from its publisher instead: {str(exc)[:300]}")
                if not only_part:
                    pooled.discard(key)
                    meta = net.view_metadata(metas[key]["domain"], metas[key]["id"])
                    write_json(RAW / f"views_{key}.json", meta)  # what --offline reads
                    metas[key] |= {"name": meta.get("name"), "rowsUpdatedAt": meta.get("rowsUpdatedAt"),
                                   "via": None, "copied": None}
        return theirs()

    # ---- districts: every row of 5crt-au7u in one request, the 59 community districts and the
    # 12 Joint Interest Areas (#87; slam_pipeline/districts.py). SLAM builds only DISTRICTS
    # (dgeo); the rest are needed to tell when an address is on the line with a neighbor (#88).
    dgeo_all = load_or_fetch("districts_citywide", args.offline, lambda: from_pool_or(
        "districts", lambda: pool.geojson(DISTRICT_SOURCE["id"]),
        lambda: net.get_json(net.soql_url(DISTRICT_SOURCE["domain"], DISTRICT_SOURCE["id"],
                                          {"$order": "boro_cd", "$limit": 200}, fmt="geojson")),
        check=check_outlines))
    citywide = dmod.check_citywide(int(f["properties"]["boro_cd"]) for f in dgeo_all["features"])
    DREG = dmod.registry(int(f["properties"]["boro_cd"]) for f in dgeo_all["features"])
    log("districts", **{k: v for k, v in citywide.items() if k != "joint_interest_area_ids"})
    built_cds = {d["boro_cd"] for d in DISTRICTS.values()}
    dgeo = {"type": "FeatureCollection",
            "features": [f for f in dgeo_all["features"] if int(f["properties"]["boro_cd"]) in built_cds]}
    got = sorted(int(f["properties"]["boro_cd"]) for f in dgeo["features"])
    want = sorted(d["boro_cd"] for d in DISTRICTS.values())
    if got != want:
        raise RuntimeError(f"district polygons: expected boro_cd {want}, got {got}")

    # Bounding box of both districts, widened by SW_BUFFER_FT, for sources with no district
    # field (#60: schools, houses of worship, and the 500-foot license count).
    dx = [c[0] for f in dgeo["features"] for c in _coords(f["geometry"])]
    dy = [c[1] for f in dgeo["features"] for c in _coords(f["geometry"])]
    sw_box = bbox_with_margin(dx, dy, SW_BUFFER_FT)
    # SLA's open-data points can be up to a few thousand feet off (#96), so license rows are
    # pulled and checked against the City's address file within a wider box, then kept only if
    # the corrected point is inside sw_box. Points off by more than this are still missed.
    license_box = bbox_with_margin(dx, dy, SW_BUFFER_FT + LICENSE_POINT_SLACK_FT)

    def in_box(lon, lat) -> bool:
        return lon is not None and sw_box[0] <= lon <= sw_box[2] and sw_box[1] <= lat <= sw_box[3]

    # ---- rows
    raw = {}
    for s in SOURCES:
        where = s.where
        if s.bbox:
            la, lo = s.bbox
            where += (f" AND {la} between {sw_box[1]:.6f} and {sw_box[3]:.6f}"
                      f" AND {lo} between {sw_box[0]:.6f} and {sw_box[2]:.6f}")
        rows = load_or_fetch(s.key, args.offline, lambda s=s, where=where: from_pool_or(
            s.key, lambda: pool.rows(s.id, select=s.fields, where=where, order=s.order),
            lambda: net.fetch_all(s.domain, s.id, select=s.fields, where=where, order=s.order,
                                  page_size=s.page_size),
            check=lambda got: check_rows(s.key, got, REQUIRED_IN_ROWS[s.key])))
        if s.key == "complaints_311" and not args.offline and s.key not in pooled and rows:
            rows = top_up_311(s, where, rows)
        check_rows(s.key, rows, REQUIRED_IN_ROWS[s.key], args.anyway)
        if not rows:
            warn(f"{s.key} has no rows, and is used like that")
        log("fetched", source=s.key, rows=len(rows))
        if s.key.startswith(("liquor_", "cannabis_")):  # `order` is the license ID in all five
            n, rows = len(rows), drop_repeats(rows, s.order)
            if n > len(rows):
                log("repeated_rows_dropped", source=s.key, rows=n - len(rows))
        raw[s.key] = rows

    # Active licenses in the extra counties (Nassau, Westchester), inside the widened box, for the 500-foot
    # count only. georeference is a Socrata point, so the box is within_box(field, NW lat,
    # NW lon, SE lat, SE lon) (https://dev.socrata.com/docs/functions/within_box.html).
    lsrc = SOURCES_BY_KEY["liquor_active"]
    # LAMP's web map, to check the per-license link settings (#63). A failed fetch only drops
    # the per-license links; the map-location links stay.
    try:
        lamp_webmap = load_or_fetch("lamp_webmap", args.offline, lambda: net.get_json(
            SLA_LICENSE["lamp_records"]["webmap_data_url"]))
    except (RuntimeError, OSError, SystemExit) as exc:
        log("lamp_webmap_unavailable", error=str(exc))
        lamp_webmap = None
    if isinstance(lamp_webmap, dict) and "error" in lamp_webmap:  # ArcGIS errors come back as HTTP 200
        log("lamp_webmap_error", error=str(lamp_webmap.get("error"))[:300])
    lamp_query = verify_lamp_layers(lamp_webmap, SLA_LICENSE["lamp_records"]["layers"])
    log("lamp_query_links", sources=sorted(lamp_query))
    extra_liq = load_or_fetch("liquor_active_extra_counties", args.offline, lambda: from_pool_or(
        lsrc.key, lambda: pool.rows(lsrc.id, select=lsrc.fields, where=extra_county_where(license_box),
                                    order=lsrc.order),
        lambda: net.fetch_all(lsrc.domain, lsrc.id, select=lsrc.fields, where=extra_county_where(license_box),
                              order=lsrc.order, page_size=lsrc.page_size),
        check=lambda got: check_rows("liquor_active_extra_counties", got, REQUIRED_IN_ROWS["liquor_active"]),
        only_part=True))
    check_rows("liquor_active_extra_counties", extra_liq, REQUIRED_IN_ROWS["liquor_active"], args.anyway)
    in_city = {r["licensepermitid"] for r in raw["liquor_active"]}  # filed under Nassau, with a city ZIP
    extra_liq = [r for r in extra_liq if r["licensepermitid"] not in in_city]
    log("fetched", source="liquor_active_extra_counties", rows=len(extra_liq))

    if not args.offline:
        # "Data updated" on the site: when our server's nightly refresh began, if anything came from it.
        asof = pool.refresh["started"] if pooled else started.isoformat(timespec="seconds")
        write_json(RAW / "_fetched.json", {"fetched": asof})
    fetched_at = json.loads((RAW / "_fetched.json").read_text())["fetched"]

    # ---- normalize
    recs: list[dict] = []
    for s in SOURCES:
        if s.key in NOT_RECORDS:
            continue
        recs.extend(normalize_record(s, r) for r in raw[s.key])

    # Cannabis: drop OCM license rows already present in the retail-dealer list, at the same place: the
    # same ZIP or county. The two lists put a few licenses in different boroughs (#92:
    # OCM-CAURD-26-000371 is on Adam Clayton Powell Jr Blvd in one and in the Bronx in the other).
    # The retail list can also name one shop twice, with its address written two ways (587 5th Ave).
    pad = None
    if pool:
        try:
            pool.open(poolmod.ID_PAD)
            pad = padmatch.PadIndex(padmatch.ensure_pad(CACHE / "pad", False, log=log,
                                                        copy=pool.files[poolmod.ID_PAD][0]))
        except Exception as exc:
            log("pool_fallback", source="address_file", error=str(exc)[:300])
            warn(f"the City's address file came from its publisher instead: {str(exc)[:300]}")
    if not pad:
        pad_pq = padmatch.ensure_pad(CACHE / "pad", args.offline, log=log)
        pad = padmatch.PadIndex(pad_pq) if pad_pq else None
    recs = shop_addresses(recs, pad)
    retail, before = {}, len(recs)
    for r in recs:
        if r["source"] == "cannabis_retail" and r["rid"]:
            retail.setdefault(r["rid"], set()).update({(r["zip"] or "")[:5], (r["county"] or "").upper()} - {""})
    recs = [r for r in recs if not (r["source"] == "cannabis_license" and retail.get(r.get("license_number"), set())
                                    & {(r["zip"] or "")[:5], (r["county"] or "").upper()})]
    recs = list({(r["rid"], r["akey"]) if r["source"] == "cannabis_retail" and r["rid"] else i: r
                 for i, r in enumerate(recs)}.values())
    dup_dropped = before - len(recs)
    geo_stats = geocode_cannabis([r for r in recs if r["source"] == "cannabis_license"],
                                 args.offline)

    # ---- spatial: assign district with DuckDB spatial
    con = duckdb.connect()
    con.execute("INSTALL spatial; LOAD spatial;")
    # DuckDB 2.0 requires this to be explicit; true = [lon, lat] axis order everywhere
    # (see the error text DuckDB raises and https://duckdb.org/docs/stable/core_extensions/spatial/functions).
    con.execute("SET geometry_always_xy = true;")
    # districts_all / districts_sp: all 71 outlines (spatial.load_districts). districts: only the
    # ones SLAM builds, which is what every "which district is this in" join below uses.
    by_cd = {d["boro_cd"]: slug for slug, d in DISTRICTS.items()}
    spatial.load_districts(con, dgeo_all["features"], dmod.slug)
    con.execute("CREATE TABLE districts AS SELECT * FROM districts_all WHERE slug IN "
                + _sql_list(DISTRICTS))
    no_place, no_place_stats = place_without_point(con, recs, pad)
    city_points: dict[tuple, dict | None] = {}

    def city_hit(r) -> dict | None:
        """The City's address file's answer for a record; None when it has none. The ZIP's borough
        comes before the county: SLA files 71 7th Ave, 11217 (Brooklyn) under New York County (#92)."""
        boro = record_boro(r, pad)
        if not (pad and boro):
            return None
        near = (r["lon"], r["lat"]) if r["lon"] is not None else None
        k = (r.get("street"), pad.zip_boro.get((r.get("zip") or "")[:5], boro), r.get("zip"), near)
        if k not in city_points:
            city_points[k] = pad.lookup(*k)
        return city_points[k]

    placed_by_city = place_by_city_file(con, recs, city_hit, pad)
    # A license whose county, city and ZIP all name one borough and whose point is in another, at an
    # address no file knows (Whitehall Ferry Terminal, on Staten Island): no usable point.
    for r in recs:
        if r.pop("wrong_borough", False):
            r["lon"], r["lat"], r["why"] = None, None, "none"
            r["borough"] = dmod.BOROUGHS[int(record_boro(r, pad))]
            no_place.append(r)
            no_place_stats[r["source"]]["no_point"] += 1
            no_place_stats[r["source"]]["listed"] += 1

    con.execute("CREATE TABLE recs (i INT, lon DOUBLE, lat DOUBLE)")
    spatial.insert_points(con, "recs", [[i, r["lon"], r["lat"]] for i, r in enumerate(recs) if r["lon"] is not None])
    hits = con.execute("""
        SELECT r.i, d.slug FROM recs r JOIN districts d
          ON ST_Contains(d.geom, ST_Point(r.lon, r.lat))
    """).fetchall()
    pip = {i: slug for i, slug in hits}
    for i, r in enumerate(recs):
        r["district"] = pip.get(i) or r.get("district")
    # Dining Out carries the City's own community_board assignment, so keep it and only record
    # agreement.
    do_agree = do_total = 0
    board_to_slug = {d["boro_cd"]: slug for slug, d in DISTRICTS.items()}
    dining = list(zip([r for r in recs if r["source"] == "dining_out"], raw["dining_out"], strict=True))
    dining_placed = place_dining_outside_city(con, dining, pad)
    for r, raw_row in dining:
        city_slug = board_to_slug.get(int(raw_row.get("community_board") or 0))
        do_total += 1
        if r["rid"] in dining_placed:
            r["district"] = dining_placed[r["rid"]]
            continue
        do_agree += r["district"] == city_slug
        r["district"] = city_slug or r["district"]

    # Boundary candidates (#88): records whose own point is outside every district we build but
    # within BOUNDARY_CANDIDATE_FT of one. Their address may still be on the line, which only the
    # City's address point can tell (below). Only sources pulled by county can be candidates;
    # Dining Out keeps the City's own board.
    outside = [(str(i), r["lon"], r["lat"]) for i, r in enumerate(recs)
               if not r["district"] and r["lon"] is not None and r["source"] != "dining_out"]
    for si, near in spatial.districts_near(con, outside, dmod.BOUNDARY_CANDIDATE_FT).items():
        if any(s in DISTRICTS for s, _ in near):
            recs[int(si)]["district"] = near[0][0]  # the district the point is in, else the nearest
            recs[int(si)]["candidate"] = True
    inside = [r for r in recs if r["district"]]

    # ---- addresses: group by street + ZIP, geocode each group once, key pages on BIN (#59)
    groups = group_addresses(inside)
    cand_gids = {gid for gid, g in groups.items() if all(r.get("candidate") for r in g["records"])}
    addr_geo, addr_geo_stats = geocode_addresses(
        {k: g for k, g in groups.items() if k not in cand_gids}, args.offline, pad, DREG)
    cand_geo, cand_geo_stats = geocode_addresses(
        {k: groups[k] for k in cand_gids}, args.offline, pad, DREG, geosearch=False)
    addr_geo |= cand_geo
    addrs, aid_remap = key_pages(groups, addr_geo)

    # ---- addresses on a district line (#88; slam_pipeline/districts.py, BOUNDARY_FT). A page
    # whose City address point is within BOUNDARY_FT of another district's line is listed in
    # every district it touches that SLAM builds, and says which line it is on. A page keeps
    # the district its records were placed in (the data as published). A boundary candidate's
    # page is kept only if its City point is on the line of a district we build.
    city_pts = [(a["id"], a["lon"], a["lat"]) for a in addrs.values()
                if a["point"]["source"] == "geosearch" and a["lon"] is not None
                and a["point"].get("matched_by") != "pad-nearest"]
    close = spatial.districts_near(con, city_pts, dmod.BOUNDARY_CANDIDATE_FT)
    line_near = {pid: [(s, ft) for s, ft in ds if ft <= dmod.BOUNDARY_FT] for pid, ds in close.items()}
    line_stats = {"boundary_ft": dmod.BOUNDARY_FT, "candidate_ft": dmod.BOUNDARY_CANDIDATE_FT,
                  "candidate_records": sum(1 for r in inside if r.get("candidate")),
                  "candidate_addresses": len(cand_gids), "candidate_geocode": cand_geo_stats,
                  "candidate_pages_kept": 0, "candidate_pages_dropped": 0,
                  "pages_on_a_line": 0, "pages_listed_in_two_or_more": 0, "on_a_line": [],
                  "far_from_state_point": [],
                  "rule": f"an address whose City point is within {dmod.BOUNDARY_FT:g} ft of a "
                          "district's line is listed in every district on that line that SLAM "
                          "builds; records outside every built district but within "
                          f"{dmod.BOUNDARY_CANDIDATE_FT:g} ft of one are matched to the City's "
                          "address file only, and kept when that point is in or on the line of a "
                          "built district"}
    for pid in list(addrs):
        a = addrs[pid]
        published = [s for s, _ in collections.Counter(
            r["district"] for r in a["records"] if not r.get("candidate")).most_common()]
        pl = dmod.place_on_lines(line_near.get(pid, []), published, DISTRICTS, DREG,
                                 {s for s, _ in close[pid]} if pid in close else None)
        if gone := [s for s in published if s not in pl["listed_in"]]:
            line_stats["far_from_state_point"].append(f"{pid} {a['street']}: {gone} -> {pl['listed_in']}")
        if not pl["listed_in"]:
            line_stats["candidate_pages_dropped"] += 1
            del addrs[pid]
            continue
        line_stats["candidate_pages_kept"] += not published
        a["district"], a["listed_in"] = pl["listed_in"][0], pl["listed_in"]
        if pl["line"]:
            a["line"] = {"note": pl["note"], "districts": [
                {"slug": s, "label": DREG[s]["label"], "built": s in DISTRICTS} for s in pl["line"]]}
            line_stats["pages_on_a_line"] += 1
            line_stats["on_a_line"].append(f"{pid} {a['street']}: {pl['note']}")
        line_stats["pages_listed_in_two_or_more"] += len(pl["listed_in"]) > 1
        for r in a["records"]:
            r["listed_in"] = pl["listed_in"]
    for r in inside:  # records with no address page: the district their point is in
        r.setdefault("listed_in", [] if r.get("candidate") else [r["district"]])
    inside = [r for r in inside if r["listed_in"]]
    line_stats["on_a_line"].sort()
    log("district_lines", **{k: v for k, v in line_stats.items()
                             if k not in ("on_a_line", "candidate_geocode")})
    # Addresses the City's file and GeoSearch could not match, for a person to review (#95).
    # Public data only (street, ZIP, the sources and record counts); written every build.
    review = []
    for gid, g in sorted(groups.items(), key=lambda kv: (kv[1]["district"], kv[1]["street"] or "")):
        hit = addr_geo.get(gid) or {"status": "unmatched"}
        if hit["status"] != "matched" and gid not in cand_gids:
            review.append({"district": g["district"], "street": g["street"], "zip": g["zip"],
                           "status": hit["status"], "geosearch_top_hit": hit.get("label") or "",
                           "sources": ";".join(sorted({r["source"] for r in g["records"]})),
                           "records": len(g["records"])})
    (OUT / "review").mkdir(parents=True, exist_ok=True)
    with open(OUT / "review" / "unmatched-addresses.csv", "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=["district", "street", "zip", "status", "geosearch_top_hit",
                                          "sources", "records"])
        w.writeheader()
        w.writerows(review)
    addr_geo_stats["unmatched_review_file"] = {"path": "review/unmatched-addresses.csv",
                                               "rows": len(review)}
    addr_geo_stats["pages"] = len(addrs)
    addr_geo_stats["pages_keyed_on_bin"] = sum(1 for a in addrs.values() if a["bin"])
    addr_geo_stats["pages_merged_from_several_keys"] = sum(1 for a in addrs.values()
                                                           if len(a["keys"]) > 1)
    for r in inside:
        r.pop("akey", None)

    # Page points (QA of #66): GeoSearch's PAD point when matched, else the records' average
    # (transform.page_point). A page stays in the district its records were assigned to (the
    # data as published). A GeoSearch point outside both districts is usually just across a
    # border street (Broadway, Flushing Ave, Canal St); those pages are still measured and say
    # where GeoSearch puts them. Only a point so far out that a 500 ft circle around it leaves
    # the pulled box (measure_box) gets no proximity facts: "nothing nearby" there would be
    # false. The page says so instead.
    # The City's point for each record on a matched page (#96). data.ny.gov generates SLA's
    # `georeference` from the address text, and for Queens numbers written without the hyphen it
    # lands blocks away (2026-11-05: 249 of 852 such licenses over 1,000 ft off; LAMP's own pins
    # were 92-203 ft from the City's point in a 4-license check). Records keep their own lon/lat;
    # plon/plat is what map dots, LAMP links and the 500 ft count use when present.
    for a in addrs.values():
        # Not for a page placed at the nearest listed number: that is a neighbor's point (review S6).
        if (a["point"]["source"] == "geosearch" and a["lon"] is not None
                and a["point"].get("matched_by") != "pad-nearest"):
            for r in a["records"]:
                r["plon"], r["plat"] = a["lon"], a["lat"]
    measure_box = bbox_with_margin(dx, dy, SW_BUFFER_FT - LIQUOR_COUNT_FT)
    con.execute("CREATE TABLE apts (id VARCHAR, lon DOUBLE, lat DOUBLE)")
    spatial.insert_points(con, "apts", [[a["id"], a["lon"], a["lat"]] for a in addrs.values() if a["lon"] is not None])
    a_pip = dict(con.execute("""
        SELECT a.id, d.slug FROM apts a JOIN districts d ON ST_Contains(d.geom, ST_Point(a.lon, a.lat))
    """).fetchall())
    point_stats = {"geosearch": 0, "records": 0, "no_point": 0,
                   "geosearch_outside_both_districts": 0, "geosearch_in_other_district": 0,
                   "not_measured_outside_pulled_area": 0,
                   "records_gap_over_30m": 0, "records_gap_over_100m": 0, "records_gap_median_m": None}
    gaps = []
    for a in addrs.values():
        src = a["point"]["source"]
        point_stats[src or "no_point"] += 1
        a["point"]["outside_districts"] = src == "geosearch" and a["id"] not in a_pip
        a["point"]["district"] = a_pip.get(a["id"])
        a["point"]["on_line"] = "line" in a
        a["point"]["measured"] = a["lon"] is not None and (
            not a["point"]["outside_districts"]
            or (measure_box[0] <= a["lon"] <= measure_box[2]
                and measure_box[1] <= a["lat"] <= measure_box[3]))
        point_stats["not_measured_outside_pulled_area"] += (a["lon"] is not None
                                                            and not a["point"]["measured"])
        if a["point"]["outside_districts"]:
            point_stats["geosearch_outside_both_districts"] += 1
        elif src == "geosearch" and a_pip.get(a["id"]) != a["district"]:
            point_stats["geosearch_in_other_district"] += 1
        g = a["point"]["records_gap_m"]
        if g is not None:
            gaps.append(g)
            point_stats["records_gap_over_30m"] += g > 30
            point_stats["records_gap_over_100m"] += g > 100
    if gaps:
        point_stats["records_gap_median_m"] = sorted(gaps)[len(gaps) // 2]
    point_stats["outside_sample"] = sorted(
        f"{a['id']} {a['street']}" for a in addrs.values() if a["point"]["outside_districts"])
    point_stats["not_measured"] = sorted(
        f"{a['id']} {a['street']}" for a in addrs.values()
        if a["lon"] is not None and not a["point"]["measured"])

    def measured(a) -> bool:
        """Pages whose proximity facts are computed."""
        return a["point"]["measured"]

    page_xy = [(a["id"], a["lon"], a["lat"]) for a in addrs.values() if measured(a)]
    # Feet in EPSG:2263, like the schools and the 500 ft license count, so one place never shows two
    # distances on a page (#148). Places with no page of their own are added further down.
    nearby: dict[str, list] = {}
    for a_id, b_id, ft in spatial.pairs_within(con, page_xy, page_xy, NEARBY_FT):
        if a_id != b_id:
            nearby.setdefault(a_id, []).append((ft, b_id, addrs[b_id]))

    # ---- 311 complaints: district by point-in-polygon; 311's own board only for agreement
    c311 = [normalize_311(r) for r in raw["complaints_311"]]
    for r in c311:  # street + ZIP key id -> address page id (a BIN where the page has one)
        r["aid"] = aid_remap.get(r["aid"], "")
    con.execute("CREATE TABLE c311 (i INT, lon DOUBLE, lat DOUBLE)")
    spatial.insert_points(con, "c311", [[i, r["lon"], r["lat"]] for i, r in enumerate(c311) if r["lon"] is not None])
    c_pip = dict(con.execute("""
        SELECT c.i, d.slug FROM c311 c JOIN districts d
          ON ST_Contains(d.geom, ST_Point(c.lon, c.lat))
    """).fetchall())
    c_agree = c_named = c_outside = c_nopoint = 0
    for i, r in enumerate(c311):
        r["district"] = c_pip.get(i)
        if r["lon"] is None:
            c_nopoint += 1
        elif r["district"] is None:
            c_outside += 1
        # 311 leaves some boards out ("0 Unspecified"); only a named one can agree or disagree.
        named = board_311_slug(r["board"], DISTRICTS)
        c_named += bool(named and r["district"])
        c_agree += bool(named) and r["district"] == named
        if r["lon"] is not None:  # 27 complaints at 399 Ellis St, Staten Island are just past the shoreline
            r["district"] = r["district"] or named
    # Listed in: the address page's districts for a complaint at an address on a line (#88),
    # else the district its point is in.
    for r in c311:
        page = addrs.get(r["aid"])
        r["listed_in"] = (page["listed_in"] if page and "line" in page
                          else [r["district"]] if r["district"] else [])
    # "At this address" = same normalized incident_address + ZIP as the address page
    # (see transform.normalize_311). All fetched rows are eligible, even ones whose point
    # falls just outside the polygon, because the address key, not the point, decides.
    c_at: dict[str, list] = {}
    for r in c311:
        if r["aid"] in addrs:
            c_at.setdefault(r["aid"], []).append(r)
    # Nearby: within NEARBY_FT of the address point, excluding complaints counted "at" it.
    c_near: dict[str, list] = {}
    c_within_compare = set()
    for a_id, ci, ft in spatial.pairs_within(con, page_xy, [(str(i), r["lon"], r["lat"]) for i, r in enumerate(c311)
                                                          if r["lon"] is not None], NEARBY_FT):
        r = c311[int(ci)]
        if ft * 0.3048 <= C311_COMPARE_M:
            c_within_compare.add(ci)
        if r["aid"] != a_id:
            c_near.setdefault(a_id, []).append(r)
    c_matched = sum(len(v) for v in c_at.values())
    c_through = max((r["date"] for r in c311), default="")
    # Year columns run from the configured start through the newest complaint's year.
    years = list(range(int(COMPLAINTS_311_START[:4]), int((c_through or COMPLAINTS_311_START)[:4]) + 1))

    # ---- restaurant inspections (#61): one restaurant per camis; district = DOHMH's own
    # community_board (the query filter), checked against point-in-polygon.
    rests = reduce_inspections(raw["restaurant_inspections"])
    rlist = list(rests.values())
    con.execute("CREATE TABLE rest (i INT, lon DOUBLE, lat DOUBLE)")
    spatial.insert_points(con, "rest", [[i, r["lon"], r["lat"]] for i, r in enumerate(rlist) if r["lon"] is not None])
    r_pip = dict(con.execute("""
        SELECT r.i, d.slug FROM rest r JOIN districts d ON ST_Contains(d.geom, ST_Point(r.lon, r.lat))
    """).fetchall())
    r_agree = r_with_point = 0
    r_disagree = []
    # No board and no point (799 of them on 2026-12-24): the City's address file says where.
    no_board = {r["camis"]: r for r in rlist if r["board"] not in RESTAURANT_BOARD_SLUG}
    for r in no_board.values():
        boro = padmatch.BORO_DIGIT.get(r["boro"].upper()) or (pad and pad.zip_boro.get(r["zip"]))
        if pad and boro and (hit := pad.lookup(r["street"], boro, r["zip"])):
            r["lon"], r["lat"], r["bin"] = hit["lon"], hit["lat"], r["bin"] or hit["bin"]
    placed = spatial.districts_near(con, [(c, r["lon"], r["lat"]) for c, r in no_board.items()
                                          if r["lon"] is not None], 0.01)
    for i, r in enumerate(rlist):
        r["district"] = RESTAURANT_BOARD_SLUG.get(r["board"])
        if r["camis"] in no_board:
            r["district"] = (placed[r["camis"]][0][0] if r["camis"] in placed else
                             dmod.slug(dmod.AIRPORT_ZIPS[r["zip"]]) if r["zip"] in dmod.AIRPORT_ZIPS else None)
            continue
        if r["lon"] is None:
            continue
        r_with_point += 1
        if r_pip.get(i) == r["district"]:
            r_agree += 1
        else:
            r_disagree.append({"camis": r["camis"], "board": r["board"], "pip": r_pip.get(i)})
    in_no_list = [r for r in no_board.values() if not r["district"]]
    no_board_stats = {"restaurants": len(no_board), "placed": len(no_board) - len(in_no_list),
                      "in_no_list": sorted(f"{r['camis']} {r['dba']}, {r['street']} {r['zip']}" for r in in_no_list)}
    log("restaurants_without_board", **{k: v for k, v in no_board_stats.items() if k != "in_no_list"})
    # Join to address pages: BIN first, then point (transform.place_restaurant).
    page_bins = {a["bin"]: a["id"] for a in addrs.values() if a["bin"]}
    pages_at: dict[str, list] = {}  # by address, so a restaurant is not checked against every page
    for a in addrs.values():
        streets = frozenset(normalize_address(r.get("street")) for r in a["records"])
        for st in streets if measured(a) else ():
            pages_at.setdefault(st, []).append((a["id"], a["lon"], a["lat"], bool(a["bin"]), streets))
    r_at: dict[str, list] = {}
    r_stats = {slug: {"restaurants": 0, "on_page_by_bin": 0, "on_page_by_point": 0,
                      "not_on_a_page": 0, "no_point": 0, "not_yet_inspected": 0}
               for slug in DISTRICTS}
    for r in rlist:
        r.update(place_restaurant(r, page_bins, pages_at.get(normalize_address(r["street"]), []), NEAREST_PAGE_M))
        r["bucket"] = grade_bucket(r)
        if r["aid"]:
            r_at.setdefault(r["aid"], []).append(r)
        if not r["district"]:
            continue
        st = r_stats[r["district"]]
        st["restaurants"] += 1
        st["no_point"] += r["lon"] is None
        st["not_yet_inspected"] += r["not_inspected"]
        if r["method"] == "bin":
            st["on_page_by_bin"] += 1
        elif r["method"] == "point":
            st["on_page_by_point"] += 1
        else:
            st["not_on_a_page"] += 1

    # ---- certificates of occupancy (#62): DOB NOW records by BIN; BIS is linked by BIN.
    co_by_bin: dict[str, list] = {}
    for row in raw["co_dobnow"]:
        c = normalize_co(row)
        if c["bin"]:
            co_by_bin.setdefault(c["bin"], []).append(c)
    for v in co_by_bin.values():
        v.sort(key=lambda c: (c["issued"], c["number"]), reverse=True)

    # ---- schools and houses of worship (#60). Straight lines, building point to building
    # point, in EPSG:2263 feet (slam_pipeline/spatial.py). Nothing here applies a rule.
    sw_con = spatial.connect()
    schools = [normalize_school(r, SCHOOL_NOTES) for r in raw["schools"]]
    worship = [normalize_worship(r, WORSHIP_CLASSES, PLACE_OF_WORSHIP_CLASSES) for r in raw["worship"]]
    # Axis-order guard: our projection of each lat/lon must land on the source's own x/y.
    sw_axis_gap = {
        "schools": round(spatial.check_axis_order(
            sw_con, [(f["lon"], f["lat"], f["x"], f["y"]) for f in schools], "schools"), 2),
        "worship": round(spatial.check_axis_order(
            sw_con, [(f["lon"], f["lat"], f["x"], f["y"]) for f in worship], "worship"), 2)}
    facs = [f for f in schools + worship if f["lon"] is not None]
    fac_by_id = {f["id"]: f for f in facs}
    con.execute("CREATE TABLE facs (id VARCHAR, lon DOUBLE, lat DOUBLE)")
    spatial.insert_points(con, "facs", [[f["id"], f["lon"], f["lat"]] for f in facs])
    for fid, slug in con.execute("""
        SELECT f.id, d.slug FROM facs f JOIN districts d ON ST_Contains(d.geom, ST_Point(f.lon, f.lat))
    """).fetchall():
        fac_by_id[fid]["district"] = slug
    # Per district: facilities inside it or within SW_BUFFER_FT of its line, with the distance
    # outside (0 inside). These are the map layer's points and the list view's rows (QA of #66:
    # the map note says every point is in the list view).
    fac_ft = {}  # (slug, facility id) -> feet outside the district
    for fid, slug, ft in con.execute(f"""
        SELECT f.id, d.slug,
               ST_Distance(ST_Transform(d.geom, 'EPSG:4326', 'EPSG:2263', always_xy := true),
                           ST_Transform(ST_Point(f.lon, f.lat), 'EPSG:4326', 'EPSG:2263',
                                        always_xy := true)) AS ft
          FROM facs f, districts d
         WHERE ft <= {SW_BUFFER_FT}
    """).fetchall():
        fac_ft[(slug, fid)] = ft
    page_pts = page_xy
    sw_near: dict[str, list] = {}
    for pid, fid, ft in spatial.pairs_within(sw_con, page_pts,
                                             [(f["id"], f["lon"], f["lat"]) for f in facs], SW_LIST_FT):
        sw_near.setdefault(pid, []).append((fac_by_id[fid], ft))
    def in_license_box(lon, lat) -> bool:
        return (lon is not None and license_box[0] <= lon <= license_box[2]
                and license_box[1] <= lat <= license_box[3])

    # Around an address, across the city line (#148): active licenses in Nassau and Westchester, one
    # place per building. They have no address page, so no id. Also any license no district lists.
    listed = {id(r) for r in inside}
    places: dict[str, dict] = {}
    for r in ([r for r in recs if id(r) not in listed and r["source"] != "dining_out"]
              + [normalize_record(lsrc, row) for row in extra_liq]):
        if not in_license_box(r["lon"], r["lat"]):
            continue
        hit = city_hit(r)
        lon, lat = (hit["lon"], hit["lat"]) if hit else (r["lon"], r["lat"])
        if in_box(lon, lat):
            key = (hit and hit["bin"]) or r["aid"] or f"pt:{lon:.5f},{lat:.5f}"
            places.setdefault(key, {"id": "", "street": building_street(r["street"]),
                                    "lon": lon, "lat": lat, "records": []})["records"].append(r)
    # A place that is the building of an address page (the State's point for it is far off) belongs on
    # that page, not around it.
    for key in [k for k in places if k in addrs]:
        page, p = addrs[key], places.pop(key)
        page["records"] += p["records"]
        page["listed_as"] = sorted({*page["listed_as"], *(f"{building_street(r['street'])} {(r['zip'] or '')[:5]}".strip()
                                                         for r in p["records"])})
        for r in p["records"]:
            r["aid"], r["plon"], r["plat"] = key, page["lon"], page["lat"]
    for pid, key, ft in spatial.pairs_within(sw_con, page_pts, [(k, p["lon"], p["lat"]) for k, p in places.items()],
                                             NEARBY_FT):
        nearby.setdefault(pid, []).append((ft, key, places[key]))
    # Cannabis Law §72(6): schools within 500 ft (a) and houses of worship within 200 ft (b), for
    # pages with a cannabis record only. Same straight-line, building-point method.
    cann_pages = [p for p in page_pts if any(r["source"] in CANNABIS_SOURCES for r in addrs[p[0]]["records"])]
    cann_near: dict[str, list] = {}
    for pid, fid, ft in spatial.pairs_within(sw_con, cann_pages,
                                             [(f["id"], f["lon"], f["lat"]) for f in facs], CANNABIS_SCHOOL_FT):
        f = fac_by_id[fid]
        if f["kind"] == "school" or (f["kind"] == "worship" and ft <= CANNABIS_WORSHIP_FT):
            cann_near.setdefault(pid, []).append((f, ft))
    # Active on-premises liquor licenses (SLA class mapping: transform.is_on_premises_liquor),
    # rows for the city plus Nassau and Westchester (extra_liq), kept when inside the widened box. One "premises" =
    # one address page, or one street + ZIP key for licenses without a page.
    onprem = []
    onprem_points = {"address_page": 0, "city_address_file": 0, "sla_point": 0}
    city_placed = {r["rid"]: (r["lon"], r["lat"]) for r in recs
                   if r["source"] == "liquor_active" and r.get("geocoded")}
    for row in raw["liquor_active"] + extra_liq:
        if not is_on_premises_liquor(row.get("type"), row.get("class")):
            continue
        r = normalize_record(lsrc, row)
        r["lon"], r["lat"] = city_placed.get(r["rid"], (r["lon"], r["lat"]))
        page = addrs.get(aid_remap.get(r["aid"], r["aid"]))
        on_page = bool(page and page["point"]["source"] == "geosearch" and page["lon"] is not None
                       and page["point"].get("matched_by") != "pad-nearest")
        if not on_page and not in_license_box(r["lon"], r["lat"]):
            continue
        # Measure from the City's point (#96): the license's address page when it has a matched
        # one; otherwise the City's address file for any row whose SLA point is within the wider
        # license box (a wrong point outside sw_box can still belong to a building inside it).
        if on_page:
            r["lon"], r["lat"] = page["lon"], page["lat"]
            onprem_points["address_page"] += 1
        elif hit := city_hit(r):
            r["lon"], r["lat"] = hit["lon"], hit["lat"]
            if hit["bin"] in addrs:
                r["aid"] = hit["bin"]  # the building has a page
            onprem_points["city_address_file"] += 1
        else:
            onprem_points["sla_point"] += 1
        if not in_box(r["lon"], r["lat"]):
            continue
        r["premises"] = aid_remap.get(r["aid"], r["aid"]) or f"pt:{r['lon']:.5f},{r['lat']:.5f}"
        r["code"] = str(row.get("class", "")).strip()
        r["county"] = str(row.get("premisescounty", "")).strip()
        onprem.append(r)
    liq_near: dict[str, list] = {}
    for pid, li, ft in spatial.pairs_within(sw_con, page_pts,
                                            [(str(i), r["lon"], r["lat"]) for i, r in enumerate(onprem)],
                                            LIQUOR_COUNT_FT):
        r = onprem[int(li)]
        if r["premises"] != pid:  # licenses at this address are not counted
            liq_near.setdefault(pid, []).append((r, ft))
    sw_stats = {slug: {"schools": 0, "worship": 0, "religious": 0, "pages": 0,
                       "pages_with_sw_within_200ft": 0, "pages_with_school": 0,
                       "pages_with_worship": 0, "pages_with_religious": 0,
                       "pages_with_3_or_more_premises_within_500ft": 0}
                for slug in DISTRICTS}
    for f in facs:
        if f.get("district"):
            sw_stats[f["district"]]["schools" if f["kind"] == "school" else f["kind"]] += 1
    liquor_classes = {}
    for r in onprem:
        liquor_classes.setdefault(r["code"], r["type"])

    # ---- events
    events = [normalize_event(r) for r in raw["street_events"]]

    # ---- outputs
    keep = ("source", "rid", "name", "legal_name", "dba", "street", "street2", "city", "zip",
            "type", "cls", "ltype", "lclass", "status", "date", "date_label", "issued",
            "operational", "aid", "lon", "lat", "plon", "plat", "geocoded")
    # The rest of each SLA license's record goes on address pages only (#63), so the district
    # lists stay the size they were.
    keep_full = keep + tuple(SLA_LICENSE["record"])

    def slim(r, full=False):
        return {k: r[k] for k in (keep_full if full else keep) if r.get(k) not in (None, "")}

    counts: dict[str, dict] = {}
    for slug, d in DISTRICTS.items():
        drecs = [slim(r) for r in inside if slug in r["listed_in"]]
        devents = events_for_district(events, d["borough"], d["cb"])
        lists = {k: [r for r in drecs if r["source"] == k] for k in
                 ("liquor_pending", "liquor_active", "liquor_inactive", "cannabis_retail",
                  "cannabis_license", "dining_out")}
        for k in lists:
            lists[k].sort(key=lambda r: (r.get("date", "")), reverse=True)
        lists["street_events"] = sorted(devents, key=lambda e: e["start"])
        counts[slug] = {k: len(v) for k, v in lists.items()}
        d311 = [r for r in c311 if slug in r["listed_in"]]
        counts[slug]["complaints_311"] = len(d311)
        lists["complaints_311"] = {"total": len(d311), "years": years, "through": c_through,
                                   "start": COMPLAINTS_311_START,
                                   "by_type_year": count_by_type_year(d311, years),
                                   "recent": recent_311(d311, C311_RECENT_DISTRICT)}
        drest = sorted((r for r in rlist if r["district"] == slug),
                       key=lambda r: (r["dba"], r["camis"]))
        counts[slug]["restaurant_inspections"] = len(drest)
        counts[slug]["schools"] = sw_stats[slug]["schools"]
        counts[slug]["worship"] = sw_stats[slug]["worship"]
        counts[slug]["religious"] = sw_stats[slug]["religious"]
        dfac = sorted(((fac_by_id[fid], ft) for (s2, fid), ft in fac_ft.items() if s2 == slug),
                      key=lambda p: (p[0]["kind"], p[0]["name"] or p[0]["street"], p[0]["id"]))
        lists["schools_worship"] = {
            "buffer_ft": SW_BUFFER_FT,
            "rows": [{"kind": f["kind"], "name": f["name"], "type": f["type"], "street": f["street"],
                      "ft_outside": round(ft), "note": f["note"]} for f, ft in dfac]}
        counts[slug]["co_dobnow"] = sum(1 for row in raw["co_dobnow"]
                                        if str(row.get("community_board")) == str(d["boro_cd"]))
        lists["restaurants"] = {
            "buckets": [{"bucket": b, "n": sum(1 for r in drest if r["bucket"] == b)}
                        for b in GRADE_BUCKETS],
            "total": len(drest), "stats": r_stats[slug],
            "rows": [{"camis": r["camis"], "dba": r["dba"], "street": r["street"], "zip": r["zip"],
                      "grade": r["bucket"],
                      "grade_date": (r["latest"] or {}).get("grade_date", ""),
                      "last_inspected": r["last_inspected"], "bin": r["bin"] or "",
                      "aid": r["aid"] or "", "placed": r["method"] or ""} for r in drest]}
        write_json(OUT / slug / "list.json", lists)
        # Map layer (#60): the same facilities as the list view, loaded only when switched on.
        write_json(OUT / slug / "schools-worship.geojson", {"type": "FeatureCollection", "features": [
            {"type": "Feature", "geometry": {"type": "Point",
                                             "coordinates": [round(f["lon"], 6), round(f["lat"], 6)]},
             "properties": {"k": f["kind"], "n": f["name"], "t": f["type"], "s": f["street"],
                            "o": round(ft)}}
            for f, ft in dfac]})
        feats = [{"type": "Feature", "geometry": {"type": "Point",
                                                  "coordinates": [r.get("plon", r["lon"]),
                                                                  r.get("plat", r["lat"])]},
                  "properties": {"source": r["source"], "name": r["name"], "aid": r.get("aid", ""),
                                 "street": r.get("street", ""), "status": r.get("status", "")}}
                 for r in drecs if r.get("lon") is not None]
        write_json(OUT / slug / "points.geojson", {"type": "FeatureCollection", "features": feats})
        # 311 dots in their own file so the map can load them only when the layer is on.
        # aid is set only when that address has a page.
        f311 = [{"type": "Feature", "geometry": {"type": "Point",
                                                   "coordinates": [round(r["lon"], 6), round(r["lat"], 6)]},
                 "properties": {"d": r["date"], "t": r["type"], "s": r["street"],
                                "aid": r["aid"] if r["aid"] in addrs else ""}}
                for r in d311]
        write_json(OUT / slug / "points-311.geojson", {"type": "FeatureCollection", "features": f311})

    # The one-file map layer of the first #60 build is now per district (above). Move, not
    # delete, the old file so it is not published.
    old_sw = OUT / "schools-worship.geojson"
    if old_sw.exists():
        dest = CACHE / "orphaned" / started.strftime("%Y%m%dT%H%M%S")
        dest.mkdir(parents=True, exist_ok=True)
        old_sw.replace(dest / old_sw.name)

    # Licenses no district can list, because nothing says where they are (#92). `aid` is left out:
    # they have no address page.
    write_json(OUT / "no-location.json", {"rows": [
        {**{k: v for k, v in slim(r).items() if k not in ("aid", "lon", "lat")},
         "why": r["why"], "borough": r["borough"]}
        for r in sorted(no_place, key=lambda r: (r["borough"], r["street"].upper(), r["name"], r["rid"]))]})

    write_json(OUT / "districts.geojson", {"type": "FeatureCollection", "features": [
        {"type": "Feature", "geometry": f["geometry"],
         "properties": {"boro_cd": int(f["properties"]["boro_cd"]),
                        "slug": by_cd[int(f["properties"]["boro_cd"])]}}
        for f in dgeo["features"]]})

    index = []
    co_pages_with_records = 0
    for a in addrs.values():
        out = {k: v for k, v in a.items() if k != "keys"}
        out["records"] = [slim(r, full=True) for r in a["records"]]
        # Everything else within NEARBY_FT: the licenses in sw.liq below are not repeated here.
        in_liq = {r["rid"] for r, _ in liq_near.get(a["id"], [])}
        out["nearby"] = []
        for ft, _, place in sorted(nearby.get(a["id"], []), key=lambda n: n[:2]):
            rows = [{k: r[k] for k in ("source", "name", "type", "cls", "status") if r.get(k)}
                    for r in place["records"] if r["source"] != "liquor_active" or r["rid"] not in in_liq]
            if rows:
                out["nearby"].append({"id": place["id"], "ft": round(ft), "street": place["street"], "records": rows})
        at = c_at.get(a["id"], [])
        out["c311"] = {"n": len(at), "years": years, "through": c_through,
                       "by_type_year": count_by_type_year(at, years),
                       "recent": recent_311(at, C311_RECENT_ADDRESS)}
        nb = c_near.get(a["id"], [])
        out["c311_near"] = {"n": len(nb), "by_type": count_by_type(nb)}
        here = sorted(r_at.get(a["id"], []), key=lambda r: (r["dba"], r["camis"]))
        out["restaurants"] = [{
            "camis": r["camis"], "dba": r["dba"], "street": r["street"], "zip": r["zip"],
            "bin": r["bin"], "placed": r["method"], "m": r["m"], "bucket": r["bucket"],
            "latest": r["latest"], "history": r["history"],
            "grade_labels": {h["grade"]: GRADE_LABEL[h["grade"]] for h in r["history"]},
            "not_inspected": r["not_inspected"], "last_inspected": r["last_inspected"],
            "n_inspections": len(r["inspections"]),
            "inspections": r["inspections"][:RESTAURANT_RECENT_INSPECTIONS]} for r in here]
        co_bin, co_src = page_co_bin(a["bin"], [r["bin"] for r in here])
        out["co"] = {"bin": co_bin, "bin_source": co_src,
                     "records": co_by_bin.get(co_bin, []) if co_bin else []}
        co_pages_with_records += bool(out["co"]["records"])
        page_streets = {street_name(r.get("street")) for r in a["records"]} - {""}
        near_sw = sorted(sw_near.get(a["id"], []), key=lambda p: (p[1], p[0]["id"]))
        near_liq = sorted(liq_near.get(a["id"], []), key=lambda p: (p[1], p[0]["rid"]))
        premises = {r["premises"] for r, _ in near_liq}
        out["sw"] = {
            "near": [{"kind": f["kind"], "name": f["name"], "type": f["type"], "street": f["street"],
                      "ft": round(ft), "same_street": same_street(page_streets, f["street_name"]),
                      **({"note": f["note"]} if f["note"] else {})}
                     for f, ft in near_sw],
            "liq": {"premises": len(premises), "licenses": len(near_liq),
                    "rows": [{"name": r["name"], "street": r["street"], "code": r["code"],
                              "ft": round(ft), "aid": r["premises"] if r["premises"] in addrs else ""}
                             for r, ft in near_liq]}}
        if any(r["source"] in CANNABIS_SOURCES for r in a["records"]):
            cn = sorted(cann_near.get(a["id"], []), key=lambda p: (p[1], p[0]["id"]))
            out["cannabis_sw"] = [{"kind": f["kind"], "name": f["name"], "type": f["type"],
                                   "street": f["street"], "ft": round(ft),
                                   "same_street": same_street(page_streets, f["street_name"]),
                                   **({"note": f["note"]} if f["note"] else {})} for f, ft in cn]
        for st in (sw_stats[s] for s in a["listed_in"]):  # every district it is listed in (#88)
            st["pages"] += 1
            if "cannabis_sw" in out:
                st["cannabis_pages"] = st.get("cannabis_pages", 0) + 1
                st["cannabis_pages_with_school_within_500ft"] = (
                    st.get("cannabis_pages_with_school_within_500ft", 0)
                    + any(f["kind"] == "school" for f in out["cannabis_sw"]))
                st["cannabis_pages_with_worship_within_200ft"] = (
                    st.get("cannabis_pages_with_worship_within_200ft", 0)
                    + any(f["kind"] == "worship" for f in out["cannabis_sw"]))
            st["pages_with_sw_within_200ft"] += bool(near_sw)
            st["pages_with_school"] += any(f["kind"] == "school" for f, _ in near_sw)
            st["pages_with_worship"] += any(f["kind"] == "worship" for f, _ in near_sw)
            st["pages_with_religious"] += any(f["kind"] == "religious" for f, _ in near_sw)
            st["pages_with_3_or_more_premises_within_500ft"] += len(premises) >= 3
        write_json(OUT / "address" / f"{a['id']}.json", out)
        index.append({"id": a["id"], "bin": a["bin"], "street": a["street"], "zip": a["zip"],
                      "district": a["district"], "listed_in": a["listed_in"],
                      "n": len(a["records"]),
                      "n311": len(c_at.get(a["id"], [])),
                      "nrest": len(r_at.get(a["id"], []))})
    write_json(OUT / "address" / "index.json", index)
    # The search box's lookup files (#59), split by borough and district so a search loads only
    # what it needs (#85; slam_pipeline/lookup.py). Outside address/ so the sweep below ignores them.
    lookup_files = lookup.split_lookup(
        addrs.values(), NEAREST_PAGE_M,
        {by_cd[int(f["properties"]["boro_cd"])]: f["geometry"] for f in dgeo["features"]})
    for name, payload in lookup_files.items():
        write_json(OUT / "lookup" / name, payload)
    stale = [p for p in (OUT / "lookup").glob("*.json") if p.name not in lookup_files]
    if (OUT / "bin-index.json").exists():
        stale.append(OUT / "bin-index.json")  # the single file it replaced
    if stale:
        dest = CACHE / "orphaned-lookup" / started.strftime("%Y%m%dT%H%M%S")
        dest.mkdir(parents=True, exist_ok=True)
        for p in stale:
            p.replace(dest / p.name)
        log("stale_lookup_moved", count=len(stale), dest=str(dest))
    # Idempotency: address ids from an earlier run that no longer exist are moved
    # (not deleted) out of the site's static tree so they are not published.
    live = {f"{a['id']}.json" for a in index} | {"index.json"}
    orphans = [p for p in (OUT / "address").glob("*.json") if p.name not in live]
    if orphans:
        dest = CACHE / "orphaned-address" / started.strftime("%Y%m%dT%H%M%S")
        dest.mkdir(parents=True, exist_ok=True)
        for p in orphans:
            p.replace(dest / p.name)
        log("orphans_moved", count=len(orphans), dest=str(dest))

    manifest = {
        "generated": datetime.now(UTC).isoformat(timespec="seconds"),
        "data_fetched": fetched_at,
        "duration_s": round((datetime.now(UTC) - started).total_seconds(), 1),
        "nearby_ft": NEARBY_FT,
        "fetched_live": not args.offline,
        "districts": {slug: {**d, "counts": counts[slug]} for slug, d in DISTRICTS.items()},
        # Every district in City Planning's dataset, built or not (#87), and the line rule (#88).
        "citywide_districts": {**citywide, "labels": {s: d["label"] for s, d in DREG.items()}},
        "district_lines": line_stats,
        "sources": {k: {**metas[k],
                        "rowsUpdatedAtIso": datetime.fromtimestamp(
                            metas[k]["rowsUpdatedAt"], UTC).isoformat()
                        if metas[k].get("rowsUpdatedAt") else None,
                        "rows_fetched": len(raw[k]) if k in raw else len(dgeo_all["features"]),
                        "title": SOURCES_BY_KEY[k].title if k in SOURCES_BY_KEY else "Community Districts"}
                    for k in metas},
        "cannabis": {"license_rows_deduped_against_retail": dup_dropped, "geocode": geo_stats},
        "dining_out_pip_agreement": f"{do_agree}/{do_total}",
        "dining_out_placed_by_city_file": dining_placed,
        "complaints_311": {
            "start": COMPLAINTS_311_START, "end": COMPLAINTS_311_END, "through": c_through,
            "location_types": list(COMPLAINTS_311_LOCATION_TYPES),
            "complaint_types_any_location": list(COMPLAINTS_311_TYPES),
            "fetched": len(c311), "no_point": c_nopoint, "outside_both_districts": c_outside,
            "board_vs_pip_agreement": f"{c_agree}/{c_named}",
            "matched_to_address_page": c_matched,
            "within_25m_of_an_address_page": len(c_within_compare),
            "address_match": "normalized incident_address + ZIP equals the address page key",
        },
        "restaurant_inspections": {
            "violation_rows_fetched": len(raw["restaurant_inspections"]),
            "restaurants": len(rlist),
            "by_district": r_stats,
            "board_vs_pip_agreement": f"{r_agree}/{r_with_point}",
            "board_vs_pip_disagree": r_disagree,
            "without_a_board": no_board_stats,
            "placement": "BIN equals an address page's BIN; else nearest page without a BIN "
                         f"(or any page, if the restaurant has no BIN) within {NEAREST_PAGE_M} m "
                         "that lists the restaurant's own normalized address",
            "not_yet_inspected_rule": "inspection_date 1900-01-01 (dataset column description)",
        },
        "sla_license": {**SLA_LICENSE, "lamp_query": lamp_query},
        "no_location": {"stats": no_place_stats, "placed_by_city_file": placed_by_city, "active_by_borough": dict(collections.Counter(
            r["borough"] for r in no_place if r["source"] == "liquor_active" and r["why"] == "none"))},
        "schools_worship": {
            "rules": SLA_RULES,
            "cannabis_rules": CANNABIS_RULES,
            "cannabis_school_ft": CANNABIS_SCHOOL_FT, "cannabis_worship_ft": CANNABIS_WORSHIP_FT,
            "list_ft": SW_LIST_FT, "liquor_count_ft": LIQUOR_COUNT_FT, "buffer_ft": SW_BUFFER_FT,
            "bbox": [round(v, 6) for v in sw_box],
            "measure": "straight line between building points (address page point; FacDB facility "
                       "point; PLUTO lot point; SLA license point), projected to EPSG:2263 feet "
                       "with DuckDB spatial; not entrance to entrance",
            "axis_check_median_gap_ft": sw_axis_gap,
            "schools_fetched": len(schools), "worship_fetched": len(worship),
            "on_premises_licenses_in_box": len(onprem),
            "on_premises_license_points": onprem_points,
            "license_point_slack_ft": LICENSE_POINT_SLACK_FT,
            "on_premises_licenses_in_box_by_county": {
                c: sum(1 for r in onprem if r["county"] == c)
                for c in sorted({r["county"] for r in onprem})},
            "license_counties": [*COUNTY_NAMES, *LICENSE_COUNT_EXTRA_COUNTIES],
            "extra_county_rows_fetched": len(extra_liq),
            "on_premises_classes": dict(sorted(liquor_classes.items())),
            "by_district": sw_stats,
            "worship_classes": {c: WORSHIP_CLASSES[c] for c in PLACE_OF_WORSHIP_CLASSES},
            "religious_classes": {c: v for c, v in WORSHIP_CLASSES.items()
                                  if c not in PLACE_OF_WORSHIP_CLASSES},
            "class_labels": "PLUTO DATA DICTIONARY August 2026 (26v2), M. CHURCHES, SYNAGOGUES, ETC.",
            "same_street": "the facility's listed street name (house number and floor, suite or "
                           "unit text removed, normalized like page addresses) equals one of the "
                           "page's listed street names",
        },
        "co_dobnow": {"rows": len(raw["co_dobnow"]), "bins": len(co_by_bin),
                      "address_pages_with_records": co_pages_with_records},
        "addresses": len(index),
        "page_points": {**point_stats,
                        "rule": "GeoSearch PAD point when the page's geocode is matched; else the "
                                "average of the records' own points. A page whose GeoSearch point "
                                "is outside both districts keeps its district but gets no "
                                "proximity facts."},
        "address_geocode": {**addr_geo_stats, "endpoint": GEOSEARCH,
                            "rule": "first the City's normalized PAD file (the file GeoSearch is "
                                    "built from) in DuckDB: same house number, normalized street and "
                                    "borough, with cleanup readings (padmatch.candidates); readings "
                                    f"that can land on the wrong building must be within "
                                    f"{padmatch.RISKY_MAX_FT} ft of the records' own point. Then "
                                    "GeoSearch for the rest: same house number, street and borough; "
                                    f"confidence >= {GEOSEARCH_MIN_CONFIDENCE}; accuracy point. "
                                    "Placeholder BINs (x000000) are never used as keys",
                            "pad_url": padmatch.PAD_URL,
                            "nearest_page_m": NEAREST_PAGE_M},
    }
    write_json(OUT / "manifest.json", manifest)

    # ---- human summary on stdout
    print(f"\nSLAM v2 prototype build, {manifest['generated']}  ({manifest['duration_s']} s); "
          f"data fetched {fetched_at}")
    print(f"{'source':<20}{'fetched':>9}" + "".join(f"{s:>10}" for s in DISTRICTS))
    for s in SOURCES:
        print(f"{s.key:<20}{len(raw[s.key]):>9}" +
              "".join(f"{counts[slug][s.key]:>10}" for slug in DISTRICTS))
    print(f"address geocode: {addr_geo_stats}")
    lists_out = ("outside_sample", "not_measured")
    print(f"page points: { {k: v for k, v in point_stats.items() if k not in lists_out} }")
    print(f"  not measured (outside the pulled area): {point_stats['not_measured']}")
    print(f"  GeoSearch point outside both districts: {point_stats['outside_sample']}")
    print(f"districts: {citywide['community_districts']} community districts, "
          f"{citywide['joint_interest_areas']} Joint Interest Areas; building {list(DISTRICTS)}")
    print(f"district lines (<= {dmod.BOUNDARY_FT:g} ft): "
          f"{ {k: v for k, v in line_stats.items() if k not in ('on_a_line', 'candidate_geocode')} }")
    for row in line_stats["on_a_line"]:
        print(f"  {row}")
    print(f"addresses: {len(index)}  nearby pairs (<= {NEARBY_FT} ft): {sum(map(len, nearby.values()))}")
    print(f"cannabis licenses deduped vs retail: {dup_dropped}; geocode: {geo_stats}")
    print(f"licenses with no usable State point: {no_place_stats}")
    print(f"dining out: City board vs DuckDB point-in-polygon agree {do_agree}/{do_total}")
    print(f"311 since {COMPLAINTS_311_START} (through {c_through}): fetched {len(c311)}, "
          f"no point {c_nopoint}, outside both polygons {c_outside}; 311 community_board vs "
          f"point-in-polygon agree {c_agree}/{c_named}")
    for slug in DISTRICTS:
        d311 = [r for r in c311 if slug in r["listed_in"]]
        by_lt = ", ".join(f"{y} {sum(1 for r in d311 if r['year'] == y)}" for y in years)
        print(f"  {slug}: {len(d311)} complaints ({by_lt})")
    print(f"restaurants: {len(rlist)} from {len(raw['restaurant_inspections'])} violation rows; "
          f"board vs point-in-polygon agree {r_agree}/{r_with_point}; without a board "
          f"{len(no_board)}, of which placed {no_board_stats['placed']}")
    for slug, st in r_stats.items():
        print(f"  {slug}: {st}")
    print(f"DOB NOW COs: {len(raw['co_dobnow'])} rows, {len(co_by_bin)} BINs")
    print(f"schools {len(schools)}, houses of worship {len(worship)} fetched (box + {SW_BUFFER_FT} ft); "
          f"axis check median gap ft {sw_axis_gap}; on-premises liquor licenses in box {len(onprem)}")
    for slug, st in sw_stats.items():
        print(f"  {slug}: {st}")
    print(f"311 matched to an address page by address key: {c_matched}; "
          f"within {C311_COMPARE_M} m of an address page point: {len(c_within_compare)}")
    log("done", addresses=len(index))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
