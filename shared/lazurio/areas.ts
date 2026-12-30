// What of upstream does not belong in a Lazurio Environment. The Environment gives every bot one browser, one computer,
// its Integrations and its sign-ins, so upstream's own ones are switched off here and nowhere else.
// Upstream's code stays as it is: a new release merges without repairs in files that would import something removed.
// The server and the interface both read this list. Importing it does nothing.

import { LAYER } from "./on.ts";

export interface OffArea {
  id: string;
  why: string;
  /** Names on the bots' own tool server. */
  tools?: readonly string[];
  /** HTTP paths, whole segments. `*` stands for one segment; a longer path under the same prefix is off too. */
  routes?: readonly string[];
  /** Pages of Settings (src/components/settings/settings-pages.ts). */
  pages?: readonly string[];
  /** Parts of a page that stays: their data-settings-block, data-settings-group, data-import-section, data-glance,
   *  data-sidebar-nav or data-feature-switch. */
  blocks?: readonly string[];
  /** Offers under the main bot's introduction (IntroChip and SetupStep in src/lib/default-bot.ts). */
  steps?: readonly string[];
  /** Entries of the search in Settings (settings-index.ts) that would open such a part. */
  search?: readonly string[];
  /** Parts of a bot's own Access page (AccessPart in src/components/bot-settings/AccessSection.tsx). */
  access?: readonly string[];
  /** Rows among the keys (src/components/keys/key-catalog.ts). */
  keys?: readonly string[];
  /** First word of an `openmausbot` command. */
  commands?: readonly string[];
  /** Options of a command that stays. */
  options?: readonly string[];
}

/** Written short: upstream's tests take every whole address in the code for a route this server has. */
const api = (...paths: string[]): readonly string[] => paths.map((path) => `/api/${path}`);

export const OFF_AREAS: readonly OffArea[] = [
  {
    id: "integrations",
    why: "Integrations are connected once, in the Environment, for Chat and Bots alike.",
    tools: ["mcp_server", "x_search", "research_search", "research_endpoint", "research_call", "hindsight_recall", "hindsight_reflect", "hindsight_retain"],
    routes: api("connectors", "highlevel", "mcp/servers", "setup-import", "app-triggers", "trigger-recipes", "x", "phones", "helpers/suggestion", "bots/*/outbound",
      "email", "icloud-calendar", "postiz", "network-connectors", "telegram", "slack", "hindsight",
      "internal/connectors", "internal/mcp-servers", "internal/x", "internal/research", "internal/hindsight", "internal/email", "internal/icloudcalendar", "internal/device"),
    blocks: ["apps", "external-memory", "grok-move"],
    steps: ["apps", "import", "phone"],
    search: ["apps", "external-memory", "grok-move", "ai-apps"],
    access: ["apps", "phone", "mcp", "xResearch"],
    keys: ["composio", "treg", "postiz", "hindsight"],
  },
  {
    id: "sign-ins",
    why: "Engines and bots use the Environment's own sign-ins and its vault.",
    tools: ["request_sign_in", "fill_login"],
    routes: api("logins", "google-sign-in", "instances/antigravity-accounts", "instances/chatgpt-accounts", "instances/claude-accounts", "instances/*/auth", "instances/*/install",
      "instances/*/leftover-files", "instances/hidden", "instances/openai-compat", "instances/ollama", "instances/claude-endpoint", "instances/codex-endpoint", "instances/claude-bedrock",
      "instances/*/claude-endpoint", "instances/*/codex-endpoint", "instances/*/claude-bedrock", "instances/*/claude-update", "cli-candidates", "cli-test", "keys/test", "team-library/cursor/sign-in", "internal/fill-login", "internal/request-sign-in", "internal/signed-in"),
    pages: ["vault", "account"],
    blocks: ["account", "ai-keys-fold", "ai-keys", "routing", "routing-key", "routing-jobs", "workers-ai", "meeting-decisions", "images", "videos"],
    search: ["keys", "routing", "meeting-decisions", "images", "videos"],
    keys: ["onePassword"],
  },
  {
    id: "cloud",
    why: "An Environment is never a tenant of upstream's cloud and nothing in it sells one.",
    routes: api("auth/email", "cloud-move", "cloud-send", "cloud-connections", "cloud", "move", "sync", "bot-link", "team-move-in", "customers"),
    pages: ["plan", "storage", "customers", "installations"],
    steps: ["cloud"],
    commands: ["account", "fleet", "platform"],
  },
  {
    id: "ways-in",
    why: "People reach the Environment through its own address and Lazurio's sign-in, never through a tunnel or a relay of upstream's.",
    routes: api("companion", "usb-phones", "push"),
    pages: ["devices", "people"],
    options: ["--tunnel", "--relay", "--tailscale", "--domain"],
    blocks: ["devices", "address", "mausbot-mcp"],
    search: ["domain", "mausbot-mcp"],
  },
  {
    id: "computers",
    why: "One Environment is one computer: bots work on it with the shell, its browser and its Computer Use. Cloud computers wait for a decision of their own.",
    tools: ["list_shared_computers", "shared_computer", "ask_for_computer", "select_computer", "reset_cloud_computer", "vm_exec",
      "join_meeting", "meeting_status", "post_in_meeting_chat", "leave_meeting", "post_meeting_notes"],
    routes: api("shared-computers", "desktop/shared-computer-control", "team-computers", "computers", "local-computer", "bots/*/computer", "bots/*/local-computer", "boat", "box",
      "internal/computer", "internal/computer-asks", "internal/computer-control", "internal/shared-computers", "internal/vm-exec", "internal/cloud-computer", "internal/lent", "internal/meetings"),
    pages: ["desktops"],
    access: ["worksOn"],
    keys: ["box", "vps"],
    commands: ["computers"],
  },
  {
    id: "browser",
    why: "One Environment has one browser. A bot works in it through agent-browser, with a session of its own.",
    routes: api("bots/*/browser", "browser-sites", "browser-engine", "internal/browser", "internal/mcp-http/browser"),
    access: ["browser"],
    commands: ["browser"],
  },
  {
    id: "voice",
    why: "Calls and spoken replies need a service with a key of its own, and an Environment has none. They wait for a decision of their own.",
    routes: api("live/session", "live/settings", "live/relay", "live/ring", "tts", "speech"),
  },
  {
    id: "outbound",
    why: "What happens in an Environment is never sent to upstream or published on its hosts.",
    tools: ["report_bug", "publish_page", "unpublish_page", "publish_app", "check_app_hosting", "share"],
    routes: api("published-pages", "published-apps", "bug-reports", "internal/pages", "internal/apps", "internal/devs", "internal/share", "announcements"),
    pages: ["privacy"],
    blocks: ["promotions", "published-apps"],
    search: ["promotions"],
  },
  {
    id: "updates",
    why: "Lazurio brings a new release of Bots and of the command-line tools, tested. /api/updates/hold stays: it lets a restart wait for work under way.",
    routes: api("updates/check", "updates/server", "updates/engines", "updates/clis"),
    blocks: ["version"],
  },
];

