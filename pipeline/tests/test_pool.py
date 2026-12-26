"""data.beta.nyc as SLAM's source (slam_pipeline/pool.py), against a small copy of the server on disk."""

import hashlib
import http.server
import json
import sys
import threading
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path

import duckdb
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import build  # noqa: E402
from slam_pipeline import net, padmatch, pool  # noqa: E402
from slam_pipeline.sources import SOURCES, SOURCES_BY_KEY  # noqa: E402

ACTIVE = "9s3h-dpkz"
NOW = datetime(2026, 12, 25, 10, 17, tzinfo=UTC)  # a build's own time, so no test changes with the year
FIELDS = ["licensepermitid", "premisescounty", "zipcode", "dba", "georeference"]


def put(root: Path, path: str, sql: str) -> dict:
    p = root / path
    p.parent.mkdir(parents=True, exist_ok=True)
    con = duckdb.connect()
    con.execute(f"COPY ({sql}) TO '{p}' (FORMAT parquet)")
    n = con.execute(f"SELECT count(*) FROM '{p}'").fetchone()[0]
    return {"path": path.split("/", 1)[1], "rows": n, "bytes": p.stat().st_size, "format": "Parquet",
            "sha256": hashlib.sha256(p.read_bytes()).hexdigest()}


@pytest.fixture
def server(tmp_path, monkeypatch):
    """The three lists and a few files, served from file:// addresses."""
    monkeypatch.setattr(pool.time, "sleep", lambda s: None)
    root = tmp_path / "server"

    class Clock(datetime):
        today = NOW

        @classmethod
        def now(cls, tz=None):
            return cls.today
    monkeypatch.setattr(pool, "datetime", Clock)
    lic = put(root, "slam/active.parquet", """SELECT * FROM (VALUES
        ('0340-2', 'KINGS', '11201', NULL, 'POINT (-73.99 40.69)'),
        ('0340-1', 'New York', '10001', 'BAR', 'POINT (-74 40.75)'),
        ('0340-3', 'Nassau', '11501', 'LI BAR', 'POINT (-73.7 40.7)'),
        ('0340-4', 'Nassau', '11501', 'FAR BAR', 'POINT (-73.1 40.7)'),
        ('0340-5', 'Westchester', '10036', 'MISFILED', NULL)
        ) t(licensepermitid, premisescounty, zipcode, dba, georeference)""")
    pad = put(root, "slam/pad.parquet", """SELECT 'X' AS name, '44' AS number, 'wilson av' AS street,
        '11237' AS zipcode, '-73.9' AS lon, '40.7' AS lat, '{"bin":"3","bbl":"4","version":"26d"}' AS addendum_json_pad
        UNION ALL SELECT 'City Hall', NULL, NULL, '10007', '-74.0', '40.7', '{"bin":"1","bbl":"2"}'""")
    c = {y: put(root, f"311/{y}/a.parquet", f"""SELECT {y}0 + i AS unique_key, 50.5 AS latitude,
        TIMESTAMP '{y}-03-04 05:06:07' AS created_date, 'Restaurant' AS location_type FROM range(3) t(i)""")
         for y in range(2021, 2027)}
    docs = {
        "refresh.json": {"started": NOW.isoformat(), "finished": NOW.isoformat(), "problems": [], "to_do": []},
        "slam/built.json": {"sets": [
            {"id": ACTIVE, "slug": "active", "publisher_name": "Current Licenses", "rows": lic["rows"],
             "updated": "2026-12-25T01:35:11+00:00", "copied": "2026-12-25T04:15:41+00:00", "files": [lic]},
            {"id": "pad", "slug": "city-address-file", "publisher_name": "PAD", "rows": 2,
             "updated": "2026-11-18T15:53:36+00:00", "copied": "2026-12-24T03:19:00+00:00", "files": [pad]}]},
        "311/files.json": {"years": [
            {"year": y, "source_last_updated": "2026-12-25T02:32:31Z", "made_at": "2026-12-25T04:29:52Z",
             "total": f["rows"], "files": [f]} for y, f in c.items()]},
    }

    class Server:
        base = root.as_uri()
        cache = tmp_path / "cache"

        def edit(self, name, change):
            change(docs[name])
            self.save()

        def save(self):
            for name, doc in docs.items():
                (root / name).write_text(json.dumps(doc))

        def pool(self):
            return pool.Pool(self.cache, self.base)

        def on(self, day):
            """The build of that morning, after the refresh of that night."""
            Clock.today = datetime.fromisoformat(f"{day}T10:17:00+00:00")
            self.edit("refresh.json", lambda d: d.update(started=f"{day}T05:00:11+00:00", finished=f"{day}T05:28:00+00:00"))

    s = Server()
    s.root, s.docs = root, docs
    s.save()
    return s


