// The seams: each function is called from exactly one line of an upstream file (lazurio/upstream/seams.txt).
import type { AppConfig } from "../config.ts";
import type { ManagedPolicy } from "../managed-policy.ts";
import { PASS, type RouteHandler } from "../routes/pass.ts";
import { layerOn, OFF_TOOLS, routeOff } from "../../shared/lazurio/areas.ts";

// Upstream reads switches and announcements from its repository and applies them to running servers, how conversations are
// stored among them. What runs here changes only with a release we took. Its own variable turns the reading off.
if (layerOn()) process.env.OMB_DISABLE_ANNOUNCEMENTS ??= "1";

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
  };
}

export const lazurioRoutes: RouteHandler = async ({ path, res, json }) => {
  if (!layerOn() || !routeOff(path)) return PASS;
  json(res, 404, { error: "This is not part of Lazurio Bots. Use the Environment's own tools.", code: "lazurio_off" });
};

export function withoutOffTools<T extends { name: string }>(tools: T[]): T[] {
  return layerOn() ? tools.filter((tool) => !OFF_TOOLS.has(tool.name)) : tools;
}

/** The bots of an Environment are the ones its people make; upstream adds no helper that cannot be deleted. */
export const lazurioWithoutHelper = (): boolean => layerOn();

/** No phone hangs on an Environment: its bots get no tools for one. */
export const lazurioWithoutPhone = (): boolean => layerOn();
