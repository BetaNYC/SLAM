"""The store of last good data (scripts/data_store.py, #170), and that only one workflow can publish a build.
A stand-in `gh` keeps the "release" in a folder, so nothing reaches GitHub."""
import hashlib
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
import textwrap
import time
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("data_store", REPO / "scripts/data_store.py")
store = importlib.util.module_from_spec(spec)
spec.loader.exec_module(store)

A, B = "a" * 40, "b" * 40
GH = """#!/usr/bin/env python3
import hashlib, json, os, pathlib, shutil, sys
root, a = pathlib.Path(os.environ["FAKE_RELEASE"]), sys.argv[1:]
with open(root.parent / "asked", "a") as log: print(*a, file=log)
if os.environ.get("FAKE_DOWN") or (root.parent / "down").exists(): sys.exit("HTTP 503: try later")
if a[:2] == ["release", "view"]:
    if not root.is_dir(): sys.exit("release not found")
    about = lambda p: {"name": p.name, "state": "starter" if p.suffix == ".part" else "uploaded", "size": p.stat().st_size,
                       "digest": "sha256:" + hashlib.sha256(p.read_bytes()).hexdigest()}
    print(json.dumps({"assets": [about(p) for p in root.iterdir()]}))
elif a[:2] == ["release", "create"]: root.mkdir()
elif a[:2] == ["release", "upload"]:
    to = root / pathlib.Path(a[3]).name
    if to.exists() and "--clobber" not in a: sys.exit("there already")
    data = pathlib.Path(a[3]).read_bytes()
    to.write_bytes(data[:len(data) // 2] if os.environ.get("FAKE_CUT") else data)
    if os.environ.get("FAKE_THEN_DOWN"): (root.parent / "down").touch()
    if os.environ.get("FAKE_CUT") == "and said so": sys.exit("the line broke")
elif a[:2] == ["release", "delete-asset"]: (root / a[3]).unlink()
elif a[:2] == ["release", "download"]:
    to = pathlib.Path(a[a.index("--dir") + 1] if "--dir" in a else ".")
    found = [root / a[i + 1] for i, x in enumerate(a) if x in ("-p", "--pattern") and (root / a[i + 1]).exists()]
    if not found: sys.exit("no assets match")
    for f in found: shutil.copy(f, to)
elif a[:2] == ["workflow", "disable"]: pass
else: sys.exit(f"what is {a}?")
"""


@pytest.fixture
def env(tmp_path):
    (tmp_path / "bin").mkdir()
    (tmp_path / "bin/gh").write_text(GH)
    (tmp_path / "bin/gh").chmod(0o755)
    return {**os.environ, "PATH": f"{tmp_path / 'bin'}:{os.environ['PATH']}", "FAKE_RELEASE": str(tmp_path / "release")}


@pytest.fixture
def run(env):
    def go(*args, **more):
        return subprocess.run([sys.executable, REPO / "scripts/data_store.py", *map(str, args)], capture_output=True,
                              text=True, env={**env, **more})
    return go


@pytest.fixture
def made(tmp_path):
    """A data file like the pipeline's, with so many rows from each source."""
    def make(**rows):
        (tmp_path / "data").mkdir(exist_ok=True)
        (tmp_path / "data/manifest.json").write_text(json.dumps({"sources": {k: {"rows_fetched": n} for k, n in rows.items()}}))
        with tarfile.open(tmp_path / "new.tar.gz", "w:gz") as t:
            t.add(tmp_path / "data", "data")
        return tmp_path / "new.tar.gz"
    return make


def steps(flow: str, job: str) -> list[tuple[str, list[str]]]:
    """A workflow job's steps, in order: (name, the command GitHub runs for it). `uses:` steps have no command."""
    text = (REPO / ".github/workflows" / flow).read_text()
    body = re.split(r"\n  \S.*:\n", text.split(f"\n  {job}:\n")[1])[0]
    # Without a shell named, GitHub leaves out pipefail: https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_idstepsshell
    bash = ["bash", "--noprofile", "--norc", "-eo", "pipefail", "-c"] if "\ndefaults:\n  run:\n    shell: bash\n" in text else ["bash", "-e", "-c"]
    out = []
    for step in re.split(r"\n      - ", body)[1:]:
        name = re.search(r"(?:name|uses|id): (.*)", step)[1]
        script = re.search(r"(?:^|\n) *run: (?:\|\n((?: {10}.*(?:\n|$)|\n)+)|(.*))", step)
        out.append((name, [*bash, textwrap.dedent(script[1]) if script[1] else script[2]] if script else []))
    return out


def names(*days, tree=A):
    return [f"slam-data-202612{d:02}T103000Z-{tree[:12]}-{'c' * 12}.tar.gz" for d in days]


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


