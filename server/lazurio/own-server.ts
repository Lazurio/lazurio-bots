// The command line and the tool server find their server by themselves. Upstream asks a few usual ports and trusts whichever
// OpenMausBot answers. An Environment can run several of them side by side, so here only the one that wrote its address and
// process into this data folder counts, on the usual port too. A server somebody names is theirs to choose.
import { readFileSync } from "node:fs";
import { layerOn } from "../../shared/lazurio/areas.ts";
import { defaultDataDir } from "../data-dir.ts";
import { listenUrlPath, readListenUrl } from "../listen-url.ts";

type Up = (port: number, pid?: number) => Promise<boolean>;

/** The server recorded in the data folder, while its process lives. */
function recordedServer(dataDir: string): { url: string; pid: number } | null {
  const url = readListenUrl(dataDir);
  if (!url) return null;
  try { return { url, pid: (JSON.parse(readFileSync(listenUrlPath(dataDir), "utf8")) as { pid: number }).pid }; } catch { return null; }
}

const notOurs = (where: string, dataDir: string) => `Another server answers on ${where}, not the one with its data in ${dataDir}, so nothing was sent to it. Start that one, or name a server with --port.`;

/** Where a command goes when no port was named: to the server of its data folder. Null leaves the choice to upstream. */
export async function lazurioOwnServer<T extends { port: number; portChosen?: boolean; dataDir: string }>(options: T, up: Up): Promise<T | null> {
  if (!layerOn() || options.portChosen) return null;
  const own = recordedServer(options.dataDir), port = own && Number(new URL(own.url).port);
  if (own && port && await up(port, own.pid)) return port === options.port ? options : { ...options, port };
  if (await up(options.port)) throw new Error(notOurs(`port ${options.port}`, options.dataDir));
  return options;
}

/** The recorded server's address once it has said that it is the one. Asked with no sign-in: what took its port must not get one. */
async function ownAddress(dataDir: string): Promise<string | null> {
  const own = recordedServer(dataDir);
  const health = own && await fetch(`${own.url}/api/health`, { signal: AbortSignal.timeout(2_000), redirect: "error" }).then((r) => r.json() as Promise<{ app?: unknown; pid?: unknown }>).catch(() => null);
  return own && health?.app === "openmausbot" && health.pid === own.pid ? own.url : null;
}

/** Which addresses may be asked for a server nobody named: only that one, and a request there may carry the sign-in. */
export async function lazurioCandidates(candidates: string[], dataDir: string): Promise<string[]> {
  if (!layerOn()) return candidates;
  const own = await ownAddress(dataDir);
  return own ? [own] : [];
}

/** Whether what answered there is the recorded server. */
export function lazurioAnswered(health: { app?: unknown; pid?: unknown } | null, dataDir: string): boolean {
  return !layerOn() || (typeof health?.pid === "number" && health.pid === recordedServer(dataDir)?.pid);
}

/** `connect` with no server named makes a sign-in: only on that one. */
export async function lazurioConnect<T extends { positionals: string[] }>(ctx: T): Promise<T> {
  if (!layerOn()) return ctx;
  const dataDir = defaultDataDir(), own = await ownAddress(dataDir);
  if (!own) throw new Error(`No server with its data in ${dataDir} is running. Start it, or name one with --port.`);
  return { ...ctx, positionals: [own] };
}
