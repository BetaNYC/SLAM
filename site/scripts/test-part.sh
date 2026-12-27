#!/usr/bin/env bash
# Run one part of the browser tests: every Nth one, dealt out like cards, so that the slow map tests, which stand next
# to each other, end up on different machines (Playwright's own --shard keeps neighbors together).
#   scripts/test-part.sh 3 16
set -euo pipefail
cd "$(dirname "$0")/.."
all=$(mktemp) mine=$(mktemp)
npx playwright test --list | grep '›' > "$all"
awk -v part="$1" -v parts="$2" 'NR % parts == part % parts' "$all" > "$mine"
test -s "$mine" # a part with nothing in it is a mistake, not a pass
echo "Part $1 of $2: $(wc -l < "$mine") of $(wc -l < "$all") tests"
npx playwright test --test-list "$mine"
