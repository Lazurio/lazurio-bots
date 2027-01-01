#!/usr/bin/env bash
# Compares this tree with the release it was imported from. Upstream's files must be byte for byte upstream's, except the
# seams listed in seams.txt; everything else that differs must be a new file of Lazurio's own.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
base=${1:-$(git merge-base HEAD "$(git rev-parse --verify -q refs/heads/upstream || git rev-parse origin/upstream)")}
seams=lazurio/upstream/seams.txt
bad=0
fail() { echo "check-seams: $*" >&2; bad=1; }
while IFS=$'\t' read -r status path; do
  case "$status" in
    A) case "$path" in lazurio/*|*/lazurio/*|*/lazurio-*|.github/workflows/lazurio-*|.github/README.md|LAZURIO.md|UPSTREAM.md) ;; *) fail "$path is new and not in a Lazurio folder" ;; esac ;;
    M) allowed=$(awk -F'\t' -v p="$path" '$1 == p { print $2 }' "$seams")
       if [ -z "$allowed" ]; then fail "$path of upstream is changed and not in $seams"; continue; fi
       added=$(git diff --numstat "$base" -- "$path" | cut -f1)
       [ "$added" -le "$allowed" ] || fail "$path has $added changed lines, $seams allows $allowed" ;;
    *) fail "$path: $status is not allowed (upstream's files are neither removed nor renamed)" ;;
  esac
done < <(git diff --no-renames --name-status "$base")
while IFS=$'\t' read -r path _; do
  case "$path" in '#'*|'') continue ;; esac
  git diff --quiet "$base" -- "$path" && fail "$path is in $seams but has no seam: upstream or a merge took it away"
done < "$seams"
while read -r path; do
  case "$path" in '#'*|'') continue ;; esac
  [ -z "$(git ls-files -- "$path" | grep -v '^\.github/workflows/lazurio-' || true)" ] || fail "$path must not be here"
  [ -z "$(git log --format=%H -1 HEAD -- "$path" ':!.github/workflows/lazurio-*')" ] || fail "$path is in the history"
done < lazurio/upstream/excluded.txt
[ "$bad" = 0 ] && echo "seams: $(grep -vc '^#' "$seams") files of upstream changed, all listed"
exit "$bad"
