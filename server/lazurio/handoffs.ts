// A bot hands one step to the person: a sign-in, a code, a CAPTCHA. Upstream's request_sign_in does the asking, the waiting, the
// notice and the resuming; here the step is always done in the bot's own tab of the Environment's browser, which the card names.
// A page with a person's Lazurio account never opens in that browser (root decision 0191 point 36), so its card names no tab.
import { layerOn } from "../../shared/lazurio/areas.ts";
import { lazurioAccountSite, type BrowserHandoff } from "../../shared/lazurio/browser.ts";
import { normalizeSignInSite } from "../../shared/sign-in-request.ts";
import type { createHandoffRequests, HandoffRequestDeps, SignInAsk, SignInAsked } from "../host/handoff-requests.ts";
import { botBrowserSession, environmentBrowser } from "./environment-browser.ts";

const ownBrowser = (url: string | undefined): boolean => Boolean(url && lazurioAccountSite(url));

export function lazurioHandoffs(create: typeof createHandoffRequests, deps: HandoffRequestDeps): ReturnType<typeof createHandoffRequests> {
  if (!layerOn()) return create(deps);
  const { store } = deps;
  const requests = create({
    ...deps,
    place: () => "browser",
    computer: () => null,
    browserOn: () => true,
    // Nothing here reads a page, and a bot's saved logins are the Environment's vault, not upstream's.
    pageNow: async () => null,
    savedLoginFor: undefined,
    store: {
      activePath: (threadId) => store.activePath(threadId),
      activePathBackTo: (threadId, ids) => store.activePathBackTo(threadId, ids),
      patchMessage: (threadId, id, patch) => store.patchMessage(threadId, id, patch),
      appendMessage: (threadId, message) => {
        const botId = message.from?.botId ?? deps.botOf(threadId);
        const tab = botId && !ownBrowser(message.signIn?.url) ? environmentBrowser.running?.boundTab(botId) : null;
        const handoff: BrowserHandoff = tab ? { tab } : {};
        return store.appendMessage(threadId, message.signIn ? { ...message, signIn: { ...message.signIn, ...handoff } } : message);
      },
    },
  });
  return {
    ...requests,
    async request(from, threadId, ask: SignInAsk): Promise<SignInAsked> {
      if (typeof ask.instruction !== "string" || !ask.instruction.trim()) return { status: 400, error: "instruction is needed: one sentence on the step the person does" };
      if (ask.target === "computer") return { status: 409, error: "the person can take over only in the Environment's browser; for anything else tell them in the chat what to do" };
      if (!ownBrowser(normalizeSignInSite(ask.site)?.url)) {
        const { running } = environmentBrowser;
        if (!running || !await running.declared()) return { status: 409, error: "this Environment has no browser now; tell the person in the chat what you need" };
        // The window may have opened a moment ago.
        await running.sync();
        if (!running.boundTab(from.id)) return { status: 409, error: `you have no open tab in the Environment's browser: open the page in your window (lazurio browser window --session ${botBrowserSession(from.id)}), then ask again` };
      }
      return requests.request(from, threadId, { ...ask, target: "browser" });
    },
  };
}
