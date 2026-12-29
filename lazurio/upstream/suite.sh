#!/usr/bin/env bash
# Upstream's own suite with Lazurio's layer off: does upstream's code still work with our seams in it?
# Usage: lazurio/upstream/suite.sh <shard>/<shards> | <test files…>
# Switches shared/lazurio/on.ts off for the run and back on after it, so run it in a checkout nobody works in.
# Passes when nothing fails that known-failures.txt does not explain; a test in that list that passes again is reported too.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
switch=shared/lazurio/on.ts report=$(mktemp)
git diff --quiet -- "$switch" || { echo "suite: $switch is changed already" >&2; exit 2; }
trap 'git checkout -q -- "$switch"; rm -f "$report"' EXIT
sed -i 's/^export const LAYER = true;$/export const LAYER = false;/' "$switch"
grep -q "LAYER = false" "$switch" || { echo "suite: the switch in $switch was not found" >&2; exit 2; }
case ${1:?a shard such as 1/8, or test files} in [0-9]*/[0-9]*) set -- --shard="$1" ;; esac
npx vitest run "$@" --reporter=default --reporter=json --outputFile.json="$report" || true
node lazurio/upstream/suite-verdict.mjs "$report"
