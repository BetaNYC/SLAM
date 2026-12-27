"""Step 4: what is at an address: 311 complaints, restaurants and certificates of occupancy."""

from __future__ import annotations

from types import SimpleNamespace

from slam_pipeline import districts as dmod
from slam_pipeline import padmatch, spatial
from slam_pipeline.config import (
    C311_COMPARE_M,
    NEARBY_FT,
    NEAREST_PAGE_M,
    RESTAURANT_BOARD_SLUG,
)
from slam_pipeline.net import log
from slam_pipeline.sources import (
    COMPLAINTS_311_START,
    DISTRICTS,
)
from slam_pipeline.transform import (
    board_311_slug,
    grade_bucket,
    normalize_311,
    normalize_address,
    normalize_co,
    place_restaurant,
    reduce_inspections,
)


def count_calls(con, rows: list[dict], pages) -> SimpleNamespace:
    """311 complaints. `at`: by the page they are at. `near`: by the page they are near, without those at it."""
    addrs, aid_remap, page_xy = pages.addrs, pages.aid_remap, pages.page_xy
    # ---- 311 complaints: district by point-in-polygon; 311's own board only for agreement
    c311 = [normalize_311(r) for r in rows]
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
    return SimpleNamespace(rows=c311, at=c_at, near=c_near, years=years, through=c_through, agree=c_agree, named=c_named,
                           outside=c_outside, no_point=c_nopoint, matched=c_matched, within_compare=c_within_compare)


def place_restaurants(con, rows: list[dict], addrs: dict, pad) -> SimpleNamespace:
    """Health inspections (#61), one entry for a restaurant. `at`: by the address page each is on."""
    # ---- restaurant inspections (#61): one restaurant per camis; district = DOHMH's own
    # community_board (the query filter), checked against point-in-polygon.
    rests = reduce_inspections(rows)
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
        for st in streets if a["point"]["measured"] else ():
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
    return SimpleNamespace(rows=rlist, at=r_at, stats=r_stats, agree=r_agree, with_point=r_with_point,
                           disagree=r_disagree, no_board=no_board, no_board_stats=no_board_stats)


def certificates(rows: list[dict]) -> dict[str, list]:
    """Certificates of occupancy by building, newest first."""
    # ---- certificates of occupancy (#62): DOB NOW records by BIN; BIS is linked by BIN.
    co_by_bin: dict[str, list] = {}
    for row in rows:
        c = normalize_co(row)
        if c["bin"]:
            co_by_bin.setdefault(c["bin"], []).append(c)
    for v in co_by_bin.values():
        v.sort(key=lambda c: (c["issued"], c["number"]), reverse=True)
    return co_by_bin
