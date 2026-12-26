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
from datetime import UTC, datetime

from slam_pipeline import around, at_address, fetch, outputs, pages, place, report
from slam_pipeline.config import OUT
from slam_pipeline.net import log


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

    got = fetch.read_all(args.offline, args.direct, started, args.anyway)
    pad = fetch.address_file(got.pool, args.offline)
    con = place.open_map(got.dgeo_all)
    placed = place.place_records(con, got.raw, pad, args.offline)
    made = pages.make_pages(con, placed.inside, got.DREG, got.dx, got.dy, pad, args.offline)
    calls = at_address.count_calls(con, got.raw["complaints_311"], made)
    food = at_address.place_restaurants(con, got.raw["restaurant_inspections"], made.addrs, pad)
    co_by_bin = at_address.certificates(got.raw["co_dobnow"])
    near = around.measure_around(con, got, placed, made)
    counts = outputs.write_districts(got, placed, made, calls, food, near, started)
    written = outputs.write_addresses(got, made, calls, food, near, co_by_bin, started)
    everything = (got, placed, made, calls, food, near, written, co_by_bin, counts)
    manifest = report.write_manifest(*everything, started, args.offline)
    report.print_summary(*everything, manifest)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
