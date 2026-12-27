#!/usr/bin/env python3
"""Is this folder the whole built site (#170)? It stops with what is missing, or says that nothing is.

    whole_site.py DIR

A saved version is checked with it before it is put back (.github/workflows/put-back.yml), and so is every new build
(site-build.yml), so that a version saved later passes too. It reads the sites of release 1.0 and 1.1 as well.
Standard library only.
"""
import json
import re
import sys
from collections import Counter
from pathlib import Path

#: New York's 59 community districts and its 12 Joint Interest Areas.
DISTRICTS = 71
#: One of each: the redirect for old address links, and the search's files, whose names a script puts together.
ONCE = ("index.html", "404.html", "data/manifest.json", "_app/version.json", "data/lookup/index.json", *(f"data/lookup/bins-{b}.json" for b in range(1, 6)))
PAGES = {"index.html", "__data.json", "map/index.html", "map/__data.json"}
#: What a district's pages load: today's files, or those of release 1.0 and 1.1 (2.0 starts with both, #175).
NOW = {"dots.json", "c311.json", "past.json", *(f"list-{x}.json" for x in ("past", "cannabis", "dining", "events", "c311", "health", "sw"))}
THEN = {"list.json", "points.geojson", "points-311.geojson"}
BOTH = {"schools-worship.geojson", "outline", "points"}
#: What a page or a script names: a link, a file next to it, or a data file from the top of the site.
NAMED = re.compile(r"""(?:src|href)="([^"#?{]+)|["'`](\.{1,2}/[\w./-]+\.(?:m?js|css|json|svg|png|woff2?))["'`]|["'`](\w[\w/-]*\.(?:geo)?json)["'`]""")


def named_but_missing(root: Path) -> set[str]:
    """Every file of the site that its pages and scripts name, and that is not here."""
    out = set()
    for f in [*root.rglob("*.html"), *root.glob("_app/**/*.js"), *root.glob("_app/**/*.mjs")]:
        for link, beside, data in set(NAMED.findall(f.read_text(errors="replace"))):
            to = link or beside
            if re.match(r"[a-z+]+:|//", to):
                continue  # another site
            at = root / (data or to.lstrip("/")) if data or to.startswith("/") else f.parent / to
            if not (at.is_file() or (at / "index.html").is_file()):
                out.add(f"{data or to} (named in {f.relative_to(root)})")
    return out


def files_of(root: Path, d: str) -> set[str]:
    """What a district has, wherever that release kept it. Empty files do not count."""
    here = {str(p.relative_to(top)) for top in (root / d, root / "data" / d) for p in top.rglob("*") if p.is_file() and p.stat().st_size}
    return here | {k for k in ("outline", "points") if (root / f"data/lookup/{k}-{d}.json").is_file()}


def missing(root: Path) -> list[str]:
    for f in ONCE:
        if not (root / f).is_file() or not (root / f).stat().st_size:
            return [f]
    manifest = json.loads((root / "data/manifest.json").read_text())
    districts, addresses = manifest.get("districts", {}), manifest.get("addresses", 0)
    out = [] if len(districts) == DISTRICTS else [f"districts: {len(districts)} of {DISTRICTS}"]
    has = {d: files_of(root, d) for d in districts}
    usual = {f for f, n in Counter(f for s in has.values() for f in s).items() if n > len(has) / 2}
    for d, files in has.items():
        out += [f"{d}/{f}" for f in sorted((PAGES | BOTH | usual | (NOW if NOW & usual else THEN)) - files)]
    n = sum(p.name != "index.json" for p in root.glob("data/address/*.json"))
    if not addresses or n < addresses:
        out.append(f"address files: {n:,} of {addresses:,}")
    return out + sorted(named_but_missing(root))


if __name__ == "__main__":
    if gone := missing(Path(sys.argv[1])):
        sys.exit(f"Not a whole site. Missing: {'; '.join(gone[:20])}{f'; and {len(gone) - 20} more' if len(gone) > 20 else ''}")
    print("The site is whole.")
