// Lazurio overlay (DEV-6673; root decision 0191 points 13, 34 and 36–43): what the server and the
// web share about a bot's tabs in the Environment browser, which people see in MausBot's right
// panel, Prohlížeč, through the Platform's view.

/** Another strip that holds a tab: the Launchpad (`launchpad`), a T3 Code thread (`t3-…`), another bot (`bot-…`). */
export interface BotBrowserHolder {
  strip: string;
  label: string;
}

/** A tab of a bot's strip: its DevTools target id and its view, `<view origin>/t/<id>`. */
export interface BotBrowserTab {
  tabId: string;
  view: string;
  /** The bot's own agent-browser works in it. */
  agent: boolean;
  /** The other strips that hold it too, of those this person may see. */
  alsoHeldBy: BotBrowserHolder[];
  /** Other strips this person may not see hold it too (a restricted bot, a T3 Code thread): named by nothing. */
  alsoHeldElsewhere: boolean;
}

/** `GET /api/bots/<bot>/lazurio-browser`: the bot's strip, or none where the Environment declares no browser. */
export type BotBrowserStrip =
  | { available: false }
  | {
      available: true;
      /** The bot's strip and agent-browser session, `bot-<id>` (contract C2), which Nová karta names. */
      strip: string;
      /** The origin of the Environment's view, `https://browser.<base>.lazurio.io`. */
      viewOrigin: string;
      /** In the order they were first recorded. */
      tabs: BotBrowserTab[];
      /** The tab the bot's session works in, when its strip holds it. */
      current: string | null;
    };

/** `POST /api/bots/<bot>/lazurio-browser/hold` and `/release`: `{tabId}`, answered with the strip after. */
export interface BotBrowserTabRequest {
  tabId: string;
}

/** What a card that hands a step to the person (upstream's request_sign_in) carries here besides upstream's fields: the bot's tab at
 * that moment. None for a page with a Lazurio account, which the person opens in their own browser. */
export interface BrowserHandoff {
  tab?: string;
}

/** The event a tab the bot's session newly bound sends (`/api/events`): the person's panel opens on it. */
export const BOT_BROWSER_TAB_EVENT = "lazurio-browser-tab";

/**
 * Whether a sign-in at `url` is one with the person's Lazurio account. The Environment browser
 * never holds such a session (0191 point 36): the person signs in in their own browser. A page of
 * this Environment's own apps and Modules needs no sign-in there (point 37), so every sign-in a bot
 * asks for at lazurio.io is one of these.
 */
export function lazurioAccountSite(url: string): boolean {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return false;
  }
  return host === "lazurio.io" || host.endsWith(".lazurio.io");
}

const NO_PHONE_APP = "Lazurio Bots have no phone app of their own: a phone opens them in its browser, signed in as on a computer";
const NO_DEVICE = "Another service of the same Environment hands work to a bot here; no person and no device calls it";
/** Our addresses, for upstream's list of what its phone app is refused (companion/desktop-only-routes.ts). */
export const LAZURIO_ROUTES: Readonly<Record<string, string>> = {
  "/api/bots/:/lazurio-browser": NO_PHONE_APP,
  "/api/bots/:/lazurio-browser/hold": NO_PHONE_APP,
  "/api/bots/:/lazurio-browser/release": NO_PHONE_APP,
  "/api/lazurio/archive": NO_PHONE_APP,
  "/api/lazurio/archive/:": NO_PHONE_APP,
  "/api/lazurio/archive/:/messages": NO_PHONE_APP,
  "/api/lazurio/teams": NO_DEVICE,
  "/api/lazurio/work": NO_DEVICE,
  "/api/lazurio/work/:": NO_DEVICE,
  "/api/lazurio/work/:/stop": NO_DEVICE,
};

/** The same addresses for a signed-in member, for upstream's list of what one may ask for at all (server/request-auth.ts): an
 * address missing there is an admin's. Which bots, and whether to change anything, upstream's gates on `/api/bots/<bot>` say.
 * A device paired without a person's sign-in stays out: the tabs hold the Environment's sign-ins. */
export const LAZURIO_CLIENT_ALLOW: ReadonlyArray<{ methods: readonly string[]; path: RegExp; memberOnly: true }> = [
  { methods: ["GET"], path: /^\/api\/bots\/[\w-]+\/lazurio-browser$/, memberOnly: true },
  { methods: ["POST"], path: /^\/api\/bots\/[\w-]+\/lazurio-browser\/(?:hold|release)$/, memberOnly: true },
];
