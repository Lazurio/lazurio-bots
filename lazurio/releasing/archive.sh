#!/usr/bin/env bash
# Builds the archive an Environment installs, and tries it the way an Environment runs it.
# Usage: lazurio/releasing/archive.sh <X.Y.Z-lazurio.N> <folder for it>
# It is upstream's own npm package (scripts/build-npm-package.mjs) packed from this source: package/ with cli.js, dist-server/, dist/, skills/
# and package.json, no node_modules, for Node 24 or newer. Ours in it: the version, and the licences of what we bundle. lazurio-ci.yml builds
# one for every pull request, lazurio-release.yml the one that is published, byte for byte.
set -euo pipefail
version=${1:?version X.Y.Z-lazurio.N}; out=${2:?folder}
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+-lazurio\.[0-9]+$ ]] || { echo "archive: the version must be X.Y.Z-lazurio.N, not $version" >&2; exit 2; }
cd "$(git rev-parse --show-toplevel)"
[ "$(node -p 'process.versions.node.split(".")[0] >= 24')" = true ] || { echo "archive: Node 24 or newer is needed, this is $(node --version)" >&2; exit 2; }
git diff --quiet -- package.json || { echo "archive: package.json is changed already" >&2; exit 2; }
mkdir -p "$out"; out=$(cd "$out" && pwd); asset=lazurio-bots-$version-linux-x64.tar.gz; work=$(mktemp -d); server=
finish() {
  local status=$?
  git checkout -q -- package.json
  if [ -n "$server" ]; then kill "$server" 2>/dev/null || true; wait "$server" 2>/dev/null || true; fi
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

mkdir -p "$work"/{run,home,data,folder}; tar -xzf "$packed" -C "$work/run"; pkg=$work/run/package
[ ! -e "$pkg/node_modules" ] || fail "it contains node_modules"
# Upstream's enterprise part may not be passed on (LICENSING.md), not even a stale build of it.
for layer in enterprise dist-server/enterprise; do [ ! -e "$pkg/$layer" ] || fail "it contains $layer"; done
for file in cli.js dist-server/index.js dist-server/openmausbot.js dist/index.html package.json LICENSE LICENSES/LICENSING.md LICENSES/lazurio-browser-contract/LICENSE LICENSES/lazurio-browser-contract/NOTICE; do [ -f "$pkg/$file" ] || fail "it has no $file"; done
[ "$(node -p 'require(process.argv[1]).version' "$pkg/package.json")" = "$version" ] || fail "its package.json has another version"
# Its own main bot, its own words, and no file missing once the sources are gone.
node --experimental-strip-types lazurio/check-built.mjs "$pkg/dist-server"

port=$(node -e 'const s = require("node:net").createServer().listen(0, "127.0.0.1", () => { console.log(s.address().port); s.close(); })')
echo '{"language":"cs"}' > "$work/data/config.json"
env -i PATH="$PATH" HOME="$work/home" TMPDIR="$work" OMB_WEBHOOK_PORT=$((port + 1)) OMB_DEFAULT_BOT_CWD="$work/folder" node "$pkg/cli.js" serve --no-pair --port "$port" --data-dir "$work/data" > "$work/log" 2>&1 & server=$!
for _ in $(seq 120); do curl -sf "http://127.0.0.1:$port/api/health" > /dev/null && break; kill -0 "$server" 2>/dev/null || break; sleep 0.5; done
BASE=http://127.0.0.1:$port VERSION=$version FOLDER=$work/folder node --input-type=module -e '
  const { BASE, VERSION, FOLDER } = process.env, ask = async (path) => (await fetch(BASE + path)).json(), wrong = [];
  const told = (await ask("/.well-known/openmausbot/environment")).version, { edition } = await ask("/api/edition"), { bots } = await ask("/api/bots"), main = bots.find((bot) => bot.defaultBot);
  if (told !== VERSION) wrong.push(`the server says it is ${told}`);
  if (edition !== "oss") wrong.push(`it is the ${edition} edition`);
  if ((await ask("/api/lazurio/work")).contract !== 1) wrong.push("it takes no work from the intake");
  if (!main) wrong.push("it has no main bot");
  const made = await (await fetch(`${BASE}/api/bots`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Ada" }) })).json();
  for (const bot of [main, made.bot]) if (bot && bot.cwd !== FOLDER) wrong.push(`${bot.name} starts in ${bot.cwd ?? "a folder of its own"}, not in the one set for all`);
  const page = await fetch(BASE).then((res) => res.text());
  if (!page.includes("<div id=\"root\"")) wrong.push("it serves no page");
  for (const one of wrong) console.error(`archive: ${one}`);
  process.exit(wrong.length ? 1 : 0);
' || { tail -40 "$work/log" >&2; fail "the packed server does not work as it has to"; }
kill "$server"; wait "$server" 2>/dev/null || true; server=
cp "$packed" "$out/$asset"; (cd "$out" && sha256sum "$asset")