def test_rows_have_the_portals_shape(server):
    p = server.pool()
    meta = p.open(ACTIVE)
    assert meta["name"] == "Current Licenses" and meta["rowsUpdatedAt"] == 1798162511
    assert meta["via"] == server.base
    where = "(upper(premisescounty) in ('KINGS','NEW YORK') OR starts_with(zipcode, '100'))"
    assert p.rows(ACTIVE, select=FIELDS, where=where, order="licensepermitid") == [
        {"licensepermitid": "0340-1", "premisescounty": "New York", "zipcode": "10001", "dba": "BAR",
         "georeference": {"type": "Point", "coordinates": [-74.0, 40.75]}},
        {"licensepermitid": "0340-2", "premisescounty": "KINGS", "zipcode": "11201",  # no dba: left out
         "georeference": {"type": "Point", "coordinates": [-73.99, 40.69]}},
        {"licensepermitid": "0340-5", "premisescounty": "Westchester", "zipcode": "10036", "dba": "MISFILED"}]


def test_licenses_across_the_city_line(server):
    p = server.pool()
    p.open(ACTIVE)
    where = build.extra_county_where((-74.3, 40.4, -73.6, 41.0))
    assert [r["licensepermitid"] for r in p.rows(ACTIVE, select=FIELDS, where=where, order="licensepermitid")] \
        == ["0340-3"]


def test_311_years_and_text(server):
    p = server.pool()
    p.open(pool.ID_311, since=2022)
    rows = p.rows(pool.ID_311, select=["unique_key", "created_date", "latitude"],
                  where="created_date >= '2022-01-01' AND latitude between 50 and 51", order="unique_key")
    assert [r["unique_key"] for r in rows] == [f"{y}{i}" for y in range(2022, 2027) for i in range(3)]
    assert rows[0] == {"unique_key": "20220", "created_date": "2022-03-04T05:06:07.000", "latitude": "50.5"}


def test_every_where_runs_here(server):
    """Each source's own `where` is SoQL; it must also run on our copies."""
    p = server.pool()
    for s in SOURCES:
        cols = {*s.fields, "location_type"}
        f = put(server.root, "slam/one.parquet", "SELECT " + ", ".join(f"NULL::VARCHAR AS {c}" for c in cols))
        p.files[s.id] = [server.root / "slam" / f["path"]]
        try:
            p.rows(s.id, select=s.fields, where=s.where, order=s.order)
        except pool.PoolError as exc:  # it ran; the one empty row just does not match
            assert "no rows" in str(exc), s.key


def bad_bytes(s):
    (s.root / "slam/active.parquet").write_bytes(b"not the file")


def same_size_wrong_bytes(s):
    f = s.root / "slam/active.parquet"
    f.write_bytes(b"x" * f.stat().st_size)


def missing(s):
    (s.root / "slam/active.parquet").unlink()


def not_refreshed(s):
    s.edit("refresh.json", lambda d: d["problems"].append("active: not copied: HTTP 503"))


def low_disk(s):
    s.edit("refresh.json", lambda d: d["problems"].append("low disk: 3.1 GB free, need 10; nothing was updated"))


def off_the_list(s):
    s.edit("slam/built.json", lambda d: d["sets"].pop(0))


def wrong_count(s):
    s.edit("slam/built.json", lambda d: d["sets"][0].update(rows=4))


@pytest.mark.parametrize("breakage", [bad_bytes, same_size_wrong_bytes, missing, not_refreshed, low_disk,
                                      off_the_list, wrong_count])
def test_a_bad_copy_means_the_publisher(server, breakage, monkeypatch, capsys):
    breakage(server)
    asked = []
    monkeypatch.setattr(net, "view_metadata", lambda dom, did: asked.append((dom, did)) or {
        "id": did, "name": "From the State", "columns": [{"fieldName": f} for f in FIELDS]})
    meta = build.open_dataset(server.pool(), "liquor_active", "data.ny.gov", ACTIVE, FIELDS)
    assert asked == [("data.ny.gov", ACTIVE)] and meta["name"] == "From the State" and not meta.get("via")
    assert "::warning title=data.beta.nyc::liquor_active" in capsys.readouterr().out


def test_a_column_that_is_gone_means_the_publisher(server, monkeypatch):
    monkeypatch.setattr(net, "view_metadata", lambda dom, did: {
        "id": did, "columns": [{"fieldName": f} for f in [*FIELDS, "newcolumn"]]})
    assert not build.open_dataset(server.pool(), "liquor_active", "data.ny.gov", ACTIVE,
                                  [*FIELDS, "newcolumn"]).get("via")


