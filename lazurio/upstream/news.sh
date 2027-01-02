#!/usr/bin/env bash
# Keeps one open issue while upstream has a stable release that main does not stand on. Run by lazurio-upstream.yml every hour.
# Usage: lazurio/upstream/news.sh [--dry-run], with GH_REPO and a GH_TOKEN that may write issues.
# Upstream's own words never go into the issue: they name people, and GitHub would call each of them here.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
upstream=milind-soni/OpenMausBot
label=upstream-release
dry=${1:-}
say() { if [ "$dry" = --dry-run ]; then printf 'would: gh'; printf ' %q' "$@"; echo; else gh "$@"; fi; }

ours=$(sed -n 's/^| \(v[0-9.]*\) |.*/\1/p' UPSTREAM.md | tail -1)
# GitHub's "latest" is a stable release, never a draft or a pre-release.
found=$(gh api "repos/$upstream/releases/latest" --jq '[.tag_name, .published_at] | join(" ")')
read -r latest at <<< "$found"
for tag in "$ours" "$latest"; do
  [[ $tag =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "news: not a stable release tag: '$tag'" >&2; exit 1; }
done

# Only an issue this workflow opened itself: anybody may open one with the same words. An answer that fails stops here, or a second
# issue would be opened.
open=$(gh issue list --app github-actions --label "$label" --state open --limit 1 --json number,title --jq '.[0] | select(.) | "\(.number) \(.title)"')
read -r number title <<< "$open"

if [ "$(printf '%s\n' "$ours" "$latest" | sort -V | tail -1)" = "$ours" ]; then
  echo "news: main stands on $ours, upstream's latest is $latest"
  if [ -n "${number:-}" ]; then say issue close "$number" --comment "\`main\` stands on $ours."; fi
  exit 0
fi

now="OpenMausBot $latest is out, we are on $ours"
[ "${title:-}" != "$now" ] || { echo "news: #$number already says it"; exit 0; }
notes=$(gh api "repos/$upstream/releases/tags/$latest" --jq '.body // ""')
hint="Its notes do not speak of security or lost data."
if grep -qiE 'securit|vulnerab|advisor|CVE-|data loss|lost data|corrupt' <<< "$notes"; then
  hint="**Its notes speak of security or of data.** Read them today: such a release does not wait for the weekly one."
fi
text="Published $at: https://github.com/$upstream/releases/tag/$latest

$hint

Take it with \`lazurio/upstream/take.sh $latest\`, or leave it for the next one (\`UPSTREAM.md\`, \"Which release\"). This issue closes itself once \`main\` stands on upstream's latest release."
if [ -n "${number:-}" ]; then
  # The title says that it is done, so it comes last: what fails before it is told again in an hour, never left out.
  say issue comment "$number" --body "$text"
  say issue edit "$number" --title "$now" --body "$text"
else
  say label create "$label" --force --color 1D76DB --description "Upstream has a release we have not taken"
  say issue create --title "$now" --label "$label" --body "$text"
fi
