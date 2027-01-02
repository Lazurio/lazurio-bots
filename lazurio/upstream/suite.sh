#!/usr/bin/env bash
# Upstream's own suite with Lazurio's layer off: does upstream's code still work with our seams in it?
# Usage: lazurio/upstream/suite.sh <shard>/<shards> | all/<shards> | <test files…>
# all/<shards> runs every shard at once on this machine: upstream runs its files one after another, which takes hours.
# Switches shared/lazurio/on.ts off for the run and back on after it, so run it in a checkout nobody works in.
# Passes when nothing fails that known-failures.txt does not explain; a test in that list that passes again is reported too. What failed
# once and passes when its file runs again by itself is told as unsteady.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
switch=shared/lazurio/on.ts reports=$(mktemp -d)
git diff --quiet -- "$switch" || { echo "suite: $switch is changed already" >&2; exit 2; }
trap 'git checkout -q -- "$switch"; rm -rf "$reports"' EXIT
sed -i 's/^export const LAYER = true;$/export const LAYER = false;/' "$switch"
grep -q "LAYER = false" "$switch" || { echo "suite: the switch in $switch was not found" >&2; exit 2; }
# Upstream's test of its cloud's edge looks for Caddy on the PATH, then starts it with a shorter one. By its full path it runs anywhere.
if [ -z "${OMB_CADDY_BIN:-}" ] && caddy=$(command -v caddy); then export OMB_CADDY_BIN=$caddy; fi
# Our own tests expect the layer on; lazurio-ci.yml runs them.
run() { npx vitest run "${@:2}" --exclude "**/lazurio/**" --exclude "**/lazurio-pages.test.ts" --reporter=default --reporter=json --outputFile.json="$reports/$1.json" || true; }
case ${1:?a shard such as 1/8, all/8, or test files} in
  all/[0-9]*) shards=${1#all/}; for n in $(seq "$shards"); do run "$n" --shard="$n/$shards" & done; wait ;;
  [0-9]*/[0-9]*) shards=1; run 1 --shard="$1" ;;
  *) shards=1; run 1 "$@" ;;
esac
# A shard that died left no report, and a missing part must not read as a pass.
[ "$(find "$reports" -name '*.json' | wc -l)" = "$shards" ] || { echo "suite: a shard left no report" >&2; exit 1; }
whole=("$reports"/*.json)
node lazurio/upstream/suite-verdict.mjs "${whole[@]}" --files "$reports/failed" && exit 0
# A few files again by themselves, each time only what still counts: more than a few is no unsteady test but something broken.
for again in 1 2 3; do
  mapfile -t failed < <(grep . "$reports/failed"); [ "${#failed[@]}" -ge 1 ] && [ "${#failed[@]}" -le 5 ] || exit 1
  echo "suite: again by themselves, $again of 3: ${failed[*]}"; mkdir -p "$reports/again"
  # Each in a run of its own, one after another: what one of them leaves must not help or harm the next.
  for n in "${!failed[@]}"; do run "again/$again-$n" "${failed[$n]}"; done
  node lazurio/upstream/suite-verdict.mjs "${whole[@]}" --again "$reports"/again/*.json --files "$reports/failed" && exit 0
done
exit 1
