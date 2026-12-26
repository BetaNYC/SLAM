"""Step 1: every source's rows, from data.beta.nyc or else from the City or the State (#160)."""

from __future__ import annotations

import json
import sys
from datetime import datetime
from types import SimpleNamespace

from slam_pipeline import districts as dmod
from slam_pipeline import net, padmatch
from slam_pipeline import pool as poolmod
from slam_pipeline.config import (
    CACHE,
    RAW,
    REQUIRED_IN_ROWS,
    coords,
    write_json,
)
from slam_pipeline.net import log
from slam_pipeline.sources import (
    COMPLAINTS_311_START,
    DISTRICT_SOURCE,
    DISTRICTS,
    LICENSE_COUNT_EXTRA_COUNTIES,
    SLA_LICENSE,
    SOURCES,
    SOURCES_BY_KEY,
    _sql_list,
)
from slam_pipeline.transform import (
    LICENSE_POINT_SLACK_FT,
    SW_BUFFER_FT,
    bbox_with_margin,
    check_columns,
    check_rows,
    drop_repeats,
    verify_lamp_layers,
)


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
        if not [(float(x), float(y)) for x, y in coords(f["geometry"])]:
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



def read_all(offline: bool, direct: bool, started: datetime, anyway: bool = False) -> SimpleNamespace:
    """Every dataset, checked: its columns, that it has rows (or `anyway`), and that every district has an outline.
    `dgeo_all`: all 71 outlines; `dgeo`: the ones SLAM builds. `dx`, `dy`: every corner of those."""
    # ---- metadata + schema checks (fail loud before fetching rows)
    metas = {}
    pool = open_pool(direct or offline)
    for s in [DISTRICT_SOURCE, *[vars(x) | {"key": x.key} for x in SOURCES]]:
        key, dom, did = s["key"], s["domain"], s["id"]
        meta = load_or_fetch(f"views_{key}", offline,
                             lambda key=key, dom=dom, did=did, f=s["fields"]: open_dataset(pool, key, dom, did, f))
        if offline and "columns" in meta:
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
    dgeo_all = load_or_fetch("districts_citywide", offline, lambda: from_pool_or(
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
    dx = [c[0] for f in dgeo["features"] for c in coords(f["geometry"])]
    dy = [c[1] for f in dgeo["features"] for c in coords(f["geometry"])]
    sw_box = bbox_with_margin(dx, dy, SW_BUFFER_FT)
    # SLA's open-data points can be up to a few thousand feet off (#96), so license rows are
    # pulled and checked against the City's address file within a wider box, then kept only if
    # the corrected point is inside sw_box. Points off by more than this are still missed.
    license_box = bbox_with_margin(dx, dy, SW_BUFFER_FT + LICENSE_POINT_SLACK_FT)
    # ---- rows
    raw = {}
    for s in SOURCES:
        where = s.where
        if s.bbox:
            la, lo = s.bbox
            where += (f" AND {la} between {sw_box[1]:.6f} and {sw_box[3]:.6f}"
                      f" AND {lo} between {sw_box[0]:.6f} and {sw_box[2]:.6f}")
        rows = load_or_fetch(s.key, offline, lambda s=s, where=where: from_pool_or(
            s.key, lambda: pool.rows(s.id, select=s.fields, where=where, order=s.order),
            lambda: net.fetch_all(s.domain, s.id, select=s.fields, where=where, order=s.order,
                                  page_size=s.page_size),
            check=lambda got: check_rows(s.key, got, REQUIRED_IN_ROWS[s.key])))
        if s.key == "complaints_311" and not offline and s.key not in pooled and rows:
            rows = top_up_311(s, where, rows)
        check_rows(s.key, rows, REQUIRED_IN_ROWS[s.key], anyway)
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
        lamp_webmap = load_or_fetch("lamp_webmap", offline, lambda: net.get_json(
            SLA_LICENSE["lamp_records"]["webmap_data_url"]))
    except (RuntimeError, OSError, SystemExit) as exc:
        log("lamp_webmap_unavailable", error=str(exc))
        lamp_webmap = None
    if isinstance(lamp_webmap, dict) and "error" in lamp_webmap:  # ArcGIS errors come back as HTTP 200
        log("lamp_webmap_error", error=str(lamp_webmap.get("error"))[:300])
    lamp_query = verify_lamp_layers(lamp_webmap, SLA_LICENSE["lamp_records"]["layers"])
    log("lamp_query_links", sources=sorted(lamp_query))
    extra_liq = load_or_fetch("liquor_active_extra_counties", offline, lambda: from_pool_or(
        lsrc.key, lambda: pool.rows(lsrc.id, select=lsrc.fields, where=extra_county_where(license_box),
                                    order=lsrc.order),
        lambda: net.fetch_all(lsrc.domain, lsrc.id, select=lsrc.fields, where=extra_county_where(license_box),
                              order=lsrc.order, page_size=lsrc.page_size),
        check=lambda got: check_rows("liquor_active_extra_counties", got, REQUIRED_IN_ROWS["liquor_active"]),
        only_part=True))
    check_rows("liquor_active_extra_counties", extra_liq, REQUIRED_IN_ROWS["liquor_active"], anyway)
    in_city = {r["licensepermitid"] for r in raw["liquor_active"]}  # filed under Nassau, with a city ZIP
    extra_liq = [r for r in extra_liq if r["licensepermitid"] not in in_city]
    log("fetched", source="liquor_active_extra_counties", rows=len(extra_liq))

    if not offline:
        # "Data updated" on the site: when our server's nightly refresh began, if anything came from it.
        asof = pool.refresh["started"] if pooled else started.isoformat(timespec="seconds")
        write_json(RAW / "_fetched.json", {"fetched": asof})
    fetched_at = json.loads((RAW / "_fetched.json").read_text())["fetched"]

    return SimpleNamespace(pool=pool, metas=metas, dgeo_all=dgeo_all, dgeo=dgeo, citywide=citywide, DREG=DREG, dx=dx, dy=dy, sw_box=sw_box, license_box=license_box, raw=raw, extra_liq=extra_liq, lamp_query=lamp_query, fetched_at=fetched_at)


def address_file(pool, offline: bool) -> "padmatch.PadIndex | None":
    """The City's address file, from our copy or else from its publisher."""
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
        pad_pq = padmatch.ensure_pad(CACHE / "pad", offline, log=log)
        pad = padmatch.PadIndex(pad_pq) if pad_pq else None
    return pad
