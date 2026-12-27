"""Read SLAM's data from data.beta.nyc, BetaNYC's data server, instead of row by row from the
City and the State.

The server copies each dataset every night and lists its files with their size and sha256:
`slam/built.json` for most of them, `311/files.json` for 311. A build asks for the lists first,
downloads the files, checks each one, and answers the same SoQL `where` the portals would, with rows
in the same shape as a portal's JSON (text values, empty fields left out, points as GeoJSON). So the
rest of the pipeline cannot tell the difference.

The site must never go blank because this server did. `open()` raises when the server is down, or a
file is missing, damaged or too old, and build.py then reads that dataset from its publisher.
"""

from __future__ import annotations

import hashlib
import json
import re
import threading
import time
import urllib.request
from datetime import UTC, datetime, timedelta
from pathlib import Path

import duckdb

from slam_pipeline import net

BASE = "https://data.beta.nyc"
ID_311 = "erm2-nwe9"
ID_PAD = "pad"
# The server refreshes at 11:15 pm in New York and SLAM builds about six hours later. 36 hours lets a
# daytime build through and catches one missed night.
MAX_AGE_HOURS = 36
TRIES = 3
READ_TIMEOUT_S = 30
# About 850 MB takes one to three minutes. The whole build has 60 minutes.
BUDGET_S = 600
_POINT = re.compile(r"POINT \((-?[\d.]+) (-?[\d.]+)\)")


class PoolError(RuntimeError):
    """This dataset cannot be read from data.beta.nyc right now."""


def epoch(iso: str) -> int:
    return int(datetime.fromisoformat(iso).timestamp())


