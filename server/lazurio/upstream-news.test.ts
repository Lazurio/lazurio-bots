// lazurio/upstream/news.sh against a stand-in for gh: one open issue while upstream is ahead, and nothing of a release left out.
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { removeTempDir } from "../testing/cleanup.ts";

const ours = readFileSync("UPSTREAM.md", "utf8").match(/^\| (v[\d.]+) \|/gm)!.at(-1)!.replace(/[| ]/g, "");
const AHEAD = "v99.0.1", TITLE = `OpenMausBot ${AHEAD} is out, we are on ${ours}`, OLDER = `7 OpenMausBot v99.0.0 is out, we are on ${ours}`;
let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "lazurio-news-"));
  // Every writing call is one line: the words a shell would see, line ends as spaces.
  writeFileSync(join(dir, "gh"), `#!/bin/bash
case "$*" in
  *releases/latest*) echo "$LATEST 2027-01-05T10:00:00Z";;
  *releases/tags*) echo "$NOTES";;
  "issue list"*) [ "$OPEN" = fail ] && exit 1; echo "$OPEN";;
  *) [ -n "$BREAK" ] && [[ "$*" == "$BREAK"* ]] && exit 1; echo "gh $*" | tr '\\n' ' '; echo;;
esac
`);
  chmodSync(join(dir, "gh"), 0o755);
});
afterAll(() => removeTempDir(dir));

function news(env: { LATEST: string; OPEN?: string; NOTES?: string; BREAK?: string }) {
  const run = spawnSync("bash", ["lazurio/upstream/news.sh"], { encoding: "utf8", env: { OPEN: "", NOTES: "", BREAK: "", ...env, HOME: dir, GH_REPO: "x/y", PATH: dir + delimiter + process.env.PATH } });
  return { code: run.status, calls: run.stdout.split("\n").filter((line) => line.startsWith("gh ")) };
}

test.skipIf(process.platform === "win32")("opens one issue, renames it for a newer release and closes it when main has caught up", () => {
  const opened = news({ LATEST: AHEAD, NOTES: "New buttons. Thanks @somebody" });
  expect(opened.calls.at(-1)).toContain(`gh issue create --title ${TITLE} --label upstream-release`);
  expect(opened.calls.join()).not.toContain("@somebody");
  expect(opened.calls.at(-1)).toContain("do not speak of security");
  expect(news({ LATEST: AHEAD, OPEN: `7 ${TITLE}` }).calls).toEqual([]);
  expect(news({ LATEST: AHEAD, OPEN: OLDER }).calls.map((call) => call.split(" ").slice(0, 4).join(" "))).toEqual(["gh issue comment 7", "gh issue edit 7"]);
  expect(news({ LATEST: ours, OPEN: OLDER }).calls).toEqual([`gh issue close 7 --comment \`main\` stands on ${ours}. `]);
  expect(news({ LATEST: ours }).calls).toEqual([]);
});

test.skipIf(process.platform === "win32")("whatever fails on the way, the next run tells the whole of it again", () => {
  const security = { LATEST: AHEAD, OPEN: OLDER, NOTES: "Fixes a published security problem." };
  // The comment fails: the title is not changed, so the next run does not take it for done.
  expect(news({ ...security, BREAK: "issue comment" })).toEqual({ code: 1, calls: [] });
  const renamed = news({ ...security, BREAK: "issue edit" });
  expect([renamed.code, renamed.calls.length]).toEqual([1, 1]);
  const again = news(security);
  expect([again.code, again.calls.length]).toEqual([0, 2]);
  for (const call of again.calls) expect(call).toContain("speak of security or of data");
  // No list of issues: none is opened beside the one that may be there. A tag that is none: nothing is told.
  expect(news({ LATEST: AHEAD, OPEN: "fail" })).toEqual({ code: 1, calls: [] });
  expect(news({ LATEST: "v1;true" })).toEqual({ code: 1, calls: [] });
});
