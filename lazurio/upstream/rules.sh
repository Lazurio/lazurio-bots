#!/usr/bin/env bash
# Upstream's tests that read every source file of the repository, so a file of ours can break them while nothing of upstream's changed.
# They hold with our layer on and take under a minute, so lazurio-ci.yml runs them for every pull request; the rest of upstream's suite
# runs after a merge. A test of this kind that needs the layer off, or cannot pass here (known-failures.txt), is not in the list.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
rules=(
  scripts/packaged-native-modules.test.mjs
  scripts/testing/analytics-docs.test.ts
  scripts/testing/comment-history.test.ts
  scripts/testing/file-size-ratchet.test.ts
  scripts/testing/index-route-ratchet.test.ts
  scripts/testing/layer-import-ratchet.test.ts
  scripts/testing/lazy-server-modules.test.ts
  scripts/testing/modelgo-links.test.ts
  scripts/testing/no-bitwarden-dependency.test.ts
  scripts/testing/no-shell-spawn.test.ts
  scripts/testing/sibling-selector-cost.test.ts
  scripts/testing/source-coverage-map.test.ts
  scripts/testing/store-read-ratchet.test.ts
  scripts/testing/tighten-ratchets.test.ts
  server/app-settings/places.test.ts
  server/bot-api-fence.test.ts
  server/bot-box/env.test.ts
  server/browser/cdp/connection.test.ts
  server/cloud-clock-signing.test.ts
  server/desktop-computer.test.ts
  server/engine-memory.test.ts
  server/host/github-sign-in-cards.test.ts
  server/host/outside-fence.test.ts
  server/parent-port.test.ts
  server/registry-folder.test.ts
  server/routine-list.test.ts
  server/runtime-coordinator-reads.test.ts
  server/runtime/capabilities.test.ts
  server/testing/fakes-self-contained.test.ts
  server/windows-hide.test.ts
  shared/failed-turn.test.ts
  shared/mcp-bot-access.test.ts
  src/components/Select.guard.test.ts
  src/components/SidebarTiles.test.ts
  src/components/provider-marks.test.ts
  src/components/rail-safe-fixed.test.ts
  src/components/touch-actions.test.ts
  src/components/type-scale.test.ts
  src/components/widget/WidgetMessage.test.ts
  src/lib/color-utilities.test.ts
  src/lib/copy-text.guard.test.ts
  src/lib/faded-text.test.ts
  src/lib/field-focus.test.ts
  src/lib/page-wide-has.test.ts
  src/lib/random-uuid.test.ts
  src/lib/relay-server-callers.test.ts
  src/lib/theme/hooks.test.ts
  src/locales/data-keys.test.ts
  src/locales/sent-keys.test.ts
  src/locales/server-lines.test.ts
  src/locales/settings-words.test.ts
  src/locales/vocabulary.test.ts
  src/text-selection.dom.test.ts
)
# After upstream renamed or removed one: a name that matches nothing would pass unseen.
for rule in "${rules[@]}"; do [ -f "$rule" ] || { echo "rules: $rule is gone; see what took its place" >&2; exit 1; }; done
exec npx vitest run "${rules[@]}"
