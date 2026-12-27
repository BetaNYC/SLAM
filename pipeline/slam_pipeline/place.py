"""Step 2: which district each record is in (#92), with DuckDB spatial and the City's address file."""

from __future__ import annotations

from types import SimpleNamespace

import duckdb

from slam_pipeline import districts as dmod
from slam_pipeline import padmatch, spatial
from slam_pipeline.config import (
    NOT_RECORDS,
)
from slam_pipeline.geocode import geocode_cannabis
from slam_pipeline.net import log
from slam_pipeline.sources import (
    CITY_ZIPS,
    DISTRICTS,
    SLA_LICENSE,
    SOURCES,
    _sql_list,
)
from slam_pipeline.transform import (
    CANNABIS_SOURCES,
    normalize_record,
)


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


def open_map(dgeo_all: dict):
    """A database that knows every district's outline."""
    # ---- spatial: assign district with DuckDB spatial
    con = duckdb.connect()
    con.execute("INSTALL spatial; LOAD spatial;")
    # DuckDB 2.0 requires this to be explicit; true = [lon, lat] axis order everywhere
    # (see the error text DuckDB raises and https://duckdb.org/docs/stable/core_extensions/spatial/functions).
    con.execute("SET geometry_always_xy = true;")
    # districts_all / districts_sp: all 71 outlines (spatial.load_districts). districts: only the
    # ones SLAM builds, which is what every "which district is this in" join below uses.
    spatial.load_districts(con, dgeo_all["features"], dmod.slug)
    con.execute("CREATE TABLE districts AS SELECT * FROM districts_all WHERE slug IN "
                + _sql_list(DISTRICTS))
    return con


def place_records(con, raw: dict, pad, offline: bool) -> SimpleNamespace:
    """Every record of the six map sources, in one shape and with its district. `inside`: the ones to list. `no_place`:
    licenses nothing can place. `city_hit`: the City's address file's answer for a record."""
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
                                 offline)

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

    return SimpleNamespace(recs=recs, inside=inside, no_place=no_place, no_place_stats=no_place_stats, city_hit=city_hit, placed_by_city=placed_by_city, do_agree=do_agree, do_total=do_total, dining_placed=dining_placed, dup_dropped=dup_dropped, geo_stats=geo_stats)