def test_save_then_pick_then_get(run, made, tmp_path):
    assert run("pick", "--tree", A).stdout == "file=\nready=false\n"
    new = made(events=9)
    name = run("save", new, "--tree", A).stdout.strip()
    assert store.NAME.fullmatch(name)
    assert run("pick", "--tree", A).stdout == f"file={name}\nready=true\n"
    assert run("get", name, tmp_path / "out").returncode == 0
    assert (tmp_path / "out/data/manifest.json").read_text() == (tmp_path / "data/manifest.json").read_text()
    # Old files go, but never the newest, and nothing that is not ours.
    for n in [*names(*range(1, 9)), "notes.txt"]:
        (tmp_path / "release" / n.replace("2026", "2025").replace("c" * 12, hashlib.sha256(b"x").hexdigest()[:12])).write_text("x")
    assert run("save", new, "--tree", B).returncode == 0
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
    # A person's override reaches both places that stop on an empty source.
    assert flows["v2-data.yml"].count("ANYWAY: ${{ inputs.anyway && 'yes' || '' }}") == flows["v2-data.yml"].count("${ANYWAY:+--anyway}") == 2


def test_a_failed_upload_never_costs_the_good_file(run, made, tmp_path):
    """Also in the same minute, and by the same pipeline (#170)."""
    good = run("save", made(events=9), "--tree", A).stdout.strip()
    before = (tmp_path / "release" / good).read_bytes()
    for cut in ("and said so", "without a word"):
        time.sleep(1.1)  # a name says the second
        r = run("save", made(events=10), "--tree", A, FAKE_CUT=cut)
        assert r.returncode != 0 and "did not arrive whole" in r.stderr
        assert [p.name for p in (tmp_path / "release").iterdir()] == [good]
        assert (tmp_path / "release" / good).read_bytes() == before
        assert run("pick", "--tree", A).stdout == f"file={good}\nready=true\n"
    assert "clobber" not in (tmp_path / "asked").read_text()


def test_a_short_upload_that_nobody_could_check_is_skipped(run, made, tmp_path):
    """GitHub says "uploaded", then does not answer the check (#170)."""
    good = run("save", made(events=9), "--tree", A).stdout.strip()
    time.sleep(1.1)
    assert run("save", made(events=10), "--tree", A, FAKE_CUT="without a word", FAKE_THEN_DOWN="1").returncode != 0
    (tmp_path / "down").unlink()  # GitHub is back
    [short] = {p.name for p in (tmp_path / "release").iterdir()} - {good}
    assert short > good  # it is there, and by its name it is the newest
    assert run("pick", "--tree", A).stdout == f"file={good}\nready=true\n"
    assert run("pick", "--want", short).returncode != 0
    assert run("get", short, tmp_path / "out").returncode != 0
    # The next night compares with the good one, and takes the short one away.
    time.sleep(1.1)
    assert "9 last time" in run("save", made(events=1), "--tree", A).stderr
    after = run("save", made(events=10), "--tree", A)
    assert after.returncode == 0, after.stderr
    assert {p.name for p in (tmp_path / "release").iterdir()} == {good, after.stdout.strip()}


def test_a_source_that_fell_to_nothing_or_far_below_is_not_kept(run, made, tmp_path):
    good = run("save", made(street_events=27_000, dining_out=2_700), "--tree", A).stdout.strip()
    for thin in ({"street_events": 0, "dining_out": 2_700}, {"street_events": 26_900, "dining_out": 300}):
        time.sleep(1.1)
        r = run("save", made(**thin), "--tree", A)
        assert r.returncode != 0 and "Not kept" in r.stderr and "last time" in r.stderr
        assert run("pick", "--tree", A).stdout == f"file={good}\nready=true\n"
    # A person who knows why can say so, and a source that is new or a little smaller is fine.
    assert run("save", made(street_events=26_900, dining_out=300), "--tree", A, "--anyway").returncode == 0
    time.sleep(1.1)
    assert run("save", made(street_events=26_000, dining_out=310, schools=5), "--tree", A).returncode == 0


@pytest.mark.parametrize("flow, job", [("v2-deploy.yml", "plan"), ("v2-site-a11y.yml", "whats-changed")])
def test_the_workflow_stops_when_it_cannot_pick_the_data(env, tmp_path, flow, job):
    """`pick | tee` used to hide it: the run looked fine and nothing was published."""
    [(_, command)] = [s for s in steps(flow, job) if s[1] and "data_store.py pick" in s[1][-1]]
    env |= {"GITHUB_OUTPUT": str(tmp_path / "out"), "WANT": ""}
    assert subprocess.run(command, cwd=REPO, env=env, capture_output=True).returncode == 0
    assert subprocess.run(command, cwd=REPO, env={**env, "FAKE_DOWN": "1"}, capture_output=True).returncode != 0
    if flow == "v2-deploy.yml":
        assert subprocess.run(command, cwd=REPO, env={**env, "WANT": "a-typo.tar.gz"}, capture_output=True).returncode != 0


def test_every_workflow_stops_when_a_step_before_a_pipe_fails():
    for p in (REPO / ".github/workflows").glob("*.yml"):
        assert "\ndefaults:\n  run:\n    shell: bash\n" in p.read_text(), p.name


