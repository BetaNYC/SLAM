"""Step 6: the files the site is built from, in site/static/data. Every file is written whole, so a build is safe to repeat."""

from __future__ import annotations

from datetime import datetime
from types import SimpleNamespace

from slam_pipeline import lookup
from slam_pipeline.config import (
    BY_CD,
    C311_RECENT_ADDRESS,
    C311_RECENT_DISTRICT,
    CACHE,
    NEAREST_PAGE_M,
    OUT,
    RESTAURANT_RECENT_INSPECTIONS,
    write_json,
)
from slam_pipeline.net import log
from slam_pipeline.sources import (
    COMPLAINTS_311_START,
    DISTRICTS,
    SLA_LICENSE,
)
from slam_pipeline.transform import (
    CANNABIS_SOURCES,
    GRADE_BUCKETS,
    GRADE_LABEL,
    SW_BUFFER_FT,
    count_by_type,
    count_by_type_year,
    events_for_district,
    normalize_event,
    page_co_bin,
    recent_311,
    same_street,
    street_name,
)

KEEP = ("source", "rid", "name", "legal_name", "dba", "street", "street2", "city", "zip",
        "type", "cls", "ltype", "lclass", "status", "date", "date_label", "issued",
        "operational", "aid", "lon", "lat", "plon", "plat", "geocoded")
# The rest of each SLA license's record goes on address pages only (#63), so the district
# lists stay the size they were.
KEEP_FULL = KEEP + tuple(SLA_LICENSE["record"])

def slim(r, full=False):
    return {k: r[k] for k in (KEEP_FULL if full else KEEP) if r.get(k) not in (None, "")}


def write_districts(got, placed, pages, calls, food, around, started: datetime) -> dict[str, dict]:
    """Each district's lists and map points, the licenses with no place, and the outlines. Returns how many of
    everything each district has."""
    raw, dgeo, inside, no_place, addrs = got.raw, got.dgeo, pages.inside, placed.no_place, pages.addrs
    c311, years, c_through = calls.rows, calls.years, calls.through
    rlist, r_stats = food.rows, food.stats
    fac_by_id, fac_ft, sw_stats = around.fac_by_id, around.fac_ft, around.sw_stats

    # ---- events
    events = [normalize_event(r) for r in raw["street_events"]]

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
                        "slug": BY_CD[int(f["properties"]["boro_cd"])]}}
        for f in dgeo["features"]]})
    return counts


def write_addresses(got, pages, calls, food, around, co_by_bin: dict, started: datetime) -> SimpleNamespace:
    """Each address page's file, the search box's lookup files, and the list of pages. Files of pages that are gone are
    moved out of the site."""
    dgeo, addrs, nearby = got.dgeo, pages.addrs, pages.nearby
    c_at, c_near, years, c_through, r_at = calls.at, calls.near, calls.years, calls.through, food.at
    sw_near, liq_near, cann_near, sw_stats = around.sw_near, around.liq_near, around.cann_near, around.sw_stats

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
        {BY_CD[int(f["properties"]["boro_cd"])]: f["geometry"] for f in dgeo["features"]})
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
    return SimpleNamespace(index=index, co_pages=co_pages_with_records)
