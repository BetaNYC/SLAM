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
import time
import urllib.request
from datetime import UTC, datetime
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
_POINT = re.compile(r"POINT \((-?[\d.]+) (-?[\d.]+)\)")


class PoolError(RuntimeError):
    """This dataset cannot be read from data.beta.nyc right now."""


def epoch(iso: str) -> int:
    return int(datetime.fromisoformat(iso).timestamp())


class Pool:
    def __init__(self, cache: Path, base: str = BASE):
        self.cache, self.base = cache, base
        self.files: dict[str, list[Path]] = {}  # dataset id -> its checked local files
        self.load()

    def load(self) -> None:
        self.refresh = net.get_json(f"{self.base}/refresh.json")
        age = (datetime.now(UTC) - datetime.fromisoformat(self.refresh["finished"])).total_seconds() / 3600
        if age > MAX_AGE_HOURS:
            raise PoolError(f"the last refresh finished {age:.0f} hours ago")
        self.sets = {s["id"]: s for s in net.get_json(f"{self.base}/slam/built.json")["sets"]}
        self.c311 = net.get_json(f"{self.base}/311/files.json")

    def not_refreshed(self, dataset_id: str) -> str | None:
        """Why this dataset's copy may be old, in the server's own words."""
        if dataset_id == ID_PAD:  # copied by hand when the City posts a new release
            return next((t for t in self.refresh.get("to_do", []) if "(PAD)" in t), None)
        folder, slug = ("311", "311") if dataset_id == ID_311 else ("slam", self.sets[dataset_id]["slug"])
        marks = (f"{slug}:", f"{folder}:", f"publish {folder} ", "low disk:")
        return next((p for p in self.refresh.get("problems", []) if p.startswith(marks)), None)

    def _listed(self, dataset_id: str, since: int) -> list[dict]:
        if dataset_id == ID_311:
            files = [{**f, "path": f"311/{f['path']}"} for y in self.c311["years"] if y["year"] >= since
                     for f in y["files"]]
        else:
            files = [{**f, "path": f"slam/{f['path']}", "rows": self.sets[dataset_id]["rows"]}
                     for f in self.sets[dataset_id]["files"] if f["format"] in ("Parquet", "GeoJSON")]
        if not files:
            raise PoolError(f"no files listed for {dataset_id}")
        return files

    def _download(self, f: dict) -> Path:
        dest = self.cache / (f["sha256"] + Path(f["path"]).suffix)
        if dest.exists() and hashlib.sha256(dest.read_bytes()).hexdigest() == f["sha256"]:
            return dest
        self.cache.mkdir(parents=True, exist_ok=True)
        last = None
        for attempt in range(1, TRIES + 1):
            try:
                req = urllib.request.Request(f"{self.base}/{f['path']}", headers={"User-Agent": net.USER_AGENT})
                with urllib.request.urlopen(req, timeout=120) as r:
                    body = r.read()
                if len(body) != f["bytes"] or hashlib.sha256(body).hexdigest() != f["sha256"]:
                    raise PoolError(f"{f['path']}: {len(body)} bytes do not match the list")
                tmp = dest.with_suffix(".part")
                tmp.write_bytes(body)
                tmp.replace(dest)
                return dest
            except PoolError:
                raise
            except net.RETRYABLE as exc:
                last = exc
                net.log("http_retry", url=f["path"], attempt=attempt, error=str(exc)[:200])
                time.sleep(2 * attempt)
        raise PoolError(f"{f['path']}: {last}")

    def open(self, dataset_id: str, since: int = 0) -> dict:
        """Download and check a dataset. Returns what a portal's /api/views/<id>.json would say about
        it (name, when its publisher last updated it, columns), as of our copy."""
        if dataset_id != ID_311 and dataset_id not in self.sets:
            raise PoolError(f"{dataset_id} is not on the list")
        if why := self.not_refreshed(dataset_id):
            raise PoolError(f"not refreshed: {why}")
        try:
            listed = self._listed(dataset_id, since)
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
                copied=meta["copied"])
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
                          f"FROM (SELECT {', '.join(inner)} FROM read_parquet(?)) "
                          f"{'WHERE ' + where if where else ''} ORDER BY {order}", [files])
        out = []
        while batch := cur.fetchmany(50000):
            for r in batch:
                row = {c: v for c, v in zip(select, r, strict=True) if v is not None}
                for c in ("georeference", "location"):  # the two point columns SLAM reads
                    if g := _POINT.fullmatch(row.get(c, "")):
                        row[c] = {"type": "Point", "coordinates": [float(g[1]), float(g[2])]}
                out.append(row)
        return out