THEN = ["list.json", "points.geojson", "points-311.geojson"]  # release 1.0 and 1.1
NOW = ["dots.json", "c311.json", "past.json", *(f"list-{x}.json" for x in ("past", "cannabis", "dining", "events", "c311", "health", "sw"))]


def small_site(root: Path, own: list[str]):
    """A whole site in small: 71 districts, two addresses, and a front page with a script that loads another and a data file."""
    slugs = [f"d{i}" for i in range(71)]
    files = {"index.html": '<script src="./_app/a.js"></script><a href="./d3">3</a><a href="https://beta.nyc/">us</a>',
             "_app/version.json": "{}", "_app/a.js": 'import"./b.js";load("shapes.json")', "_app/b.js": "1", "shapes.json": "{}",
             "data/manifest.json": json.dumps({"districts": dict.fromkeys(slugs, {}), "addresses": 2}),
             "404.html": "x", "data/lookup/index.json": "{}", **{f"data/lookup/bins-{b}.json": "{}" for b in range(1, 6)},
             "data/address/1.json": "{}", "data/address/2.json": "{}", "data/address/index.json": "{}"}
    for d in slugs:
        files |= {f"{d}/{f}": "x" for f in ("index.html", "__data.json", "map/index.html", "map/__data.json", *own)}
        files |= {f"data/{d}/schools-worship.geojson": "{}", f"data/lookup/outline-{d}.json": "{}", f"data/lookup/points-{d}.json": "{}"}
    for f, text in files.items():
        (root / f).parent.mkdir(parents=True, exist_ok=True)
        (root / f).write_text(text)


def put_back(env, release: Path, there: Path) -> list[str]:
    """Run the steps before the deploy is off, as GitHub would. The steps that went well."""
    (there / "scripts").symlink_to(REPO / "scripts")  # actions/checkout
    done = []
    for name, command in steps("put-back.yml", "turn-off"):
        if command and subprocess.run(command, cwd=there, env={**env, "VERSION": "release-1.0", "GH_REPO": "x/y"}, capture_output=True).returncode:
            break
        done.append(name)
    return done


@pytest.mark.parametrize("site", ["whole", "whole, of an older release", "damaged", "half", "empty", "missing", "only the front page and the manifest",
                                  "no _app", "no d7/index.html", "no d7/map/index.html", "no d7/list-past.json", "no list-past.json anywhere", "no data/lookup/outline-d7.json",
                                  "no d7", "no _app/b.js", "no shapes.json", "no data/address/2.json",
                                  "no 404.html", "no data/lookup/bins-3.json", "no dots.json anywhere, with the old names there"])
def test_put_back_turns_the_deploy_off_only_with_a_whole_site_in_hand(env, tmp_path, site):
    release, there, s = tmp_path / "release", tmp_path / "there", tmp_path / "s"
    for d in (release, there, s):
        d.mkdir()
    if site != "empty":
        small_site(s, THEN if "older" in site else NOW + THEN if "old names" in site else NOW)
    if site.startswith("only"):
        for x in s.iterdir():
            if x.name not in ("index.html", "data"):
                shutil.rmtree(x) if x.is_dir() else x.unlink()
        for x in (s / "data").iterdir():
            if x.is_dir():
                shutil.rmtree(x)
    elif "anywhere" in site:
        for x in s.glob(f"*/{site.split()[1]}"):
            x.unlink()
    elif site.startswith("no "):
        gone = s / site[3:]
        shutil.rmtree(gone) if gone.is_dir() else gone.unlink()
    with tarfile.open(release / "site.tar.gz", "w:gz") as t:
        t.add(s, ".")
    whole = (release / "site.tar.gz").read_bytes()
    if site == "missing":
        (release / "site.tar.gz").unlink()
    elif site == "half":
        (release / "site.tar.gz").write_bytes(whole[:len(whole) // 2])
    elif site == "damaged":  # it still opens, but it is not what was saved
        (release / "SHA256.txt").write_text(f"{'0' * 64}  site.tar.gz\n")
    done = put_back(env, release, there)
    off = "workflow disable v2-deploy.yml" in (tmp_path / "asked").read_text()
    assert off == site.startswith("whole")
    if off:
        assert done[-2].startswith("actions/upload-pages-artifact") and done[-1] == "Turn off the build workflow"
    # Then it waits its turn and publishes that same copy.
    assert [n.split("@")[0] for n, _ in steps("put-back.yml", "put-back")][0] in ("deploy", "actions/deploy-pages")


@pytest.mark.skipif(not os.environ.get("SAVED_SITES"), reason="set SAVED_SITES to the saved site.tar.gz files, with : between them")
@pytest.mark.parametrize("saved", os.environ.get("SAVED_SITES", "").split(":"))
def test_put_back_takes_the_sites_that_were_really_saved(env, tmp_path, saved):
    for d in ("release", "there"):
        (tmp_path / d).mkdir()
    (tmp_path / "release/site.tar.gz").symlink_to(saved)
    assert put_back(env, tmp_path / "release", tmp_path / "there")[-1] == "Turn off the build workflow"