class Pool:
    def __init__(self, cache: Path, base: str = BASE):
        self.cache, self.base = cache, base
        self.files: dict[str, list[Path]] = {}  # dataset id -> its checked local files
        self.spent = 0.0  # seconds spent waiting for the server so far
        self.load()

    def _get(self, path: str) -> bytes:
        """One file. A slow or hanging server uses up BUDGET_S and then counts as down, so the build
        always has time left to read everything from the publishers. The request runs in a thread
        because a server that trickles its answer never trips a socket timeout; one left behind ends
        with the build."""
        last: object = None
        for attempt in range(1, TRIES + 1):
            left = BUDGET_S - self.spent
            if left <= 0:
                raise PoolError(f"{path}: too slow, {BUDGET_S} seconds used up")
            answer: list = []

            def ask(answer=answer):
                try:
                    req = urllib.request.Request(f"{self.base}/{path}",
                                                 headers={"User-Agent": net.USER_AGENT})
                    with urllib.request.urlopen(req, timeout=READ_TIMEOUT_S) as r:
                        answer.append(r.read())
                except Exception as exc:
                    answer.append(exc)

            began = time.monotonic()
            t = threading.Thread(target=ask, daemon=True)
            t.start()
            t.join(left)
            self.spent += time.monotonic() - began
            if answer and isinstance(answer[0], bytes):
                return answer[0]
            last = answer[0] if answer else "too slow"
            net.log("http_retry", url=path, attempt=attempt, error=str(last)[:200])
            time.sleep(attempt)
        raise PoolError(f"{path}: {last}")

    def load(self) -> None:
        refresh = json.loads(self._get("refresh.json"))
        started, finished = (datetime.fromisoformat(refresh[k]) for k in ("started", "finished"))
        age = (datetime.now(UTC) - finished).total_seconds() / 3600
        if age > MAX_AGE_HOURS or started > finished:
            raise PoolError(f"the last refresh finished {age:.0f} hours ago (started {started})")
        sets = {s["id"]: s for s in json.loads(self._get("slam/built.json"))["sets"]}
        c311 = json.loads(self._get("311/files.json"))
        self.refresh, self.sets, self.c311 = refresh, sets, c311  # all three, or the last good ones

    def not_refreshed(self, dataset_id: str) -> str | None:
        """Why this dataset's copy may be old, in the server's own words."""
        if dataset_id == ID_PAD:  # copied by hand when the City posts a new release
            return next((t for t in self.refresh.get("to_do", []) if "(PAD)" in t), None)
        folder, slug = ("311", "311") if dataset_id == ID_311 else ("slam", self.sets[dataset_id]["slug"])
        marks = (f"{slug}:", f"{folder}:", f"publish {folder} ", "low disk:")
        return next((p for p in self.refresh.get("problems", []) if p.startswith(marks)), None)

    def _listed(self, dataset_id: str, since: int) -> list[dict]:
        """The dataset's files, once the list says they are fresh and all there."""
        if dataset_id != ID_311 and dataset_id not in self.sets:
            raise PoolError(f"{dataset_id} is not on the list")
        if why := self.not_refreshed(dataset_id):
            raise PoolError(f"not refreshed: {why}")
        if dataset_id != ID_311:
            files = [{**f, "path": f"slam/{f['path']}", "rows": self.sets[dataset_id]["rows"]}
                     for f in self.sets[dataset_id]["files"] if f["format"] in ("Parquet", "GeoJSON")]
            if len(files) != 1:
                raise PoolError(f"{len(files)} data files listed for {dataset_id}")
            return files
        years = {y["year"]: y for y in self.c311["years"] if y["year"] >= since}
        # Every year from `since` to the night of the refresh, less the first days of January, when the City
        # may not have posted the new year yet. Not the list's own dates: a list that stands still has old ones.
        night = datetime.fromisoformat(self.refresh["started"])
        if missing := set(range(since, (night - timedelta(days=3)).year + 1)) - years.keys():
            raise PoolError(f"311 has no files for {sorted(missing)}")
        for y in years.values():
            if (n := sum(f["rows"] for f in y["files"])) != y["total"] or not n:
                raise PoolError(f"311 for {y['year']} lists {n} of its {y['total']} rows")
            full = [f for f in y["files"] if f["rows"]]  # two empty files may well be the same
            if (any(len({f[k] for f in full}) != len(full) for k in ("path", "sha256"))
                    or any(not f["path"].startswith(f"{y['year']}/") for f in full)):
                raise PoolError(f"311 for {y['year']} lists a file twice, or another year's")
        return [{**f, "path": f"311/{f['path']}"} for y in years.values() for f in y["files"]]

    def _download(self, f: dict) -> Path:
        dest = self.cache / (f["sha256"] + Path(f["path"]).suffix)
        if dest.exists() and hashlib.sha256(dest.read_bytes()).hexdigest() == f["sha256"]:
            return dest
        body = self._get(f["path"])
        if len(body) != f["bytes"] or hashlib.sha256(body).hexdigest() != f["sha256"]:
            raise PoolError(f"{f['path']}: {len(body)} bytes do not match the list")
        self.cache.mkdir(parents=True, exist_ok=True)
        tmp = dest.with_suffix(".part")
        tmp.write_bytes(body)
        tmp.replace(dest)
        return dest

    def open(self, dataset_id: str, since: int = 0) -> dict:
        """Download and check a dataset. Returns what a portal's /api/views/<id>.json would say about
        it (name, when its publisher last updated it, columns), as of our copy."""
        listed = self._listed(dataset_id, since)
        try:
            paths = [self._download(f) for f in listed]
        except PoolError as exc:  # the nightly refresh may have replaced the files after we read the list
            net.log("pool_list_again", dataset=dataset_id, error=str(exc))
            self.load()
            listed = self._listed(dataset_id, since)
            paths = [self._download(f) for f in listed]
        meta = {"id": dataset_id, "via": self.base}
        if dataset_id == ID_311:
            y = self.c311["years"][-1]
            meta |= {"name": None,  # the 311 list has no dataset name; build.py uses its own title
                     "rowsUpdatedAt": epoch(y["source_last_updated"]), "copied": y["made_at"]}
        else:
            s = self.sets[dataset_id]
            meta |= {"name": s["publisher_name"], "rowsUpdatedAt": epoch(s["updated"]), "copied": s["copied"]}
        if paths[0].suffix == ".parquet":
            con = duckdb.connect()
            for f, p in zip(listed, paths, strict=True):
                n = con.execute("SELECT count(*) FROM read_parquet(?)", [str(p)]).fetchone()[0]
                if n != f["rows"]:
                    raise PoolError(f"{f['path']} has {n} rows, the list says {f['rows']}")
            meta["columns"] = [{"fieldName": r[0]} for r in con.execute(
                "DESCRIBE SELECT * FROM read_parquet(?)", [str(paths[0])]).fetchall()]
        self.files[dataset_id] = paths
        net.log("pool_opened", dataset=dataset_id, files=len(paths), bytes=sum(f["bytes"] for f in listed),
                copied=meta["copied"], server_s=round(self.spent, 1))
        return meta

    def geojson(self, dataset_id: str) -> dict:
        doc = json.loads(self.files[dataset_id][0].read_text())
        doc["features"].sort(key=lambda f: int(f["properties"]["boro_cd"]))
        return doc

    def rows(self, dataset_id: str, *, select: list[str], where: str, order: str) -> list[dict]:
        """The rows a portal would return for the same select, where and order."""
        con = duckdb.connect()
        # Socrata's within_box(point, north, west, south, east), on our points' text form.
        con.execute(r"""CREATE MACRO within_box(p, n, w, s, e) AS
            regexp_extract(p, 'POINT \((\S+) ', 1)::DOUBLE BETWEEN w AND e
            AND regexp_extract(p, ' (\S+)\)', 1)::DOUBLE BETWEEN s AND n""")
        files = [str(p) for p in self.files[dataset_id]]
        kinds = {r[0]: r[1] for r in con.execute("DESCRIBE SELECT * FROM read_parquet(?)",
                                                 [files]).fetchall()}
        text = {c: (f"strftime(\"{c}\", '%Y-%m-%dT%H:%M:%S.%g')" if k == "TIMESTAMP" else f'"{c}"::VARCHAR')
                for c, k in kinds.items()}
        numbers = {"latitude", "longitude"} & kinds.keys()  # the only numbers a `where` compares
        inner = [f'{t} AS "{c}"' if c not in numbers else f'TRY_CAST("{c}" AS DOUBLE) AS "{c}"'
                 for c, t in text.items()]
        inner += [f'{text[c]} AS "out_{i}"' for i, c in enumerate(select)]
        cur = con.execute(f"SELECT {', '.join(f'out_{i}' for i in range(len(select)))} "
                          f"FROM (SELECT {', '.join(inner)}, file_row_number AS row_no "
                          "FROM read_parquet(?, file_row_number=true)) "
                          # ties keep the file's own order, so two builds never list them differently
                          f"{'WHERE ' + where if where else ''} ORDER BY {order}, row_no", [files])
        out = []
        while batch := cur.fetchmany(50000):
            for r in batch:
                row = {c: v for c, v in zip(select, r, strict=True) if v is not None}
                for c in ("georeference", "location"):  # the two point columns SLAM reads
                    if g := _POINT.fullmatch(row.get(c, "")):
                        row[c] = {"type": "Point", "coordinates": [float(g[1]), float(g[2])]}
                out.append(row)
        if not out:  # none of SLAM's questions has an empty answer
            raise PoolError(f"no rows of {dataset_id} match")
        return out
