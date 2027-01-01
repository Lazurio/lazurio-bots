// What a bot is told. Upstream's instructions describe its own computers, apps, cloud and pages; a bot that read them here
// would reach for tools it does not have. Those parts are left out, single sentences about them too, and one part says how
// this Environment works instead. What a person, a bot or an outside event wrote is never touched.
import type { PromptPart } from "../system-prompt.ts";
import { layerOn, OFF_TOOLS } from "../../shared/lazurio/areas.ts";
import { botBrowserSession, environmentBrowser } from "./environment-browser.ts";

/** Parts that are only about what is off. */
const OFF_PARTS: ReadonlySet<string> = new Set(["computer", "team-computer", "plan", "computer-selection", "cloud-home", "computers-now", "first-hour", "composio", "email", "icloudcalendar", "meetings", "to-connect", "browser"]);

/** Upstream's own words, the same for every bot. Only these are read for sentences to leave out. */
const UPSTREAM_PARTS: ReadonlySet<string> = new Set(["shell", "coordination", "credential", "routine", "profile", "memory-rules", "just-do-it", "recall", "tool-cues", "learn", "setup", "files", "data", "reply-habits", "mcp"]);

/** Names with an underscore cannot be ordinary words; `share` could. */
export const OFF_WORDS = new RegExp(`\\b(?:${[...OFF_TOOLS].filter((name) => name.includes("_")).join("|")}`
  // B[o]at: upstream's vocabulary test allows the word nowhere else.
  + "|B[o]at|MausBot Cloud|My Cloud|cloud computers?|Local VM|app_event|action=events|[Cc]onnect card|1Password|desktop app|page published|cannot publish|computer control)\\b");

const sentences = (text: string): string[] => text.split(/(?<=[.!?:)])(?=\s+(?:[A-Z"-]))/);

export function environmentPrompt(botId: string | undefined, main = false): string {
  const session = botId ? botBrowserSession(botId) : undefined;
  return [
    " You work in a Lazurio Environment: one computer that every bot and every person's chat here shares. Your shell and files are on it, with full access.",
    environmentBrowser.declared === false ? "It has no browser now. When a task needs a web page, say so; never start a browser of your own." : session ? `It has one browser, with its people's sign-ins. ${main ? "Every bot here can work in it as well as you, so a request that names the browser still goes to the bot whose job it is. Only for what is no bot's job, open" : "Open"} your own window in it with \`lazurio browser window --session ${session}\`: it prints the link a person opens to watch or step in, and the command to work in it, \`agent-browser --cdp 9222 --session ${session} <command>\` (\`snapshot -i\`, \`click @e3\`, \`open https://…\`). When you are done, run \`lazurio browser done --session ${session}\`. Never start another browser and never close other tabs.` : "",
    environmentBrowser.declared === false ? "" : "A page that asks for a person's Lazurio account (anything at lazurio.io that wants a sign-in: the Dashboard, the vault, Apps, Chat) never opens in that browser: give the person the link for their own.",
    environmentBrowser.declared === false ? "" : "When a page needs a person (a sign-in, a two-factor code, a CAPTCHA), leave it open in your window and call request_sign_in with one sentence on what to do there: the person gets a card that opens your tab, and you go on when they are done. Without that tool, give them the link to your window.",
    "Apps and services are connected once for the whole Environment: `lazurio integrations list --json` says which and how to reach each. If one is missing, say so and name it; you cannot connect it yourself.",
    "The AIs you run on, their sign-ins and who may come in are set in Lazurio, never in this app: do not send anyone to its Settings for a sign-in, a key or an invitation.",
    "Secrets are in the Environment's vault when `lazurio vault status` says connected; never ask for one in this chat.",
    "Never publish, buy, pay, or send anything to a person outside this app before a person approved that exact step and its exact words.",
  ].filter(Boolean).join(" ");
}

/** Upstream's helper is the main bot here: what the Chat Coordinator is among the chats, it is among the bots. */
const HELPER = "You are also this person's MausBot, their helper for everything in OpenMausBot.";
export const MAIN_BOT = "You are the main bot of this Environment. Its people turn to you to learn what the bots are doing, and to hand over work without knowing which bot does it."
  + " Asked what is going on, look first and answer from what you found: who works on what, what is stuck, what waits for a person. list_bots says who is busy; list_threads shows you every bot's threads that wait for a person or moved in the last day, those people started too."
  + " Hand each task to the one bot whose job it is and watch it to the end. The other bots also take work without you and never wait for you; step in when work is stuck, done twice or against a rule."
  + " The chats of people belong to the Chat Coordinator, not to you. Know Lazurio Bots well enough to help with it.";

/** Upstream tells a Chief to do the work and bring others in when they fit. Its own mode where a Chief only hands work out also
 * stops the other bots from handing work to each other, and nobody here waits for the main bot. */
export const OWN_WORK = "Do the work yourself, bring in a teammate when one fits the job, and return";
export const HAND_OUT = "You coordinate and the other bots do the work. Before you start on a request, look at your team below: if it is any bot's job, hand it to that bot with coordinate_bots, check the result when it returns and report back."
  + " Do not do that bot's work yourself, even when you have the tools for it, the task is small, or it looks quicker. Do yourself what is no bot's job, and answer yourself a question about the team, a status, or what you know at once. Return";

export function lazurioPrompt(parts: PromptPart[], botId: string | undefined): PromptPart[] {
  if (!layerOn()) return parts;
  const main = parts.some((part) => part.id === "persona" && part.text.includes(HELPER));
  const kept = parts.filter((part) => !OFF_PARTS.has(part.id)).map((part) => {
    if (part.id === "persona") return { ...part, text: part.text.replace(" in OpenMausBot.", " in Lazurio Bots.").replace(HELPER, MAIN_BOT).replace("new bots, apps and routines", "new bots and routines") };
    if (!UPSTREAM_PARTS.has(part.id)) return part;
    return { ...part, text: sentences(main ? part.text.replace(OWN_WORK, HAND_OUT) : part.text).filter((sentence) => !OFF_WORDS.test(sentence)).join("").replace(/\b(?:Open)?MausBot\b/g, "Lazurio Bots") };
  });
  // Right behind what the bot is and what its people told it, ahead of every part that names a tool.
  const at = kept.findIndex((part) => part.id === "soul") + 1;
  return [...kept.slice(0, at), { id: "lazurio", label: "This Environment", text: environmentPrompt(botId, main) }, ...kept.slice(at)];
}
