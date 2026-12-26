"""Step 7: manifest.json, which says what is in the build and where it came from, and a summary to read."""

from __future__ import annotations

import collections
from datetime import UTC, datetime

from slam_pipeline import districts as dmod
from slam_pipeline import padmatch
from slam_pipeline.config import (
    C311_COMPARE_M,
    GEOSEARCH,
    NEARBY_FT,
    NEAREST_PAGE_M,
    OUT,
    write_json,
)
from slam_pipeline.net import log
from slam_pipeline.sources import (
    CANNABIS_RULES,
    COMPLAINTS_311_END,
    COMPLAINTS_311_LOCATION_TYPES,
    COMPLAINTS_311_START,
    COMPLAINTS_311_TYPES,
    COUNTY_NAMES,
    DISTRICTS,
    LICENSE_COUNT_EXTRA_COUNTIES,
    PLACE_OF_WORSHIP_CLASSES,
    SLA_LICENSE,
    SLA_RULES,
    SOURCES,
    SOURCES_BY_KEY,
    WORSHIP_CLASSES,
)
from slam_pipeline.transform import (
    CANNABIS_SCHOOL_FT,
    CANNABIS_WORSHIP_FT,
    GEOSEARCH_MIN_CONFIDENCE,
    LICENSE_POINT_SLACK_FT,
    LIQUOR_COUNT_FT,
    SW_BUFFER_FT,
    SW_LIST_FT,
)


def write_manifest(got, placed, pages, calls, food, around, written, co_by_bin: dict, counts: dict, started: datetime,
                   offline: bool) -> dict:
    raw, metas, dgeo_all, citywide, DREG = got.raw, got.metas, got.dgeo_all, got.citywide, got.DREG
    extra_liq, lamp_query, sw_box, fetched_at = got.extra_liq, got.lamp_query, got.sw_box, got.fetched_at
    dup_dropped, geo_stats, no_place, no_place_stats = placed.dup_dropped, placed.geo_stats, placed.no_place, placed.no_place_stats
    do_agree, do_total, dining_placed, placed_by_city = placed.do_agree, placed.do_total, placed.dining_placed, placed.placed_by_city
    line_stats, point_stats, addr_geo_stats = pages.line_stats, pages.point_stats, pages.addr_geo_stats
    c311, c_through, c_agree, c_named = calls.rows, calls.through, calls.agree, calls.named
    c_nopoint, c_outside, c_matched, c_within_compare = calls.no_point, calls.outside, calls.matched, calls.within_compare
    rlist, r_stats, r_agree, r_with_point = food.rows, food.stats, food.agree, food.with_point
    r_disagree, no_board_stats = food.disagree, food.no_board_stats
    schools, worship, onprem, onprem_points = around.schools, around.worship, around.onprem, around.onprem_points
    sw_axis_gap, liquor_classes, sw_stats = around.sw_axis_gap, around.liquor_classes, around.sw_stats
    index, co_pages_with_records = written.index, written.co_pages

    manifest = {
        "generated": datetime.now(UTC).isoformat(timespec="seconds"),
        "data_fetched": fetched_at,
        "duration_s": round((datetime.now(UTC) - started).total_seconds(), 1),
        "nearby_ft": NEARBY_FT,
        "fetched_live": not offline,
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
    return manifest


def print_summary(got, placed, pages, calls, food, around, written, co_by_bin: dict, counts: dict, manifest: dict) -> None:
    raw, citywide = got.raw, got.citywide
    fetched_at = got.fetched_at
    dup_dropped, geo_stats, no_place_stats = placed.dup_dropped, placed.geo_stats, placed.no_place_stats
    do_agree, do_total = placed.do_agree, placed.do_total
    line_stats, point_stats, addr_geo_stats, nearby = pages.line_stats, pages.point_stats, pages.addr_geo_stats, pages.nearby
    c311, c_through, c_agree, c_named = calls.rows, calls.through, calls.agree, calls.named
    c_nopoint, c_outside, c_matched, c_within_compare, years = calls.no_point, calls.outside, calls.matched, calls.within_compare, calls.years
    rlist, r_stats, r_agree, r_with_point = food.rows, food.stats, food.agree, food.with_point
    no_board, no_board_stats = food.no_board, food.no_board_stats
    schools, worship, onprem = around.schools, around.worship, around.onprem
    sw_axis_gap, sw_stats = around.sw_axis_gap, around.sw_stats
    index = written.index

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
