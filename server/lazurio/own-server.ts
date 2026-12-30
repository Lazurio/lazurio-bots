// The command line finds its server by the address written in its own data folder. Upstream then trusts whichever OpenMausBot
// answers there. An Environment can run two of them side by side, so the one that answers must be the one that wrote it.
import { readFileSync } from "node:fs";
import { layerOn } from "../../shared/lazurio/areas.ts";
import { listenUrlPath } from "../listen-url.ts";

export function lazurioOwnServer(dataDir: string, up: (port: number, pid?: number) => Promise<boolean>): (port: number) => Promise<boolean> {
  if (!layerOn()) return (port) => up(port);
  return async (port) => {
    let pid: unknown;
    try { pid = (JSON.parse(readFileSync(listenUrlPath(dataDir), "utf8")) as { pid?: unknown }).pid; } catch { return false; }
    return typeof pid === "number" && up(port, pid);
  };
}
