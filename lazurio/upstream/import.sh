#!/usr/bin/env bash
# Imports one upstream release onto the branch "upstream": the release's own tree without the paths in excluded.txt.
# Usage: lazurio/upstream/import.sh v0.1.226
# The result depends only on the release and excluded.txt, so anyone can repeat it and compare the tree.
set -euo pipefail
tag=${1:?release tag, for example v0.1.226}
[[ $tag =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "not a stable release tag: $tag" >&2; exit 2; }
url=${UPSTREAM_URL:-https://github.com/milind-soni/OpenMausBot.git}
here=$(cd "$(dirname "$0")" && pwd)
excluded=${EXCLUDED_FILE:-$here/excluded.txt}
branch=upstream

git fetch --quiet --depth 1 --no-tags "$url" "refs/tags/$tag"
commit=$(git rev-parse 'FETCH_HEAD^{commit}')
source_tree=$(git rev-parse "$commit^{tree}")
date=$(git show -s --format=%cI "$commit")

index=$(mktemp -u); trap 'rm -f "$index"' EXIT
export GIT_INDEX_FILE=$index
git read-tree "$commit"
while IFS= read -r path; do
  [[ -z $path || $path == \#* ]] && continue
  # A path that is gone upstream needs a decision, not a silent pass.
  [[ -n $(git ls-files -- "$path") ]] || { echo "excluded path is not in $tag: $path" >&2; exit 3; }
  git rm -r --quiet --cached -- "$path"
done < "$excluded"
tree=$(git write-tree)
unset GIT_INDEX_FILE

parent=()
if git rev-parse --quiet --verify "refs/heads/$branch" >/dev/null; then
  if [[ $(git show -s --format=%B "$branch" | sed -n 's/^Upstream-Commit: //p') == "$commit" ]]; then
    echo "$tag is already imported"; exit 0
  fi
  parent=(-p "$branch")
fi
new=$(printf 'Import OpenMausBot %s\n\nUpstream-Tag: %s\nUpstream-Commit: %s\nUpstream-Tree: %s\nUpstream-Date: %s\nImported-Tree: %s\n' \
  "$tag" "$tag" "$commit" "$source_tree" "$date" "$tree" | git commit-tree "$tree" "${parent[@]}")
git update-ref "refs/heads/$branch" "$new"
printf '%s\n' "tag $tag" "commit $commit" "upstream tree $source_tree" "imported tree $tree" "import $new"
