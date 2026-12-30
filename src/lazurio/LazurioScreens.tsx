import { createElement, useEffect, useRef, useState, type ReactNode } from "react";
import { AppWindow, FolderOpen, Plug, Settings } from "lucide-react";

import { layerOn } from "../../shared/lazurio/areas";
import { cn } from "@/lib/cn";
import { activeLocale } from "@/lib/i18n";
import { leaveScreens, loadShell, openPlace, SCREENS, usePlace, type Place, type Screen } from "./screens";

/** The shell's own names, in the two languages it speaks. */
const NAMES: Record<"cs" | "en", Record<Screen | "group" | "silent" | "retry", string>> = {
  cs: { group: "Prostředí", apps: "Aplikace", files: "Soubory", connections: "Napojení", settings: "Nastavení Prostředí",
    silent: "Lazurio tuto část nenabídlo. Možná se změnil váš přístup, nebo Lazurio neodpovídá.", retry: "Zkusit znovu" },
  en: { group: "Environment", apps: "Apps", files: "Files", connections: "Integrations", settings: "Environment settings",
    silent: "Lazurio did not offer this part. Your access may have changed, or Lazurio is not responding.", retry: "Try again" },
};
const words = () => NAMES[activeLocale().startsWith("cs") ? "cs" : "en"];
const ICONS = { apps: AppWindow, files: FolderOpen, connections: Plug, settings: Settings };

/** The screen the address names, or null while upstream's own page shows. `shown` is what upstream shows: when it changes, a person went back to it. */
export function useLazurioPlace(shown: string, hideList: () => void): Place | null {
  const place = usePlace(), under = useRef(shown);
  // Bots that load after a reload, or a thread moved by another tab, change it too: only what a person has just done counts.
  useEffect(() => { if (under.current !== shown) { under.current = shown; if (navigator.userActivation?.isActive !== false) leaveScreens(); } }, [shown]);
  const screen = place?.screen;
  useEffect(() => { if (screen) hideList(); }, [screen, hideList]);
  // The chat that is open under a screen changes nothing when it is chosen again, so the click itself brings it back.
  useEffect(() => {
    if (!place) return;
    const back = (event: MouseEvent) => { const target = event.target as Element | null; if (target?.closest?.("aside a, aside button") && !target.closest("[data-lazurio-nav]")) leaveScreens(); };
    document.addEventListener("click", back);
    return () => document.removeEventListener("click", back);
  }, [place]);
  return layerOn() ? place : null;
}

export function LazurioScreen({ place }: { place: Place }) {
  const [shell, setShell] = useState<"waiting" | "ready" | "silent">(() => customElements.get("lazurio-screen") ? "ready" : "waiting");
  const element = useRef<HTMLElement>(null), phone = window.matchMedia("(max-width: 767px)").matches;
  useEffect(() => {
    if (shell !== "waiting") return;
    const late = setTimeout(() => setShell("silent"), 8_000);
    void loadShell().then(() => setShell(customElements.get("lazurio-screen") ? "ready" : "silent"), () => setShell("silent")).finally(() => clearTimeout(late));
    return () => clearTimeout(late);
  }, [shell]);
  useEffect(() => {
    const node = element.current;
    const said = (event: Event) => {
      const detail = (event as CustomEvent<{ kind: string; at?: string }>).detail;
      if (detail.kind === "navigate") openPlace({ screen: place.screen, at: detail.at ?? "" });
      else if (detail.kind === "close") leaveScreens();
    };
    node?.addEventListener("lazurio-screen", said);
    node?.focus({ preventScroll: true });
    return () => node?.removeEventListener("lazurio-screen", said);
  }, [shell, place.screen]);
  const name = words()[place.screen];
  return (
    <section data-lazurio-screen={place.screen} aria-label={name} className="flex min-h-0 min-w-0 flex-1 flex-col bg-app">
      {/* On a phone upstream's way back to the list floats in this corner; the screen starts under it. */}
      <div className="hidden h-16 shrink-0 items-center justify-center px-14 max-md:flex"><h1 className="truncate text-[15px] font-medium text-ink">{name}</h1></div>
      {shell === "ready" ? createElement("lazurio-screen", { ref: element, tabIndex: -1, screen: place.screen, at: place.at, lang: activeLocale().startsWith("cs") ? "cs" : "en",
        ...(phone ? { phone: "" } : {}), class: "block min-h-0 flex-1 outline-none" })
        : <div role={shell === "silent" ? "alert" : "status"} className="m-auto flex max-w-[44ch] flex-col items-center gap-3 p-6 text-center text-[14px] text-ink-secondary">
          {shell === "silent" ? <><p>{words().silent}</p><button type="button" className="ui-button" onClick={() => location.reload()}>{words().retry}</button></> : name}
        </div>}
    </section>
  );
}

/** The same on a phone, where upstream keeps its tools in a menu under the list. */
export function useLazurioTools(): { key: string; label: string; icon: ReactNode; active: boolean; onSelect: () => void }[] {
  const place = usePlace(), names = words();
  if (!layerOn()) return [];
  return SCREENS.map((screen) => { const Icon = ICONS[screen]; return { key: `lazurio-${screen}`, label: names[screen], icon: <Icon size={18} />, active: place?.screen === screen, onSelect: () => openPlace({ screen, at: "" }) }; });
}

/** The Environment's screens in the sidebar, in Simple and in Advanced mode alike. */
export function LazurioNav({ iconsOnly }: { iconsOnly: boolean }) {
  const place = usePlace(), names = words();
  if (!layerOn()) return null;
  return (
    <nav data-lazurio-nav="" aria-label={names.group} className="flex flex-col gap-0.5 px-2 py-1">
      {SCREENS.map((screen) => {
        const Icon = ICONS[screen], active = place?.screen === screen;
        return (
          <button key={screen} type="button" data-lazurio-open={screen} aria-current={active ? "page" : undefined} aria-label={iconsOnly ? names[screen] : undefined} title={iconsOnly ? names[screen] : undefined}
            onClick={() => openPlace({ screen, at: "" })}
            className={cn("flex min-h-9 items-center rounded-xl text-ink transition-colors focus-visible:-outline-offset-2 motion-reduce:transition-none touch:min-h-11", iconsOnly ? "mx-auto size-[46px] justify-center" : "w-full gap-2 px-3 py-1.5 text-start", active ? "bg-raised" : "hover:bg-ink/[0.06]")}>
            <Icon size={iconsOnly ? 20 : 16} className={cn("shrink-0", active ? "text-accent" : "text-ink-secondary")} />
            {!iconsOnly && <span className="flex-1 truncate text-[14px] leading-5">{names[screen]}</span>}
          </button>
        );
      })}
    </nav>
  );
}
