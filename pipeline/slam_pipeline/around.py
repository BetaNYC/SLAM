"""Step 5: what is around an address: schools, houses of worship and licensed places, in straight-line feet (#60)."""

from __future__ import annotations

from types import SimpleNamespace

from slam_pipeline import spatial
from slam_pipeline.config import (
    NEARBY_FT,
)
from slam_pipeline.sources import (
    DISTRICTS,
    PLACE_OF_WORSHIP_CLASSES,
    SCHOOL_NOTES,
    SOURCES_BY_KEY,
    WORSHIP_CLASSES,
)
from slam_pipeline.transform import (
    CANNABIS_SCHOOL_FT,
    CANNABIS_SOURCES,
    CANNABIS_WORSHIP_FT,
    LIQUOR_COUNT_FT,
    SW_BUFFER_FT,
    SW_LIST_FT,
    building_street,
    is_on_premises_liquor,
    normalize_record,
    normalize_school,
    normalize_worship,
)


def measure_around(con, got, placed, pages) -> SimpleNamespace:
    """`sw_near`, `liq_near`, `cann_near`: by page, with the distance. Also adds the places across the city line to
    `pages.nearby` (#148). Nothing here applies a rule."""
    raw, extra_liq, sw_box, license_box = got.raw, got.extra_liq, got.sw_box, got.license_box
    recs, inside, city_hit = placed.recs, pages.inside, placed.city_hit
    addrs, aid_remap, page_xy, nearby = pages.addrs, pages.aid_remap, pages.page_xy, pages.nearby
    lsrc = SOURCES_BY_KEY["liquor_active"]

    def in_box(lon, lat) -> bool:
        return lon is not None and sw_box[0] <= lon <= sw_box[2] and sw_box[1] <= lat <= sw_box[3]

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

    return SimpleNamespace(schools=schools, worship=worship, onprem=onprem, onprem_points=onprem_points, facs=facs, fac_by_id=fac_by_id, fac_ft=fac_ft, sw_near=sw_near, liq_near=liq_near, cann_near=cann_near, sw_stats=sw_stats, liquor_classes=liquor_classes, sw_axis_gap=sw_axis_gap)
