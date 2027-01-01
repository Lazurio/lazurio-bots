// The few buttons that would open what is off. Their addresses refuse anyway (shared/lazurio/areas.ts); here they are taken
// out of sight. They are found by the key of their label, so upstream's components stay untouched and any language works.
// off-controls.test.ts fails when a key leaves upstream's texts, so a renamed button does not come back unseen.
import "./no-arrow";
import { layerOn, OFF_BLOCKS, OFF_STEPS } from "../../shared/lazurio/areas";
import { subscribeLocale, t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";

/** Label → where it may stand. A menu item can be named by an ordinary word, a plain button cannot. */
export const OFF_CONTROLS: ReadonlyArray<readonly [LocaleKey, "button" | "[role=menuitem]" | "[role=tab]" | "[role=radio]" | "button, [role=menuitem]"]> = [
  ["sidebar.connectApps", "button"],
  ["chat.botScreen", "button"],
  ["botPanel.apps.connect", "button"],
  ["botPanel.apps.connectAnother", "button"],
  ["sidebar.nav.connectedApps", "[role=menuitem]"],
  ["sidebar.nav.apps", "[role=menuitem]"],
  ["result.phone", "[role=menuitem]"],
  ["sidebar.menu.connectPhone", "[role=menuitem]"],
  ["sidebar.nav.publishedApps", "[role=menuitem]"],
  ["announcements.title", "[role=menuitem]"],
  ["botPanel.tab.computer", "[role=tab]"],
  ["canvas.computers", "button"],
  ["canvas.showComputers", "button"],
  ["engineSetup.serverUpdate", "button"],
  ["engineSetup.engineBrowser.start", "button"],
  ["engineSetup.chatgpt.start", "button"],
  ["model.addApiKeys", "button, [role=menuitem]"],
  ["botPanel.avatar.tabGenerate", "button"],
  ["automations.newBox.whenAppEvent", "[role=radio]"],
  ["automations.recipes.open", "button"],
  ["call.live.callWith", "button"],
  ["call.turns.callName", "button"],
  ["call.turns.unavailable", "button"],
  ["call.group.start", "button"],
  ["call.mode.menu", "button"],
  ["call.mode.turns", "[role=menuitem]"],
  ["call.mode.live", "[role=menuitem]"],
  ["chat.speak.read", "button, [role=menuitem]"],
  ["chat.speak.needsKey", "button, [role=menuitem]"],
  ["chat.speak.needsSetup", "button, [role=menuitem]"],
  ["chat.speak.needsVoice", "button, [role=menuitem]"],
];
/** Cards with an id of their own. The Environment's tools are updated in Lazurio's settings. */
const OFF_CARDS = ["cli-update-title"];
/** A bot has no computer of its own to watch; the Environment's is one for all. */
const OFF_PANELS = ['[data-panel-card="computer"]'];
/** Connections with a key of their own, one card for each service, and what a call uses. */
const OFF_CONNECTIONS = ['[data-settings-block^="images-"]', '[data-settings-block^="videos-"]', "[data-live-call-voice]", "[data-may-call-phone]", "section:has(> [role=group] > [data-call-mode])", 'section:has(> [data-bot-choices="calls"])'];

/** Parts of a settings page, by the marks upstream gives them. A switch stands in a row, and the whole row goes. */
export const offParts = (): string[] => [...OFF_BLOCKS].flatMap((id) => [`[data-settings-block="${id}"]`, `[data-settings-group="${id}"]`, `[data-glance="${id}"]`, `[data-sidebar-nav="${id}"]`, `[data-import-section="${id}"]`, `[data-setting-row]:has([data-feature-switch="${id}"])`]);

/** What the main bot offers to set up under its introduction. */
export const offSteps = (): string[] => [...OFF_STEPS].map((id) => `[data-helper-step="${id}"]`);

/** The main bot can be renamed, never put away: people would lose the one place to ask. */
export const PUT_AWAY = ["[data-default-bot-hide]", "[data-default-bot-demote]", '[data-panel-row="default-bot-hide"]', '[data-bot-action="hide"]', "[data-setting-row]:has([data-default-bot-shown])"];

const MARK = "data-lazurio-off";
const CANDIDATE = "button, [role=menuitem], [role=tab], [role=radio]";
/** The Platform's screens (LazurioScreens.tsx) can share a name with what is off, such as Apps. */
const OURS = '[data-menu-key^="lazurio-"], [data-lazurio-open]';

/** A label with a place for a name in it, such as "Sign in to {name}", is known by the words around the name. */
const known = (labels: ReadonlyMap<string, string>, name: string): string | undefined => {
  const exact = labels.get(name);
  if (exact !== undefined) return exact;
  for (const [label, where] of labels) {
    const at = label.indexOf("{"), to = label.indexOf("}");
    if (at >= 0 && name.length > label.length - (to - at + 1) && name.startsWith(label.slice(0, at)) && name.endsWith(label.slice(to + 1))) return where;
  }
  return undefined;
};

export function hideOffControls(root: ParentNode, labels: ReadonlyMap<string, string>): void {
  const all = root instanceof Element && root.matches(CANDIDATE) ? [root, ...root.querySelectorAll(CANDIDATE)] : [...root.querySelectorAll(CANDIDATE)];
  for (const element of all) {
    const name = element.getAttribute("aria-label") ?? (element.textContent ?? "").trim();
    const where = known(labels, name);
    element.toggleAttribute(MARK, where !== undefined && element.matches(where) && !element.matches(OURS));
  }
}

export function startOffControls(): void {
  if (!layerOn()) return;
  const style = document.createElement("style");
  style.textContent = [`[${MARK}]`, ...OFF_CARDS.map((id) => `[aria-labelledby~="${id}"]`), ...offParts(), ...offSteps(), ...OFF_PANELS, ...OFF_CONNECTIONS, ...PUT_AWAY].join(",") + "{display:none!important}";
  document.head.append(style);
  let labels = new Map<string, string>();
  const read = () => { labels = new Map(OFF_CONTROLS.map(([key, where]) => [t(key), where])); hideOffControls(document, labels); };
  read();
  subscribeLocale(read);
  // Runs before the browser paints what was just added, so nothing flashes.
  new MutationObserver((changes) => {
    for (const change of changes) {
      const target = change.target instanceof Element ? change.target : change.target.parentElement;
      if (change.type !== "childList") { const control = target?.closest(CANDIDATE); if (control) hideOffControls(control, labels); continue; }
      for (const node of change.addedNodes) if (node instanceof Element) hideOffControls(node, labels);
    }
  }).observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["aria-label"] });
}

startOffControls();