@pytest.mark.parametrize("change", [
    lambda d: d["years"][-1].update(files=[]),
    lambda d: d["years"].pop(2),
    lambda d: d["years"].pop(),
    lambda d: d["years"][1].update(total=99),
    lambda d: d["years"][-1].update(files=d["years"][-2]["files"]),  # the same number of rows
    lambda d: d["years"][-1].update(total=6, files=[*d["years"][-1]["files"], {
        **d["years"][-1]["files"][0], "path": "2026/b.parquet"}]),
])
def test_part_of_311_is_not_311(server, change):
    server.edit("311/files.json", change)
    with pytest.raises(pool.PoolError, match="311"):
        server.pool().open(pool.ID_311, since=2022)


@pytest.mark.parametrize(("day", "listed", "dated", "fine"), [
    ("2027-01-03", False, "2027-01-03", True),  # the City may not have posted the new year yet
    ("2027-01-02", True, "2027-01-02", True),  # one day of it, and no file for a park where nobody called
    ("2027-02-10", True, "2027-02-10", True),
    ("2027-01-05", False, "2027-01-05", False),  # by now it has: ask the City
    ("2027-01-05", False, "2027-01-02", False),  # the same when our list stands still and keeps its old date
])
def test_311_around_new_year(server, day, listed, dated, fine):
    def new_year(d):
        if listed:
            f = put(server.root, "311/2027/a.parquet", """SELECT '20270' AS unique_key, 50.5 AS latitude,
                TIMESTAMP '2027-01-01 00:06:07' AS created_date, 'Restaurant' AS location_type""")
            d["years"].append({**d["years"][-1], "year": 2027, "total": 1, "files": [f]})
        for y in d["years"]:
            y["source_last_updated"] = f"{dated}T02:32:31Z"
    server.edit("311/files.json", new_year)
    server.on(day)
    p = server.pool()
    if not fine:
        with pytest.raises(pool.PoolError, match=r"no files for \[2027\]"):
            p.open(pool.ID_311, since=2022)
        return
    assert p.open(pool.ID_311, since=2022)["via"]
    rows = p.rows(pool.ID_311, select=["unique_key", "created_date"], where="created_date >= '2022-01-01'", order="unique_key")
    assert [r["unique_key"] for r in rows if r["created_date"] > "2027"] == ["20270"] * listed


def test_a_failure_that_shows_up_when_the_lists_are_read_again(server):
    p = server.pool()
    bad_bytes(server)
    not_refreshed(server)
    with pytest.raises(pool.PoolError, match="not refreshed"):
        p.open(ACTIVE)


def test_no_rows_is_never_an_answer(server):
    p = server.pool()
    p.open(ACTIVE)
    with pytest.raises(pool.PoolError, match="no rows"):
        p.rows(ACTIVE, select=FIELDS, where="zipcode = '00000'", order="licensepermitid")


def test_lists_that_break_later_leave_the_good_ones(server):
    """build.py still needs the refresh date for the datasets it already read."""
    p = server.pool()
    p.open(pool.ID_311, since=2022)
    bad_bytes(server)
    server.edit("refresh.json", lambda d: d.pop("started"))
    with pytest.raises(KeyError):
        p.open(ACTIVE)
    assert p.refresh["started"]


@pytest.mark.parametrize("change", [
    lambda fs: fs.pop(),  # one of the parks and airports
    lambda fs: fs[3].update(geometry=None),
    lambda fs: fs[3]["geometry"]["coordinates"][0].append([1]),
    lambda fs: fs.clear(),
])
def test_outlines_must_all_be_there(change):
    fs = [{"properties": {"boro_cd": str(d["boro_cd"])}, "geometry": {
        "type": "Polygon", "coordinates": [[[0, 0], [1, 0], [1, 1], [0, 0]]]}} for d in build.DISTRICTS.values()]
    build.check_outlines({"features": fs})
    change(fs)
    with pytest.raises((RuntimeError, TypeError, ValueError)):
        build.check_outlines({"features": fs})


@pytest.mark.parametrize("headers_too", [False, True])
def test_a_server_that_trickles_runs_out_of_time(tmp_path, monkeypatch, headers_too):
    """Bytes keep coming, so no read ever times out; the budget still ends it, for good."""
    class Slow(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            if headers_too:
                self.wfile.write(b"HTTP/1.0 200 OK\r\nX: ")
            else:
                self.send_response(200)
                self.end_headers()
            try:
                while True:
                    self.wfile.write(b" ")
                    self.wfile.flush()
                    threading.Event().wait(0.02)
            except OSError:
                pass

        def log_message(self, *a):
            pass

    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Slow)
    srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    monkeypatch.setattr(pool, "BUDGET_S", 0.5)
    began = time.monotonic()
    with pytest.raises(pool.PoolError, match="too slow"):
        pool.Pool(tmp_path, f"http://127.0.0.1:{srv.server_port}")
    assert time.monotonic() - began < 5
    srv.shutdown()


