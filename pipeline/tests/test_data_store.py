"""The store of last good data (scripts/data_store.py, #170), and that only one workflow can publish a build.
A stand-in `gh` keeps the "release" in a folder, so nothing reaches GitHub."""
import importlib.util
import os
import re
import subprocess
import sys
import tarfile
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("data_store", REPO / "scripts/data_store.py")
store = importlib.util.module_from_spec(spec)
spec.loader.exec_module(store)

A, B = "a" * 40, "b" * 40
GH = """#!/usr/bin/env python3
import json, os, pathlib, shutil, sys
root, a = pathlib.Path(os.environ["FAKE_RELEASE"]), sys.argv[1:]
if os.environ.get("FAKE_DOWN"): sys.exit("HTTP 503: try later")
if a[:2] == ["release", "view"]:
    if not root.is_dir(): sys.exit("release not found")
    print(json.dumps({"assets": [{"name": p.name, "state": "uploaded"} for p in root.iterdir()]}))
elif a[:2] == ["release", "create"]: root.mkdir()
elif a[:2] == ["release", "upload"]: shutil.copy(a[3], root)
elif a[:2] == ["release", "delete-asset"]: (root / a[3]).unlink()
elif a[:2] == ["release", "download"]: shutil.copy(root / a[a.index("--pattern") + 1], a[a.index("--dir") + 1])
else: sys.exit(f"what is {a}?")
"""


@pytest.fixture
def run(tmp_path):
    (tmp_path / "bin").mkdir()
    (tmp_path / "bin/gh").write_text(GH)
    (tmp_path / "bin/gh").chmod(0o755)

    def go(*args, **env):
        return subprocess.run([sys.executable, REPO / "scripts/data_store.py", *map(str, args)], capture_output=True, text=True,
                              env={**os.environ, "PATH": f"{tmp_path / 'bin'}:{os.environ['PATH']}",
                                   "FAKE_RELEASE": str(tmp_path / "release"), **env})
    return go


def names(*days, tree=A):
    return [f"slam-data-202612{d:02}T1030Z-{tree[:12]}.tar.gz" for d in days]


def test_the_newest_data_is_used_when_this_pipeline_made_it():
    assert store.pick(names(3, 26, 9), A) == (names(26)[0], True)
    assert store.pick(names(26), B) == (names(26)[0], False)  # new pipeline code waits for its own data
    assert store.pick(names(26)) == (names(26)[0], True)  # a pull request takes what there is
    assert store.pick([], A) == ("", False)
    assert store.pick(["site.tar.gz", "slam-data-x.tar.gz"], A) == ("", False)


def test_a_person_can_name_an_older_file_and_only_a_real_one():
    assert store.pick([*names(3), *names(26, tree=B)], B, names(3)[0]) == (names(3)[0], True)
    with pytest.raises(SystemExit, match="is not on the data release"):
        store.pick(names(3), A, "$(rm -rf /)")


def test_save_then_pick_then_get(run, tmp_path):
    assert run("pick", "--tree", A).stdout == "file=\nready=false\n"
    (tmp_path / "data").mkdir()
    (tmp_path / "data/manifest.json").write_text("{}")
    with tarfile.open(tmp_path / "new.tar.gz", "w:gz") as t:
        t.add(tmp_path / "data", "data")
    name = run("save", tmp_path / "new.tar.gz", "--tree", A).stdout.strip()
    assert store.NAME.fullmatch(name)
    assert run("pick", "--tree", A).stdout == f"file={name}\nready=true\n"
    assert run("get", name, tmp_path / "out").returncode == 0
    assert (tmp_path / "out/data/manifest.json").read_text() == "{}"
    # Old files go, but never the newest, and nothing that is not ours.
    for n in [*names(*range(1, 9)), "notes.txt"]:
        (tmp_path / "release" / n.replace("2026", "2025")).write_text("x")
    run("save", tmp_path / "new.tar.gz", "--tree", B)
    left = {p.name for p in (tmp_path / "release").iterdir()}
    assert "notes.txt" in left and name in left and len(left) == store.KEEP + 1


def test_trouble_reading_the_release_is_not_an_empty_release(run):
    r = run("pick", "--tree", A, FAKE_DOWN="1")
    assert r.returncode != 0 and "ready" not in r.stdout and "503" in r.stderr


def test_only_the_workflow_that_put_back_turns_off_publishes_a_build():
    flows = {p.name: p.read_text() for p in (REPO / ".github/workflows").glob("*.yml")}
    assert {n for n, t in flows.items() if "actions/deploy-pages" in t} == {"v2-deploy.yml", "put-back.yml"}
    assert "gh workflow disable v2-deploy.yml" in flows["put-back.yml"]
    # It asks if it is still on just before it publishes, and starts on new data only when it is on.
    publish = flows["v2-deploy.yml"].split("\n  publish:")[1]
    assert publish.index("--jq .state") < publish.index("actions/deploy-pages")
    assert re.search(r"if: steps\.on\.outputs\.state == 'active'\n\s+uses: actions/deploy-pages", publish)
    assert 'if [ "$state" = active ]' in flows["v2-data.yml"]
    # Every test comes before it.
    assert "needs: site\n" in publish and "scripts/test-part.sh ${{ matrix.part }} ${{ strategy.job-total }}" in flows["site-build.yml"]
    assert 'cron: "17 10 * * *"' in flows["v2-data.yml"]
