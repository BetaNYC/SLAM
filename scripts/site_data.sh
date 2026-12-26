#!/usr/bin/env bash
# Put the pipeline's data in site/static/data, for a site build in GitHub Actions (site-build.yml).
#   scripts/site_data.sh [file on the data release]
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -n "${1:-}" ]; then
  python3 scripts/data_store.py get "$1" site/static
  exit
fi
# The release is empty until v2-data.yml has run once on v2 (#170). Until then: what the last deploy was built from.
echo "::notice::No data on the data release yet; using the last deploy's"
tmp=$(mktemp -d)
mkdir -p site/static
run=$(gh run list --workflow v2-deploy.yml --branch v2 --status success --limit 1 --json databaseId --jq '.[0].databaseId')
if gh run download "$run" --name slam-data --dir "$tmp"; then
  tar -xzf "$tmp/data.tar.gz" -C site/static
else # a run from before #170: its site still holds all of the data
  gh run download "$run" --name github-pages --dir "$tmp"
  tar -xf "$tmp/artifact.tar" -C site/static ./data
fi
