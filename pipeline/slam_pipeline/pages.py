"""Step 3: one page for each address, the districts it is in, and what is around it."""

from __future__ import annotations

import collections
import csv
from types import SimpleNamespace

from slam_pipeline import districts as dmod
from slam_pipeline import spatial
from slam_pipeline.config import (
    NEARBY_FT,
    OUT,
)
from slam_pipeline.geocode import geocode_addresses
from slam_pipeline.net import log
from slam_pipeline.sources import (
    DISTRICTS,
)
from slam_pipeline.transform import (
    LIQUOR_COUNT_FT,
    SW_BUFFER_FT,
    bbox_with_margin,
    group_addresses,
    key_pages,
)


def make_pages(con, inside: list[dict], DREG: dict, dx, dy, pad, offline: bool) -> SimpleNamespace:
    """`addrs`: every page by id. `aid_remap`: an address's street + ZIP key -> its page id. `page_xy`: the pages whose
    surroundings are measured. `inside`: the records again, without those on no district's list."""
    # ---- addresses: group by street + ZIP, geocode each group once, key pages on BIN (#59)
    groups = group_addresses(inside)
    cand_gids = {gid for gid, g in groups.items() if all(r.get("candidate") for r in g["records"])}
    addr_geo, addr_geo_stats = geocode_addresses(
        {k: g for k, g in groups.items() if k not in cand_gids}, offline, pad, DREG)
    cand_geo, cand_geo_stats = geocode_addresses(
        {k: groups[k] for k in cand_gids}, offline, pad, DREG, geosearch=False)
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
    return SimpleNamespace(addrs=addrs, aid_remap=aid_remap, inside=inside, line_stats=line_stats, addr_geo_stats=addr_geo_stats, point_stats=point_stats, page_xy=page_xy, nearby=nearby)
