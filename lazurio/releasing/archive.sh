#!/usr/bin/env bash
# Builds the archive an Environment installs, and tries it the way an Environment runs it.
# Usage: lazurio/releasing/archive.sh <X.Y.Z-lazurio.N> <folder for it>
# It is upstream's own npm package (scripts/build-npm-package.mjs) packed from this source: package/ with cli.js, dist-server/, dist/, skills/
# and package.json, for Node 24 or newer on Linux x64. Nothing is installed on an Environment, so the packages npm would fetch for it are in
# node_modules/ as upstream's own app carries them (scripts/prepare-duckdb.mjs): the versions of the lockfile, each whole with its licence, and
# none of the Claude programs, since a bot runs the person's own. Ours in it: the version, and the licences of what we bundle. lazurio-ci.yml builds
# one for every pull request, lazurio-release.yml the one that is published, byte for byte.
set -euo pipefail
version=${1:?version X.Y.Z-lazurio.N}; out=${2:?folder}
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+-lazurio\.[0-9]+$ ]] || { echo "archive: the version must be X.Y.Z-lazurio.N, not $version" >&2; exit 2; }
cd "$(git rev-parse --show-toplevel)"
[ "$(node -p 'process.versions.node.split(".")[0] >= 24')" = true ] || { echo "archive: Node 24 or newer is needed, this is $(node --version)" >&2; exit 2; }
git diff --quiet -- package.json || { echo "archive: package.json is changed already" >&2; exit 2; }
mkdir -p "$out"; out=$(cd "$out" && pwd); asset=lazurio-bots-$version-linux-x64.tar.gz; work=$(mktemp -d)
finish() {
  local status=$?
  git checkout -q -- package.json
  # An installed Podman the server asked about itself leaves a folder nobody may open.
  chmod -R u+rwX "$work" 2>/dev/null || true
  rm -rf "$work" || echo "archive: left behind: $work" >&2
  exit "$status"
}
trap finish EXIT
fail() { echo "archive: $*" >&2; exit 1; }

# The server and the page read their version from package.json, so it is set before anything is built, and put back after.
VERSION=$version node -e 'const fs = require("node:fs"), pkg = JSON.parse(fs.readFileSync("package.json", "utf8")); pkg.version = process.env.VERSION; fs.writeFileSync("package.json", JSON.stringify(pkg, null, 2) + "\n");'
pnpm build:server
# The build of the page needs 3.7 GB; Node allows itself less on a small runner.
NODE_OPTIONS="${NODE_OPTIONS:-} --max-old-space-size=6144" pnpm exec vite build
node scripts/build-npm-package.mjs
mkdir -p release/npm/LICENSES/lazurio-browser-contract
cp lazurio/browser-contract/LICENSE lazurio/browser-contract/NOTICE release/npm/LICENSES/lazurio-browser-contract/
cp LICENSING.md release/npm/LICENSES/
node -e 'const fs = require("node:fs"), path = "release/npm/package.json", pkg = JSON.parse(fs.readFileSync(path, "utf8")); pkg.files = [...new Set([...pkg.files, "LICENSES"])]; fs.writeFileSync(path, JSON.stringify(pkg, null, 2) + "\n");'
(cd release/npm && npm pack --silent --pack-destination "$work" > /dev/null)
packed=$work/openmausbot-$version.tgz; [ -f "$packed" ] || fail "npm pack made no $packed"

mkdir -p "$work"/run; tar -xzf "$packed" -C "$work/run"; pkg=$work/run/package
[ ! -e "$pkg/node_modules" ] || fail "npm packed node_modules"
node scripts/prepare-duckdb.mjs
cp -R dist-native/duckdb/linux-x64/node_modules "$pkg/node_modules"
# Starters that pnpm wrote for the folder they were built in; nothing here calls them, and the path in them differs on every computer.
find "$pkg/node_modules" -type d -name .bin -prune -exec rm -rf {} +
[ -z "$(find "$pkg" ! -type f ! -type d)" ] || fail "it contains a link or a special file, which an Environment refuses"
# Upstream's enterprise part may not be passed on (LICENSING.md), not even a stale build of it.
for layer in enterprise dist-server/enterprise; do [ ! -e "$pkg/$layer" ] || fail "it contains $layer"; done
for file in cli.js dist-server/index.js dist-server/openmausbot.js dist/index.html package.json LICENSE LICENSES/LICENSING.md LICENSES/lazurio-browser-contract/LICENSE LICENSES/lazurio-browser-contract/NOTICE; do [ -f "$pkg/$file" ] || fail "it has no $file"; done
[ "$(node -p 'require(process.argv[1]).version' "$pkg/package.json")" = "$version" ] || fail "its package.json has another version"
# Its own main bot, its own words, and no file missing once the sources are gone.
node --experimental-strip-types lazurio/check-built.mjs "$pkg/dist-server"

# The same bytes for the same source, whoever builds them.
tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner --mode='u=rwX,go=rX' -C "$work/run" -cf - package | gzip -n > "$work/$asset"
# Tried as it is unpacked on an Environment, in a folder of its own with nothing above it to find a package in.
rm -rf "$work/run"; mkdir "$work/run"; tar -xzf "$work/$asset" -C "$work/run"
node lazurio/releasing/check-archive.mjs "$pkg" "$version"
cp "$work/$asset" "$out/$asset"; (cd "$out" && sha256sum "$asset")