def test_other_datasets_problems_do_not_matter(server):
    server.edit("refresh.json", lambda d: d["problems"].append("311: RuntimeError: 13 months differ"))
    p = server.pool()
    assert p.open(ACTIVE)["via"]
    with pytest.raises(pool.PoolError, match="not refreshed"):
        p.open(pool.ID_311, since=2022)


@pytest.mark.parametrize("change", [
    lambda d: d.update(finished=(NOW - timedelta(hours=37)).isoformat()),
    lambda d: d.pop("finished"),
    lambda d: d.pop("started"),
    lambda d: d.update(started="last night"),
])
def test_an_old_or_odd_server_is_not_used(server, change, monkeypatch, capsys):
    server.edit("refresh.json", change)
    monkeypatch.setattr(pool, "BASE", server.base)
    monkeypatch.setattr(pool.Pool.__init__, "__defaults__", (server.base,))
    assert build.open_pool(direct=False) is None
    assert "every dataset came from its publisher" in capsys.readouterr().out


def test_a_server_that_is_down_is_not_used(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(pool.time, "sleep", lambda s: None)
    monkeypatch.setattr(pool.Pool.__init__, "__defaults__", ("http://127.0.0.1:9",))
    assert build.open_pool(direct=False) is None
    assert "::warning" in capsys.readouterr().out


def test_files_replaced_after_the_list_was_read(server):
    """The nightly refresh swaps files in, lists last: read the lists once more, then it works."""
    p = server.pool()
    f = put(server.root, "slam/active.parquet", "SELECT 'n' AS licensepermitid, 'KINGS' AS premisescounty, "
            "'11201' AS zipcode, NULL::VARCHAR AS dba, NULL::VARCHAR AS georeference")
    server.edit("slam/built.json", lambda d: d["sets"][0].update(files=[f], rows=1))
    p.open(ACTIVE)
    assert len(p.rows(ACTIVE, select=FIELDS, where="", order="licensepermitid")) == 1


def test_the_address_file(server, tmp_path):
    p = server.pool()
    p.open(pool.ID_PAD)
    out = padmatch.ensure_pad(tmp_path / "pad", False, copy=p.files[pool.ID_PAD][0])
    con = duckdb.connect()
    assert con.execute(f"SELECT num, street, bin FROM '{out}'").fetchall() == [("44", "WILSON AV", "3")]
    assert con.execute(f"SELECT name, bin FROM '{out.with_name('places.parquet')}'").fetchall() == [("CITY HALL", "1")]
    server.edit("refresh.json", lambda d: d["to_do"].append(
        "The City's address file (PAD) changed on Fri, 25 Dec 2026. Copy it by hand."))
    with pytest.raises(pool.PoolError, match="PAD"):
        server.pool().open(pool.ID_PAD)


def test_a_bad_address_file_leaves_the_last_good_one(tmp_path):
    folder = tmp_path / "pad"
    folder.mkdir()
    (folder / "pad.parquet").write_text("last good")
    one = "SELECT '1' AS number, '{}' AS addendum_json_pad, 'X' AS street, '1' AS lon, '1' AS lat, '1' AS zipcode, '' AS name"
    for sql in ("SELECT 1 AS id", one):  # the wrong columns; no named places
        f = put(tmp_path, "slam/odd.parquet", sql)
        with pytest.raises((duckdb.Error, RuntimeError)):
            padmatch.ensure_pad(folder, False, copy=tmp_path / "slam" / f["path"])
        assert (folder / "pad.parquet").read_text() == "last good"


def test_the_publishers_address_file_replaces_our_copy(tmp_path, monkeypatch):
    """Our copy's cache has no ETag, and neither does this answer: that is not a match."""
    folder = tmp_path / "pad"
    folder.mkdir()
    (folder / "pad.parquet").write_text("ours")
    (folder / "pad.json").write_text('{"copy": "abc"}')
    csv = tmp_path / "pad.csv"
    csv.write_text('name,number,street,zipcode,lon,lat,addendum_json_pad\n,1,MAIN ST,10001,-74.0,40.7,'
                   '"{""bin"":""9""}"\nCITY HALL,,,10007,-74.0,40.7,"{""bin"":""1""}"\n')
    monkeypatch.setattr(padmatch, "PAD_URL", csv.as_uri())
    out = padmatch.ensure_pad(folder, False)
    assert duckdb.connect().execute(f"SELECT num, bin FROM '{out}'").fetchall() == [("1", "9")]


def test_names_people_must_not_see_are_never_read():
    assert "primary_contact_name" not in SOURCES_BY_KEY["cannabis_license"].fields
    assert "ownername" not in SOURCES_BY_KEY["worship"].fields
