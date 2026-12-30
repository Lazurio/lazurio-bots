// The seams: each function is called from exactly one line of an upstream file (lazurio/upstream/seams.txt).
import { fileURLToPath } from "node:url";
import type { AppConfig } from "../config.ts";
import type { ManagedPolicy } from "../managed-policy.ts";
import { PASS, type RouteHandler } from "../routes/pass.ts";
import { layerOn, OFF_TOOLS, routeOff } from "../../shared/lazurio/areas.ts";

// Upstream reads switches and announcements from its repository and applies them to running servers, how conversations are
// stored among them. What runs here changes only with a release we took. Its own variable turns the reading off.
if (layerOn()) process.env.OMB_DISABLE_ANNOUNCEMENTS ??= "1";
// What the main bot says first. Upstream reads an operator's own words from this file.
if (layerOn()) process.env.OMB_WELCOME_FILE ??= fileURLToPath(new URL("./welcome.json", import.meta.url));

/** Upstream's policy for a managed installation, held from the start: no computers or apps of its own. */
export function lazurioPolicy(): ManagedPolicy | null {
  if (!layerOn()) return null;
  return {
    organizationId: "lazurio",
    organizationName: "Lazurio",
    expiresAt: null,
    version: 1,
    companyModelsOnly: false,
    allowedEngines: "all",
    mcp: { allowCustom: true, allowlist: [] },
    computers: { thisComputer: false, localVm: false, box: false, vps: false },
    // Everyone reaches an Environment through a browser, which is remote access here. Tunnels and relays are off by themselves.
    remoteAccess: true,
    apps: { allowAll: false, allowlist: [] },
  };
}

/** What config.json may not change here. The bots read the Environment's own MCP servers and skills. */
export function lazurioConfig(config: AppConfig): AppConfig {
  if (!layerOn()) return config;
  return {
    ...config,
    features: { ...config.features, browser: false, sharedComputers: false, promotions: false, claudeUserMcp: true, claudeUserSkills: true, codexUserSkills: true },
    privacy: { ...config.privacy, offTheGrid: true },
    // Upstream's first run signs an AI in and offers its cloud. The Environment has its sign-ins, so people start at the main bot.
    onboarding: { ...config.onboarding, completedAt: config.onboarding?.completedAt || "2026-01-01T00:00:00.000Z", version: Math.max(1, config.onboarding?.version ?? 0) },
  };
}

export const lazurioRoutes: RouteHandler = async ({ path, res, json }) => {
  if (!layerOn() || !routeOff(path)) return PASS;
  json(res, 404, { error: "This is not part of Lazurio Bots. Use the Environment's own tools.", code: "lazurio_off" });
};

export function withoutOffTools<T extends { name: string }>(tools: T[]): T[] {
  return layerOn() ? tools.filter((tool) => !OFF_TOOLS.has(tool.name)) : tools;
}

/** The main bot stands first and stays there, as the Chat Coordinator does among the chats. */
export const lazurioMainBot = (): { pinned?: true } => layerOn() ? { pinned: true } : {};

/** Upstream shows a Chief only the threads bots opened; what a person gave a bot it never sees. The main bot is asked what
 * the bots are working on, so it sees the title and state of what waits for a person or moved in the last day. */
export const lazurioMainSees = (from: { defaultBot?: unknown }, task: { archivedAt?: number; closedBy?: unknown; activity?: string; createdAt: number; updatedAt?: number }): boolean =>
  layerOn() && Boolean(from.defaultBot) && task.archivedAt === undefined && !task.closedBy
  && (task.activity === "waiting-on-you" || (task.updatedAt ?? task.createdAt) > Date.now() - 86_400_000);

/** No phone hangs on an Environment: its bots get no tools for one. */
export const lazurioWithoutPhone = (): boolean => layerOn();
