// What a bot is told. Upstream's instructions describe its own computers, apps, cloud and pages; a bot that read them here
// would reach for tools it does not have. Those parts are left out, single sentences about them too, and one part says how
// this Environment works instead. What a person, a bot or an outside event wrote is never touched.
import { createHash } from "node:crypto";
import type { PromptPart } from "../system-prompt.ts";
import { layerOn, OFF_TOOLS } from "../../shared/lazurio/areas.ts";

/** Parts that are only about what is off. */
const OFF_PARTS: ReadonlySet<string> = new Set(["computer", "team-computer", "plan", "computer-selection", "cloud-home", "computers-now", "first-hour", "composio", "email", "icloudcalendar", "meetings", "to-connect", "browser"]);

/** Upstream's own words, the same for every bot. Only these are read for sentences to leave out. */
const UPSTREAM_PARTS: ReadonlySet<string> = new Set(["shell", "coordination", "credential", "routine", "profile", "memory-rules", "just-do-it", "recall", "tool-cues", "learn", "setup", "files", "data", "reply-habits", "mcp"]);

/** Names with an underscore cannot be ordinary words; `share` could. */
export const OFF_WORDS = new RegExp(`\\b(?:${[...OFF_TOOLS].filter((name) => name.includes("_")).join("|")}`
  + "|Boat|MausBot Cloud|My Cloud|cloud computers?|Local VM|app_event|action=events|[Cc]onnect card|1Password|desktop app|page published|cannot publish|computer control)\\b");

const sentences = (text: string): string[] => text.split(/(?<=[.!?:)])(?=\s+(?:[A-Z"-]))/);

/** A bot's session in the Environment browser: the Platform reserves `bot-` for it and allows 64 characters. */
export function botBrowserSession(botId: string): string {
  const safe = botId.replace(/[^A-Za-z0-9_-]/g, "-");
  if (safe === botId && safe.length <= 60) return `bot-${safe}`;
  return `bot-${safe.slice(0, 27)}-${createHash("sha256").update(botId).digest("hex").slice(0, 32)}`;
}

export function environmentPrompt(botId: string | undefined): string {
  const session = botId ? botBrowserSession(botId) : undefined;
  return [
    " You work in a Lazurio Environment: one computer that every bot and every person's chat here shares. Your shell and files are on it, with full access.",
    session ? `It has one browser, with its people's sign-ins. Open your own window in it with \`lazurio browser window --session ${session}\`: it prints the link a person opens to watch or step in, and the command to work in it, \`agent-browser --cdp 9222 --session ${session} <command>\` (\`snapshot -i\`, \`click @e3\`, \`open https://…\`). When you are done, run \`lazurio browser done --session ${session}\`. Never start another browser and never close other tabs.` : "",
    "When a page needs a person (a sign-in, a two-factor code, a CAPTCHA), stop, give them the link to your window and say in one line what to do there.",
    "Apps and services are connected once for the whole Environment: `lazurio integrations list --json` says which and how to reach each. If one is missing, say so and name it; you cannot connect it yourself.",
    "Secrets are in the Environment's vault when `lazurio vault status` says connected; never ask for one in this chat.",
    "Never publish, buy, pay, or send anything to a person outside this app before a person approved that exact step and its exact words.",
  ].filter(Boolean).join(" ");
}

export function lazurioPrompt(parts: PromptPart[], botId: string | undefined): PromptPart[] {
  if (!layerOn()) return parts;
  const kept = parts.filter((part) => !OFF_PARTS.has(part.id)).map((part) => {
    if (part.id === "persona") return { ...part, text: part.text.replace(" in OpenMausBot.", " in Lazurio Bots.") };
    if (!UPSTREAM_PARTS.has(part.id)) return part;
    return { ...part, text: sentences(part.text).filter((sentence) => !OFF_WORDS.test(sentence)).join("").replace(/\b(?:Open)?MausBot\b/g, "Lazurio Bots") };
  });
  // Right behind what the bot is and what its people told it, ahead of every part that names a tool.
  const at = kept.findIndex((part) => part.id === "soul") + 1;
  return [...kept.slice(0, at), { id: "lazurio", label: "This Environment", text: environmentPrompt(botId) }, ...kept.slice(at)];
}
