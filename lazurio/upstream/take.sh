#!/usr/bin/env bash
# Takes one upstream release: imports it, merges it, builds it and proves it. Usage: lazurio/upstream/take.sh v0.1.226
# Start on a clean branch made from main. Stops at the first thing that needs a person and says what; run it again after.
# Times of every step go to lazurio/upstream/takeovers/<tag>.tsv, so the three-hour limit is measured, not guessed.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
tag=${1:?release tag}
log=lazurio/upstream/takeovers/$tag.tsv; mkdir -p "$(dirname "$log")"
out=$(mktemp -d)
node() { command node --experimental-strip-types --no-warnings "$@"; }
note() { printf '%s\t%s\t%s\t%s\n' "$1" "$2" "$3" "${4:-}" >> "$log"; printf '%-10s %4ss  %s\n' "$1" "$3" "${4:-}"; }
step() { # step <name> <command…>: its time, and its output only when it fails
  local name=$1 from=$SECONDS at; shift; at=$(date -u +%FT%TZ)
  if "$@" >"$out/$name" 2>&1; then note "$name" "$at" $((SECONDS - from)) ok
  else note "$name" "$at" $((SECONDS - from)) failed; tail -60 "$out/$name" >&2; return 1; fi
}

if ! git merge-base --is-ancestor "$(git log -1 --format=%H --grep="^Upstream-Tag: $tag\$" upstream 2>/dev/null || echo none)" HEAD 2>/dev/null; then
  [ -z "$(git status --porcelain)" ] || { echo "take: commit or finish what is under way first" >&2; exit 2; }
  step import lazurio/upstream/import.sh "$tag"
  if ! step merge git merge --no-ff --no-edit -m "Take OpenMausBot $tag" upstream; then
    git diff --name-only --diff-filter=U | sed 's/^/conflict: /' >&2
    echo "take: settle the conflicts, commit the merge and run this again" >&2; exit 1
  fi
fi

# The imported release's row, once.
if ! grep -q "^| $tag |" UPSTREAM.md; then
  value() { git log -1 --format=%B upstream | sed -n "s/^$1: //p"; }
  row="| $tag | \`$(value Upstream-Commit)\` | \`$(value Upstream-Tree)\` | \`$(value Imported-Tree)\` |"
  awk -v row="$row" '/^\| v/ { last = NR } { line[NR] = $0 } END { for (i = 1; i <= NR; i++) { print line[i]; if (i == last) print row } }' UPSTREAM.md > "$out/UPSTREAM.md" && cp "$out/UPSTREAM.md" UPSTREAM.md
fi

pn() { npx --yes "$(sed -n 's/.*"packageManager": "\(pnpm@[0-9.]*\).*/\1/p' package.json)" "$@"; }
step install env CI=true npx --yes "$(sed -n 's/.*"packageManager": "\(pnpm@[0-9.]*\).*/\1/p' package.json)" install --frozen-lockfile --prefer-offline
step seams lazurio/upstream/check-seams.sh upstream
failed=0; pids=()
together() { step "$@" & pids+=($!); }
together surface node lazurio/upstream/surface.mjs --check
together server npx tsc -p tsconfig.server.json --noEmit
together ui npx tsc -p tsconfig.json --noEmit
together lint npx oxlint --deny-warnings .
together layers node scripts/check-layer-imports.mjs
together build npx vite build --outDir "$out/dist" --emptyOutDir
together package pn build:server
together ours npx vitest run src/lazurio shared/lazurio server/lazurio src/components/settings/lazurio-pages.test.ts scripts/testing/*ratchet*.test.ts server/app-settings/places.test.ts server/windows-hide.test.ts scripts/testing/source-coverage-map.test.ts scripts/testing/phone-route-coverage.test.ts src/components/lazy-screens.test.ts --passWithNoTests
together off node lazurio/check-off.mjs
for pid in "${pids[@]}"; do wait "$pid" || failed=1; done
[ "$failed" = 0 ] || { echo "take: settle what failed above and run this again" >&2; exit 1; }
# By itself: times of a busy computer are worthless.
step history node lazurio/check-long-history.mjs
# What people will read in English until somebody translates it. It holds nothing up.
node lazurio/upstream/czech.mjs upstream^ | tee "$out/czech" | tail -1
cp "$out/czech" "lazurio/upstream/takeovers/$tag.czech.txt" && echo "take: the texts are in lazurio/upstream/takeovers/$tag.czech.txt; translate them and delete that file"
echo "take: $tag is merged and proven here. Upstream's own suite runs in CI (lazurio-ci.yml)."
