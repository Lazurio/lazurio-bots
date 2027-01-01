import { useSyncExternalStore } from "react";

// The Platform's screens in Bots: the same pages Chat shows (decision 0268, point 3). The shell's element `<lazurio-screen>`
// draws them; Bots keep the address. Upstream has no addresses of its own, so ours stands behind `#`: Back, a reload and a
// copied link work by themselves, and upstream never sees it.
export const SCREENS = ["apps", "files", "connections", "settings"] as const;
export type Screen = (typeof SCREENS)[number];
export interface Place { screen: Screen; at: string }

const ADDRESS = /^#\/lazurio\/([a-z]+)(?:\?at=(.*))?$/;

export function placeOf(hash: string): Place | null {
  const [, name, at = ""] = ADDRESS.exec(hash) ?? [];
  const screen = SCREENS.find((known) => known === name);
  if (!screen) return null;
  try { return { screen, at: decodeURIComponent(at) }; } catch { return { screen, at: "" }; }
}

export const addressOf = ({ screen, at }: Place): string => `#/lazurio/${screen}${at ? `?at=${encodeURIComponent(at)}` : ""}`;

const subscribe = (changed: () => void) => {
  for (const event of ["hashchange", "popstate", "lazurio-place"]) addEventListener(event, changed);
  return () => { for (const event of ["hashchange", "popstate", "lazurio-place"]) removeEventListener(event, changed); };
};
const hash = () => location.hash;

/** Which screen the address names, or null for upstream's own pages. */
export const usePlace = (): Place | null => placeOf(useSyncExternalStore(subscribe, hash, () => ""));

export function openPlace(place: Place): void {
  if (addressOf(place) !== location.hash) location.hash = addressOf(place);
}

/** Back to upstream's page under it. The screen stays in the history, so Back returns to it. */
export function leaveScreens(): void {
  if (placeOf(location.hash) === null) return;
  history.pushState(history.state, "", location.pathname + location.search);
  dispatchEvent(new Event("lazurio-place"));
}

/** Settings are one screen of several parts, and the app around it lists them; the order is Chat's. */
export const SECTIONS = ["start", "environment", "agents", "skills", "devices", "vault", "account", "theme"] as const;
export type Section = (typeof SECTIONS)[number];

/** The parts there are something in, as the shell's element says. An older one says nothing of it. */
export function sectionsHere(): readonly Section[] {
  const known = (customElements.get("lazurio-screen") as { settingsSections?: readonly string[] } | undefined)?.settingsSections;
  return known ? SECTIONS.filter((name) => known.includes(name)) : [];
}

export const sectionOf = (at: string): Section => SECTIONS.find((name) => name === at.split(/[/?]/)[0]) ?? "start";

/** Served by the Environment on this page's own origin. The browser runs it once, however many ask. */
const SHELL_SCRIPT = "/.lazurio/shell.js";
let shell: Promise<ShellModule> | null = null, failures = 0;
/** Loads the script by an element first. An `import()` that fails counts as an old page of upstream's, which then reloads itself
 * at the next click; a script that has loaded cannot fail any more. A browser may also remember a failure, so the next try
 * asks by another address. */
export function loadShell(): Promise<ShellModule> {
  const address = failures ? `${SHELL_SCRIPT}?again=${failures}` : SHELL_SCRIPT;
  shell ??= new Promise<void>((loaded, failed) => {
    const script = document.createElement("script");
    Object.assign(script, { type: "module", src: address, onload: () => loaded(), onerror: () => failed(new Error("Lazurio's shell did not load")) });
    document.head.append(script);
  }).then(() => import(/* @vite-ignore */ address) as Promise<ShellModule>).catch((error: unknown) => { shell = null; failures += 1; throw error; });
  return shell;
}
/** What of the shell's exports Bots use. An older shell has no such one, and then there is no entry. */
interface ShellModule { subscribeBotsChat?: (listener: (origin: string | null) => void) => () => void }

/** Requests wait for a person's word in Chat, which draws them from its own server; the Platform has no screen of them. */
const APPROVALS = "/approvals";
let approvals: string | null = null;
const changed = new Set<() => void>();
let watching = false;
function watchShell(): void {
  if (watching) return;
  watching = true;
  loadShell().then((shell) => shell.subscribeBotsChat?.((chat) => {
    approvals = chat ? chat + APPROVALS : null;
    for (const tell of changed) tell();
  }), () => { watching = false; });
}
const onShell = (tell: () => void) => { changed.add(tell); watchShell(); return () => { changed.delete(tell); }; };
/** The address of that page in the Chat of this Environment, or null where there is none. */
export const useApprovals = (): string | null => useSyncExternalStore(onShell, () => approvals, () => null);
