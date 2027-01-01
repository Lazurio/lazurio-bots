import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { INLINE_SHOW_HTML_DESCRIPTION } from "../drivers/agents-app-tools.ts";
import { availableTools } from "../drivers/agents-catalog.ts";
import { createPageChrome } from "../page-chrome.ts";
import { PAGE_CHECK } from "./page-check.ts";

test("a page check finds no Chrome and starts none, whatever is installed", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "lazurio-page-check-"));
  const started: unknown[] = [];
  const chrome = createPageChrome({ dataDir, resolve: async () => process.execPath, sweepAtStart: false, launch: async (options) => { started.push(options); throw new Error("started"); } });
  expect(await chrome.available()).toBe(false);
  await expect(chrome.draw(1_000, async () => 1)).rejects.toThrow("no Chrome");
  expect(started).toEqual([]);
  await chrome.close();
  rmSync(dataDir, { recursive: true, force: true });
});

test("a bot still shows pages in its reply and is not told about the check", () => {
  expect(INLINE_SHOW_HTML_DESCRIPTION).toContain(PAGE_CHECK);
  const tool = availableTools({ botId: "probe", inlinePages: true } as never).find(({ name }) => name === "show_html")!;
  expect(tool.description).not.toMatch(/\bcheck(?:_id)?\b/);
  expect(Object.keys((tool.inputSchema as { properties: object }).properties)).toEqual(expect.arrayContaining(["html", "jsx", "height"]));
  expect(JSON.stringify(tool.inputSchema)).not.toMatch(/"check|"width"/);
});
