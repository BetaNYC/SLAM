#!/usr/bin/env python3
"""SLAM's last good data, kept as files on one GitHub release so it never expires (#170). Standard library and `gh` only.

    data_store.py save FILE --tree TREE           keep FILE, made by the pipeline at this git tree; drop all but the newest
    data_store.py pick [--tree TREE] [--want X]   print GitHub step outputs: file=<name or empty>, ready=true|false
    data_store.py get NAME DIR                    download one and unpack it into DIR (it makes DIR/data)

A file's name says when it was made and by which version of `pipeline/`:
slam-data-20261226T1031Z-0123456789ab.tar.gz. A site build uses the newest only when that version is the one on v2:
new code that needs new data waits for it (.github/workflows/v2-data.yml starts the site build when it is ready).
"""
import argparse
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
NAME = re.compile(r"slam-data-(\d{8}T\d{4}Z)-([0-9a-f]{12})\.tar\.gz")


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


def names() -> list[str]:
    """What the release holds. Only "there is no such release" means nothing: any other trouble stops the run."""
    r = subprocess.run(["gh", "release", "view", TAG, "--json", "assets"], capture_output=True, text=True)
    if r.returncode:
        if "release not found" in r.stderr:
            return []
        raise SystemExit(r.stderr)
    return [a["name"] for a in json.loads(r.stdout)["assets"] if a.get("state", "uploaded") == "uploaded"]


def save(file: Path, tree: str) -> str:
    name = f"slam-data-{datetime.now(UTC):%Y%m%dT%H%MZ}-{tree[:12]}.tar.gz"
    if not NAME.fullmatch(name):
        raise SystemExit(f"not a git tree: {tree}")
    if subprocess.run(["gh", "release", "view", TAG], capture_output=True).returncode:
        gh("release", "create", TAG, "--prerelease", "--latest=false", "--title", "SLAM's data, for building the site",
           "--notes", "Made and used by the workflows (#170). Not a version of the site. The newest file is the last good data.")
    with tempfile.TemporaryDirectory() as tmp:
        shutil.copy(file, Path(tmp) / name)
        gh("release", "upload", TAG, str(Path(tmp) / name), "--clobber")
    if name not in names():
        raise SystemExit(f"{name} did not arrive")
    for old in newest_first(names())[KEEP:]:  # only after the new one is there
        gh("release", "delete-asset", TAG, old, "--yes")
    return name


def get(name: str, into: Path) -> None:
    if not NAME.fullmatch(name):
        raise SystemExit(f"not a data file: {name}")
    into.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        gh("release", "download", TAG, "--pattern", name, "--dir", tmp)
        subprocess.run(["tar", "-xzf", str(Path(tmp) / name), "-C", str(into)], check=True)
    if not (into / "data" / "manifest.json").is_file():
        raise SystemExit(f"{name} holds no data/manifest.json")


def main(argv: list[str]) -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="do", required=True)
    s = sub.add_parser("save")
    s.add_argument("file", type=Path)
    s.add_argument("--tree", required=True)
    s = sub.add_parser("pick")
    s.add_argument("--tree", default="")
    s.add_argument("--want", default="")
    s = sub.add_parser("get")
    s.add_argument("name")
    s.add_argument("dir", type=Path)
    a = p.parse_args(argv)
    if a.do == "save":
        print(save(a.file, a.tree))
    elif a.do == "get":
        get(a.name, a.dir)
    else:
        file, ready = pick(names(), a.tree, a.want)
        print(f"file={file}\nready={str(ready).lower()}")


if __name__ == "__main__":
    main(sys.argv[1:])