const flat = (key: "tools" | "routes" | "pages" | "commands" | "options") => OFF_AREAS.flatMap((area) => area[key] ?? []);
export const OFF_TOOLS: ReadonlySet<string> = new Set(flat("tools"));
export const OFF_PAGES: ReadonlySet<string> = new Set(flat("pages"));
export const OFF_COMMANDS: ReadonlySet<string> = new Set(flat("commands"));
export const OFF_OPTIONS: ReadonlySet<string> = new Set(flat("options"));
const OFF_ROUTES = flat("routes").map((route) => route.split("/"));

export function routeOff(path: string): boolean {
  const parts = path.split("/");
  return OFF_ROUTES.some((route) => route.length <= parts.length && route.every((part, i) => part === "*" || part === parts[i]));
}

/** Off only in a checkout prepared for upstream's suite, or inside a script that lists what upstream has (surface.mjs). */
export const layerOn = (): boolean => LAYER && Reflect.get(globalThis, "lazurioLayer") !== false;

export const OFF_BLOCKS: ReadonlySet<string> = new Set(OFF_AREAS.flatMap((area) => area.blocks ?? []));
export const OFF_STEPS: ReadonlySet<string> = new Set(OFF_AREAS.flatMap((area) => area.steps ?? []));
const OFF_SEARCH: ReadonlySet<string> = new Set(OFF_AREAS.flatMap((area) => area.search ?? []));
const OFF_ACCESS: ReadonlySet<string> = new Set(OFF_AREAS.flatMap((area) => area.access ?? []));
const OFF_KEYS: ReadonlySet<string> = new Set(OFF_AREAS.flatMap((area) => area.keys ?? []));
export const accessPartOff = (part: string): boolean => layerOn() && OFF_ACCESS.has(part);
export const keyOff = (id: string): boolean => layerOn() && OFF_KEYS.has(id);
export function hideOffEntries<T extends { id: string }>(entries: readonly T[]): readonly T[] {
  return layerOn() ? entries.filter((entry) => !OFF_SEARCH.has(entry.id)) : entries;
}

/** The pages of what is off are never shown: not in the list, in search, or through an old link. */
export function hideOffPages<T extends { id: string; when: (ctx: never) => boolean }>(pages: readonly T[]): readonly T[] {
  return layerOn() ? pages.map((page) => OFF_PAGES.has(page.id) ? { ...page, when: () => false } : page) : pages;
}
