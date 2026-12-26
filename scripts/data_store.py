#!/usr/bin/env python3
"""SLAM's last good data, kept as files on one GitHub release so it never expires (#170). Standard library and `gh` only.

    data_store.py save FILE --tree TREE           keep FILE, made by the pipeline at this git tree; drop all but the newest.
                                                  Not when a source is far smaller than last time, unless --anyway
    data_store.py pick [--tree TREE] [--want X]   print GitHub step outputs: file=<name or empty>, ready=true|false
    data_store.py get NAME DIR                    download one and unpack it into DIR (it makes DIR/data)

A file's name says when it was made, by which version of `pipeline/`, and the start of its own SHA-256:
slam-data-20261226T103107Z-0123456789ab-ba9876543210.tar.gz. GitHub says the SHA-256 of what it got, so an upload that
broke off never counts, whatever stopped after it: it is not picked and not compared with, and the next save drops it.
A site build uses the newest only when its pipeline version is the one on v2: new code that needs new data waits for
it (.github/workflows/v2-data.yml starts the site build when it is ready).
"""
import argparse
import hashlib
import json
import re
import shutil
import subprocess
import sys
import tempfile
from datetime import UTC, datetime
from pathlib import Path

TAG = "data"
KEEP = 5
#: A source with less than this share of the rows it had last time is taken for a fault. A guess, on the safe side:
#: raise it when a few months of nights show how little the sources move.
FAR_BELOW = 0.5
NAME = re.compile(r"slam-data-(\d{8}T\d{6}Z)-([0-9a-f]{12})-([0-9a-f]{12})\.tar\.gz")


def newest_first(names: list[str]) -> list[str]:
    return sorted((n for n in names if NAME.fullmatch(n)), reverse=True)


def pick(names: list[str], tree: str = "", want: str = "") -> tuple[str, bool]:
    """The file to build from, and whether to go ahead. Naming one goes ahead with it, whatever made it."""
    ours = newest_first(names)
    if want:
        if want not in ours:
            raise SystemExit(f"{want} is not on the {TAG} release. It has: {', '.join(ours) or 'nothing'}")
        return want, True
    if not ours:
        return "", False
    return ours[0], not tree or NAME.fullmatch(ours[0])[2] == tree[:12]


def gh(*args: str) -> str:
    return subprocess.run(["gh", *args], check=True, stdout=subprocess.PIPE, text=True).stdout


def assets() -> list[dict]:
    """What the release holds. Only "there is no such release" means nothing: any other trouble stops the run."""
    r = subprocess.run(["gh", "release", "view", TAG, "--json", "assets"], capture_output=True, text=True)
    if r.returncode:
        if "release not found" in r.stderr:
            return []
        raise SystemExit(r.stderr)
    return json.loads(r.stdout)["assets"]


def names(of: list[dict] | None = None) -> list[str]:
    """The files that arrived whole: GitHub's SHA-256 of what it has is the one in the name."""
    return [a["name"] for a in (assets() if of is None else of)
            if (m := NAME.fullmatch(a["name"])) and (a.get("digest") or "").startswith(f"sha256:{m[3]}")]


def sha(file: Path) -> str:
    return hashlib.sha256(file.read_bytes()).hexdigest()[:12]


def counts(file: Path) -> dict[str, int]:
    """How many rows each source gave, from the data's own manifest.json."""
    out = subprocess.run(["tar", "-xzOf", str(file), "data/manifest.json"], check=True, stdout=subprocess.PIPE).stdout
    return {k: v["rows_fetched"] for k, v in json.loads(out).get("sources", {}).items() if "rows_fetched" in v}


def too_thin(new: dict[str, int], last: dict[str, int]) -> list[str]:
    """The sources that fell to nothing, or far below what they had."""
    return [f"{k}: {n:,} rows, {last[k]:,} last time" for k, n in new.items() if last.get(k) and n < last[k] * FAR_BELOW]


def save(file: Path, tree: str, anyway: bool = False) -> str:
    """Keep a file under a name of its own. Nothing that is there is written over, and an old file goes only when the
    new one has arrived whole."""
    name = f"slam-data-{datetime.now(UTC):%Y%m%dT%H%M%SZ}-{tree[:12]}-{sha(file)}.tar.gz"
    if not NAME.fullmatch(name):
        raise SystemExit(f"not a git tree: {tree}")
    have = newest_first(names())
    if name in have:
        raise SystemExit(f"{name} is there already")
    now = counts(file)
    with tempfile.TemporaryDirectory() as tmp:
        if have:
            gh("release", "download", TAG, "--pattern", have[0], "--dir", tmp)
            if thin := too_thin(now, counts(Path(tmp) / have[0])):
                print(f"::{'warning' if anyway else 'error'} title=Far fewer rows than last time::{'; '.join(thin)}", file=sys.stderr)
                if not anyway:
                    raise SystemExit("Not kept: the site stays on the last good data. If the numbers are right, run the \"SLAM v2 "
                                     "data\" workflow by hand and tick \"Keep it even if\".")
        if subprocess.run(["gh", "release", "view", TAG], capture_output=True).returncode:
            gh("release", "create", TAG, "--prerelease", "--latest=false", "--title", "SLAM's data, for building the site",
               "--notes", "Made and used by the workflows (#170). Not a version of the site. The newest file is the last good data.")
        shutil.copy(file, Path(tmp) / name)
        up = subprocess.run(["gh", "release", "upload", TAG, str(Path(tmp) / name)], stdout=subprocess.DEVNULL)
    all_ = assets()
    if up.returncode or name not in names(all_):
        if any(a["name"] == name for a in all_):
            gh("release", "delete-asset", TAG, name, "--yes")
        raise SystemExit(f"{name} did not arrive whole. The earlier files are as they were.")
    keep = newest_first(names(all_))[:KEEP]
    for a in all_:  # the oldest, and what is left of an upload that broke off
        if NAME.fullmatch(a["name"]) and a["name"] not in keep:
            gh("release", "delete-asset", TAG, a["name"], "--yes")
    return name


def get(name: str, into: Path) -> None:
    if not NAME.fullmatch(name):
        raise SystemExit(f"not a data file: {name}")
    into.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        gh("release", "download", TAG, "--pattern", name, "--dir", tmp)
        if sha(Path(tmp) / name) != NAME.fullmatch(name)[3]:
            raise SystemExit(f"{name} did not arrive whole")
        subprocess.run(["tar", "-xzf", str(Path(tmp) / name), "-C", str(into)], check=True)
    if not (into / "data" / "manifest.json").is_file():
        raise SystemExit(f"{name} holds no data/manifest.json")


def main(argv: list[str]) -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="do", required=True)
    s = sub.add_parser("save")
    s.add_argument("file", type=Path)
    s.add_argument("--tree", required=True)
    s.add_argument("--anyway", action="store_true")
    s = sub.add_parser("pick")
    s.add_argument("--tree", default="")
    s.add_argument("--want", default="")
    s = sub.add_parser("get")
    s.add_argument("name")
    s.add_argument("dir", type=Path)
    a = p.parse_args(argv)
    if a.do == "save":
        print(save(a.file, a.tree, a.anyway))
    elif a.do == "get":
        get(a.name, a.dir)
    else:
        file, ready = pick(names(), a.tree, a.want)
        print(f"file={file}\nready={str(ready).lower()}")


if __name__ == "__main__":
    main(sys.argv[1:])
