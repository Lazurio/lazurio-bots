// The Environment's one browser, seen from a bot: which tabs are the bot's, for the person's panel (src/lazurio/). Upstream's own
// browser is off. The server keeps the bots' strips in the Platform's holder files; nothing here opens or reads a page.
import { layerOn } from "../../shared/lazurio/areas.ts";
import { BOT_BROWSER_TAB_EVENT } from "../../shared/lazurio/browser.ts";
import type { Viewer, VisibleSet } from "../bot-visibility.ts";
import type { RequestAuth } from "../request-auth.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";
import { createLazurioBrowserRoutes, stripAudienceOf } from "./browser-routes.ts";
import { environmentBrowser, startEnvironmentBrowser, type StripBot, type StripChange } from "./environment-browser.ts";

export function lazurioBrowser(deps: {
  store: { readonly bots: readonly StripBot[]; bot(id: string): StripBot | null | undefined; onChange(listener: (change: StripChange) => void): () => void };
  broadcast(frame: Record<string, unknown>): void;
  viewer(auth: RequestAuth): Viewer;
  visible(viewer: Viewer): Pick<VisibleSet, "bot">;
}): RouteHandler {
  if (!layerOn()) return async () => PASS;
  const { store } = deps;
  const browser = startEnvironmentBrowser({ env: process.env, bots: () => store.bots, onChange: (listener) => store.onChange(listener),
    onNewTab: (botId, tabId) => deps.broadcast({ kind: BOT_BROWSER_TAB_EVENT, botId, tabId }) });
  environmentBrowser.running = browser;
  return createLazurioBrowserRoutes({ browser, liveBot: (id) => { const bot = store.bot(id); return Boolean(bot && !bot.hidden); },
    audience: (auth) => { const viewer = deps.viewer(auth); return stripAudienceOf(viewer, deps.visible(viewer)); } });
}
