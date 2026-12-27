"""Where the build keeps things, and the numbers its steps share."""

from __future__ import annotations

import json
from pathlib import Path

from slam_pipeline.sources import DISTRICTS
from slam_pipeline.transform import LIQUOR_COUNT_FT

HERE = Path(__file__).resolve().parents[1]  # pipeline/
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
#: City Planning's number for a district -> SLAM's short name for it.
BY_CD = {d["boro_cd"]: slug for slug, d in DISTRICTS.items()}


def coords(geom: dict):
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
