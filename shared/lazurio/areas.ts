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
  /** Parts of a page that stays: their data-settings-block, data-settings-group, data-import-section, data-glance or data-feature-switch. */
  blocks?: readonly string[];
  /** Entries of the search in Settings (settings-index.ts) that would open such a part. */
  search?: readonly string[];
  /** First word of an `openmausbot` command. */
  commands?: readonly string[];
  /** Options of a command that stays. */
  options?: readonly string[];
}

export const OFF_AREAS: readonly OffArea[] = [
  {
    id: "integrations",
    why: "Integrations are connected once, in the Environment, for Chat and Bots alike.",
    tools: ["mcp_server", "x_search", "research_search", "research_endpoint", "research_call", "hindsight_recall", "hindsight_reflect", "hindsight_retain"],
    routes: ["/api/connectors", "/api/highlevel", "/api/mcp/servers", "/api/setup-import", "/api/app-triggers", "/api/x", "/api/phones", "/api/helpers/suggestion", "/api/bots/*/outbound",
      "/api/email", "/api/icloud-calendar", "/api/postiz", "/api/network-connectors", "/api/telegram", "/api/slack", "/api/hindsight",
      "/api/internal/connectors", "/api/internal/mcp-servers", "/api/internal/x", "/api/internal/research", "/api/internal/hindsight", "/api/internal/email", "/api/internal/icloudcalendar", "/api/internal/device"],
    blocks: ["apps", "external-memory", "grok-move"],
    search: ["apps", "external-memory", "grok-move", "ai-apps"],
  },
  {
    id: "sign-ins",
    why: "Engines and bots use the Environment's own sign-ins and its vault.",
    tools: ["request_sign_in", "fill_login"],
    routes: ["/api/logins", "/api/google-sign-in", "/api/instances/antigravity-accounts", "/api/instances/chatgpt-accounts", "/api/instances/claude-accounts", "/api/instances/*/auth", "/api/instances/*/install",
      "/api/instances/*/leftover-files", "/api/team-library/cursor/sign-in", "/api/internal/fill-login", "/api/internal/request-sign-in", "/api/internal/signed-in"],
    pages: ["vault", "account"],
    blocks: ["account"],
  },
  {
    id: "cloud",
    why: "An Environment is never a tenant of upstream's cloud and nothing in it sells one.",
    routes: ["/api/auth/email", "/api/cloud-move", "/api/cloud-send", "/api/cloud-connections", "/api/cloud", "/api/move", "/api/sync", "/api/bot-link", "/api/team-move-in", "/api/customers"],
    pages: ["plan", "storage", "customers", "installations"],
    commands: ["account", "fleet", "platform"],
  },
  {
    id: "ways-in",
    why: "People reach the Environment through its own address and Lazurio's sign-in, never through a tunnel or a relay of upstream's.",
    routes: ["/api/companion", "/api/usb-phones"],
    pages: ["devices"],
    options: ["--tunnel", "--relay", "--tailscale", "--domain"],
    blocks: ["devices", "address", "mausbot-mcp"],
    search: ["domain", "mausbot-mcp"],
  },
  {
    id: "computers",
    why: "One Environment is one computer: bots work on it with the shell, its browser and its Computer Use. Boat and other cloud computers wait for a decision of their own.",
    tools: ["list_shared_computers", "shared_computer", "ask_for_computer", "select_computer", "reset_cloud_computer", "vm_exec",
      "join_meeting", "meeting_status", "post_in_meeting_chat", "leave_meeting", "post_meeting_notes"],
    routes: ["/api/shared-computers", "/api/desktop/shared-computer-control", "/api/team-computers", "/api/computers", "/api/local-computer", "/api/bots/*/computer", "/api/bots/*/local-computer", "/api/boat", "/api/box",
      "/api/internal/computer", "/api/internal/computer-asks", "/api/internal/computer-control", "/api/internal/shared-computers", "/api/internal/vm-exec", "/api/internal/cloud-computer", "/api/internal/lent", "/api/internal/meetings"],
    pages: ["desktops"],
    commands: ["computers"],
  },
  {
    id: "browser",
    why: "One Environment has one browser. A bot works in it through agent-browser, with a session of its own.",
    routes: ["/api/bots/*/browser", "/api/browser-sites", "/api/browser-engine", "/api/internal/browser", "/api/internal/mcp-http/browser"],
    commands: ["browser"],
  },
  {
    id: "outbound",
    why: "What happens in an Environment is never sent to upstream or published on its hosts.",
    tools: ["report_bug", "publish_page", "unpublish_page", "publish_app", "check_app_hosting", "share"],
    routes: ["/api/published-pages", "/api/published-apps", "/api/bug-reports", "/api/internal/pages", "/api/internal/apps", "/api/internal/devs", "/api/internal/share", "/api/announcements"],
    pages: ["privacy"],
    blocks: ["promotions"],
    search: ["promotions"],
  },
  {
    id: "updates",
    why: "Lazurio brings a new release of Bots and of the command-line tools, tested. /api/updates/hold stays: it lets a restart wait for work under way.",
    routes: ["/api/updates/check", "/api/updates/server", "/api/updates/engines", "/api/updates/clis"],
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
const OFF_SEARCH: ReadonlySet<string> = new Set(OFF_AREAS.flatMap((area) => area.search ?? []));
export function hideOffEntries<T extends { id: string }>(entries: readonly T[]): readonly T[] {
  return layerOn() ? entries.filter((entry) => !OFF_SEARCH.has(entry.id)) : entries;
}

/** The pages of what is off are never shown: not in the list, in search, or through an old link. */
export function hideOffPages<T extends { id: string; when: (ctx: never) => boolean }>(pages: readonly T[]): readonly T[] {
  return layerOn() ? pages.map((page) => OFF_PAGES.has(page.id) ? { ...page, when: () => false } : page) : pages;
}
