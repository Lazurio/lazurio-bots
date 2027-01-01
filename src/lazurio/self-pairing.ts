// The Environment pairs every browser its gateway lets in, as it does for Lazurio Chat: nobody types a code. The gateway sends this path to
// Lazurio, which gives a page's own script a code for one use; where there is no gateway the server answers with something else and the page
// asks for a code as upstream's does.
import { layerOn } from "../../shared/lazurio/areas";
import { pairedDestination } from "@/lib/phone-pairing";
import { readSharedSessionState } from "@/lib/shared-session";
import { serverFetch } from "@/lib/relay-server";
import { defaultDeviceLabel, isConnected, pairWithCode, readSessionState } from "@/lib/session";

type Ask = typeof serverFetch;
/** The older MausBot's name: the gateway and Lazurio know it, and an Environment has one of the two at a time. */
export const SELF_PAIRING = "/.lazurio/mausbot/pairing";
const CODE = /^[2-9A-HJ-NP-Z]{4}(?:-[2-9A-HJ-NP-Z]{4}){2}$/, TRIED = "lazurio-self-paired", AGAIN_MS = 60_000;

/** Only the exact answer counts. The code is never shown, logged or kept. */
export async function selfPair(ask: Ask = serverFetch): Promise<boolean> {
  try {
    const res = await ask(SELF_PAIRING, { credentials: "same-origin", redirect: "error" });
    if (res.status !== 200) return false;
    const { kind, code } = Object(await res.json()) as { kind?: unknown; code?: unknown };
    return kind === "mausbot-pairing" && typeof code === "string" && CODE.test(code) && (await pairWithCode({ code, label: defaultDeviceLabel() }, ask as never)).ok;
  } catch { return false; }
}

/** Before the page decides what to show. A browser paired just now loads once more, so everything starts with its session; one whose
 * session does not hold (it refuses cookies) is not sent around again. Never resolves while the page is on its way elsewhere. */
export async function enterPaired(at: Location = location, ask: Ask = serverFetch, go: (to: string) => void = (to) => to === at.pathname + at.search + at.hash ? at.reload() : at.replace(to)): Promise<void> {
  const linked = at.pathname === "/pair";
  // A link that signs one person in says who comes; that is not this browser's to skip.
  if (!layerOn() || (linked && /[#&]signin=/.test(at.hash))) return;
  const session = await (ask === serverFetch ? readSharedSessionState() : readSessionState(ask as never)); // the page reads the same one next
  // A link to a conversation as the older MausBot wrote it, `/c/<thread>`: people have them in messages, and upstream reads only its own.
  const thread = /^\/c\/([^/]+)\/?$/.exec(at.pathname)?.[1], to = linked ? pairedDestination(at.search) : thread ? `/?thread=${thread}` : at.pathname + at.search + at.hash;
  if (isConnected(session)) { if (linked || thread) { go(to); await new Promise(() => {}); } return; }
  if (session.kind !== "unauthenticated") return;
  const now = Date.now(), store = (() => { try { return sessionStorage; } catch { return undefined; } })();
  if (!store || now - Number(store.getItem(TRIED) ?? 0) < AGAIN_MS) return;
  if (!await selfPair(ask)) return;
  store.setItem(TRIED, String(now));
  go(to);
  await new Promise(() => {});
}
