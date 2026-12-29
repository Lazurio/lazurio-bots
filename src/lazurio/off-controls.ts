// The few buttons that would open what is off. Their addresses refuse anyway (shared/lazurio/areas.ts); here they are taken
// out of sight. They are found by the key of their label, so upstream's components stay untouched and any language works.
// off-controls.test.ts fails when a key leaves upstream's texts, so a renamed button does not come back unseen.
import { layerOn, OFF_BLOCKS } from "../../shared/lazurio/areas";
import { subscribeLocale, t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";

/** Label → where it may stand. A menu item can be named by an ordinary word, a plain button cannot. */
export const OFF_CONTROLS: ReadonlyArray<readonly [LocaleKey, "button" | "[role=menuitem]" | "[role=tab]"]> = [
  ["sidebar.connectApps", "button"],
  ["chat.botScreen", "button"],
  ["botPanel.apps.connect", "button"],
  ["botPanel.apps.connectAnother", "button"],
  ["sidebar.nav.connectedApps", "[role=menuitem]"],
  ["sidebar.menu.connectPhone", "[role=menuitem]"],
  ["sidebar.nav.publishedApps", "[role=menuitem]"],
  ["announcements.title", "[role=menuitem]"],
  ["botPanel.tab.computer", "[role=tab]"],
];
/** Cards with an id of their own. The Environment's tools are updated in Lazurio's settings. */
const OFF_CARDS = ["cli-update-title"];

/** Parts of a settings page, by the marks upstream gives them. A switch stands in a row, and the whole row goes. */
export const offParts = (): string[] => [...OFF_BLOCKS].flatMap((id) => [`[data-settings-block="${id}"]`, `[data-settings-group="${id}"]`, `[data-glance="${id}"]`, `[data-import-section="${id}"]`, `[data-setting-row]:has([data-feature-switch="${id}"])`]);

const MARK = "data-lazurio-off";
const CANDIDATE = "button, [role=menuitem], [role=tab]";

export function hideOffControls(root: ParentNode, labels: ReadonlyMap<string, string>): void {
  const all = root instanceof Element && root.matches(CANDIDATE) ? [root, ...root.querySelectorAll(CANDIDATE)] : [...root.querySelectorAll(CANDIDATE)];
  for (const element of all) {
    const name = element.getAttribute("aria-label") ?? (element.textContent ?? "").trim();
    const where = labels.get(name);
    element.toggleAttribute(MARK, where !== undefined && element.matches(where));
  }
}

export function startOffControls(): void {
  if (!layerOn()) return;
  const style = document.createElement("style");
  style.textContent = [`[${MARK}]`, ...OFF_CARDS.map((id) => `[aria-labelledby~="${id}"]`), ...offParts()].join(",") + "{display:none!important}";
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
