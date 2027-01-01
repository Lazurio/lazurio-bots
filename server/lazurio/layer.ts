// The seams: each function is called from exactly one line of an upstream file (lazurio/upstream/seams.txt).
import czech from "./cs.json" with { type: "json" };
import welcome from "./welcome.json" with { type: "json" };
import type { AppConfig } from "../config.ts";
import type { ManagedPolicy } from "../managed-policy.ts";
import { PASS, type RouteHandler } from "../routes/pass.ts";
import { addServerLinePacks } from "../server-lines.ts";
import { layerOn, OFF_TOOLS, routeOff } from "../../shared/lazurio/areas.ts";
import { defaultBotCwd } from "./bot-cwd.ts";
import { withoutPageCheck } from "./page-check.ts";

// Upstream reads switches and announcements from its repository and applies them to running servers, how conversations are
// stored among them. What runs here changes only with a release we took. Its own variable turns the reading off.
if (layerOn()) process.env.OMB_DISABLE_ANNOUNCEMENTS ??= "1";
// Upstream tests an AI by messages nobody asked for. An Environment's sign-ins are its people's plans, so nothing is sent on its own.
if (layerOn()) process.env.OMB_AI_CHECKS ??= "0";
// A folder for new bots that cannot be used stops the server now, also where there are bots already, not at the next bot somebody makes.
defaultBotCwd();
// What the server itself writes into a conversation, for a person whose page speaks Czech. The page has its own file (src/lazurio/cs.json).
if (layerOn()) addServerLinePacks({ cs: czech });
/** What the main bot says first, unless an operator gave a file of their own. Part of the code, so a built server has it too. */
export const lazurioWelcome = (env: NodeJS.ProcessEnv): string | undefined => layerOn() && !env.OMB_WELCOME_FILE ? JSON.stringify(welcome) : undefined;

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

/** The language of the Environment's Folder, which whoever runs this server gives it. Upstream ignores a language it does not know too. */
const folderLanguage = (given = (process.env.LAZURIO_LANGUAGE ?? "").trim().toLowerCase()) => /^[a-z]{2,3}(?:-[a-z0-9]{2,8})?$/.test(given) ? { language: given } : {};

/** What config.json may not change here. The bots read the Environment's own MCP servers and skills. The place speaks
 * its Folder's language until somebody sets another. */
export function lazurioConfig(config: AppConfig): AppConfig {
  if (!layerOn()) return config;
  return {
    ...config,
    ...(config.language ? {} : folderLanguage()),
    features: { ...config.features, browser: false, sharedComputers: false, promotions: false, claudeUserMcp: true, claudeUserSkills: true, codexUserSkills: true },
    privacy: { ...config.privacy, offTheGrid: true },
    // Upstream's first run signs an AI in and offers its cloud. The Environment has its sign-ins, so people start at the main bot.
    onboarding: { ...config.onboarding, completedAt: config.onboarding?.completedAt || "2026-01-01T00:00:00.000Z", version: Math.max(1, config.onboarding?.version ?? 0) },
  };
}

/** Engines run on the Environment's sign-ins. Upstream shows an engine somebody else manages without its sign-in, key, program
 * and address, and refuses to change it. */
export const lazurioOwnsEngines = (): boolean => layerOn();
type Engine = { instanceId: string; snapshot: { state: string; authenticated?: boolean; unverified?: boolean } };
/** What is not ready cannot be set up here, so it is not listed; the two everyone knows stay, to say that they are signed out. */
export function lazurioEngines<T extends Engine>(engines: T[]): T[] {
  const ready = ({ snapshot }: T) => snapshot.unverified === true || (snapshot.state === "available" && snapshot.authenticated !== false);
  return layerOn() ? engines.filter((engine) => ready(engine) || engine.instanceId === "claude" || engine.instanceId === "codex") : engines;
}

export const lazurioRoutes: RouteHandler = async ({ path, res, json }) => {
  if (!layerOn() || !routeOff(path)) return PASS;
  json(res, 404, { error: "This is not part of Lazurio Bots. Use the Environment's own tools.", code: "lazurio_off" });
};

export function withoutOffTools<T extends { name: string }>(tools: T[]): T[] {
  return layerOn() ? tools.filter((tool) => !OFF_TOOLS.has(tool.name)).map(withoutPageCheck) : tools;
}

/** The main bot stands first and stays there, as the Chat Coordinator does among the chats. */
export const lazurioMainBot = (): { pinned?: true } => layerOn() ? { pinned: true } : {};

/** Upstream shows a Chief the threads bots opened on bots it manages, never what a person gave a bot nor a routine's run. The
 * main bot is asked what the bots are working on, so it sees the title and state of everything that waits for a person or
 * moved in the last day, whoever started it. The answer is when it last moved. Undefined leaves the thread to upstream's rule. */
export function lazurioMainSees(from: { defaultBot?: unknown }, task: { archivedAt?: number; closedBy?: unknown; activity?: string; createdAt: number; updatedAt?: number }, now = Date.now()): number | undefined {
  if (!layerOn() || !from.defaultBot || task.archivedAt !== undefined || task.closedBy) return undefined;
  const moved = task.updatedAt ?? task.createdAt;
  return task.activity === "waiting-on-you" || moved > now - 86_400_000 ? moved : undefined;
}

type Waits = { archivedAt?: number; closedBy?: unknown; activity?: string };
const waits = (task: Waits): number => Number(task.activity === "waiting-on-you" && task.archivedAt === undefined && !task.closedBy);
/** What waits for a person stands ahead in the main bot's list, so a day of routine runs does not push an old question to a
 * later page. Zero leaves the order to upstream. */
export const lazurioWaitingFirst = (from: { defaultBot?: unknown }, a: Waits, b: Waits): number => layerOn() && from.defaultBot ? waits(b) - waits(a) : 0;

/** No phone hangs on an Environment: its bots get no tools for one. */
export const lazurioWithoutPhone = (): boolean => layerOn();
