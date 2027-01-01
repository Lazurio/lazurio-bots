import { createElement, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { AppWindow, CircleDot, FolderOpen, Plug, Settings } from "lucide-react";

import { layerOn } from "../../shared/lazurio/areas";
import { cn } from "@/lib/cn";
import { useActiveLocale } from "@/lib/use-active-locale";
import { leaveScreens, loadShell, openPlace, SCREENS, sectionOf, sectionsHere, useApprovals, usePlace, type Place, type Screen, type Section } from "./screens";

/** The shell's own names, in the two languages it speaks. */
const NAMES: Record<"cs" | "en", Record<Screen | "group" | "approvals" | "silent" | "retry", string>> = {
  cs: { group: "Prostředí", approvals: "Schvalování", apps: "Aplikace", files: "Soubory", connections: "Napojení", settings: "Nastavení Prostředí",
    silent: "Lazurio tuto část nenabídlo. Možná se změnil váš přístup, nebo Lazurio neodpovídá.", retry: "Zkusit znovu" },
  en: { group: "Environment", approvals: "Approvals", apps: "Apps", files: "Files", connections: "Integrations", settings: "Environment settings",
    silent: "Lazurio did not offer this part. Your access may have changed, or Lazurio is not responding.", retry: "Try again" },
};
/** The shell's elements take these colours of the app around them, so they follow every theme of Bots. */
const SHELL_LOOK = {
  "--lazurio-surface": "transparent", "--lazurio-ink": "var(--color-ink)", "--lazurio-ink-muted": "var(--color-ink-secondary)", "--lazurio-line": "var(--color-edge)",
  "--lazurio-hover": "var(--color-raised-hover)", "--lazurio-selected": "var(--color-raised)", "--lazurio-raised": "var(--color-card)", "--lazurio-focus": "var(--color-focus)",
} as CSSProperties;
/** And a screen these, by the names it shares with Chat (`screenThemeRoles` of the Platform). */
const SCREEN_LOOK = {
  ...SHELL_LOOK, outline: "none", colorScheme: "var(--code-color-scheme)", "--lazurio-surface": "var(--color-app)",
  "--background": "var(--color-app)", "--foreground": "var(--color-ink)", "--card": "var(--color-card)", "--card-foreground": "var(--color-ink)", "--popover": "var(--color-card)", "--popover-foreground": "var(--color-ink)",
  "--muted": "var(--color-inset)", "--muted-foreground": "var(--color-ink-secondary)", "--accent": "var(--color-raised-hover)", "--accent-foreground": "var(--color-ink)", "--secondary": "var(--color-raised)", "--secondary-foreground": "var(--color-ink)",
  "--border": "var(--color-hairline)", "--input": "var(--color-hairline)", "--ring": "var(--color-focus)", "--primary": "var(--color-accent)", "--primary-foreground": "var(--color-accent-ink)", "--destructive": "var(--color-danger)", "--destructive-foreground": "var(--color-danger-ink)",
} as CSSProperties;
/** As Chat calls them. */
const PARTS: Record<"cs" | "en", Record<Section, string>> = {
  cs: { start: "Začínáme", environment: "Prostředí", agents: "Komunikace agentů", skills: "Skilly", devices: "Telefon a počítač", vault: "Trezor", account: "Účet", theme: "Vzhled Prostředí" },
  en: { start: "Getting started", environment: "Environment", agents: "Agent communication", skills: "Skills", devices: "Phone and computer", vault: "Vault", account: "Account", theme: "Environment theme" },
};
/** Followed, not read once: the page learns its language a moment after it is drawn. */
const useSpoken = (): "cs" | "en" => useActiveLocale().startsWith("cs") ? "cs" : "en";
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
  const language = useSpoken(), words = NAMES[language];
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
  const name = words[place.screen];
  return (
    <section data-lazurio-screen={place.screen} aria-label={name} className="flex min-h-0 min-w-0 flex-1 flex-col bg-app">
      {/* On a phone upstream's way back to the list floats in this corner; the screen starts under it. */}
      <div className="hidden h-16 shrink-0 items-center justify-center px-14 max-md:flex"><h1 className="truncate text-[15px] font-medium text-ink">{name}</h1></div>
      {shell === "ready" && place.screen === "settings" && <SettingsParts at={place.at} />}
      {shell === "ready" ? createElement("lazurio-screen", { ref: element, tabIndex: -1, screen: place.screen, at: place.at, lang: language,
        ...(phone ? { phone: "" } : {}), class: "block min-h-0 flex-1", style: SCREEN_LOOK })
        : <div role={shell === "silent" ? "alert" : "status"} className="m-auto flex max-w-[44ch] flex-col items-center gap-3 p-6 text-center text-[14px] text-ink-secondary">
          {shell === "silent" ? <><p>{words.silent}</p><button type="button" className="ui-button" onClick={() => setShell("waiting")}>{words.retry}</button></> : name}
        </div>}
    </section>
  );
}

/** Which part of the Environment's settings shows. On a narrow screen the row scrolls. */
function SettingsParts({ at }: { at: string }) {
  const language = useSpoken(), words = NAMES[language];
  const parts = sectionsHere(), shown = sectionOf(at), row = useRef<HTMLElement>(null);
  useEffect(() => { row.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "nearest" }); }, [shown]);
  if (parts.length === 0) return null;
  return (
    <nav ref={row} aria-label={words.settings} data-lazurio-parts="" className="flex shrink-0 gap-1 overflow-x-auto border-b border-edge px-4 py-2 [scrollbar-width:none]">
      {parts.map((part) => (
        <button key={part} type="button" aria-current={part === shown ? "page" : undefined} onClick={() => openPlace({ screen: "settings", at: part === "start" ? "" : part })}
          className={cn("shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-[13px] transition-colors motion-reduce:transition-none touch:min-h-11", part === shown ? "bg-raised font-medium text-ink" : "text-ink-secondary hover:bg-ink/[0.06] hover:text-ink")}>
          {PARTS[language][part]}
        </button>
      ))}
    </nav>
  );
}

/** The same on a phone, where upstream keeps its tools in a menu under the list. */
export function useLazurioTools(): { key: string; label: string; icon: ReactNode; active: boolean; onSelect: () => void }[] {
  const place = usePlace(), names = NAMES[useSpoken()], approvals = useApprovals();
  if (!layerOn()) return [];
  const inChat = approvals ? [{ key: "lazurio-approvals", label: names.approvals, icon: <CircleDot size={18} />, active: false, onSelect: () => location.assign(approvals) }] : [];
  return [...inChat, ...SCREENS.map((screen) => { const Icon = ICONS[screen]; return { key: `lazurio-${screen}`, label: names[screen], icon: <Icon size={18} />, active: place?.screen === screen, onSelect: () => openPlace({ screen, at: "" }) }; })];
}

/** The product's name at the top of the sidebar, which leads to Lazurio Chat. The shell draws it and knows whether there is a Chat. */
export function LazurioHead({ iconsOnly }: { iconsOnly: boolean }) {
  const language = useSpoken();
  useEffect(() => { if (layerOn()) loadShell().catch(() => undefined); }, []);
  if (!layerOn() || iconsOnly) return null;
  return <div data-lazurio-head="" className="relative z-30 shrink-0 px-3 pt-2 empty:hidden">{createElement("lazurio-product", { active: "automate", lang: language, class: "block", style: SHELL_LOOK })}</div>;
}

/** The Environment's screens in the sidebar, in Simple and in Advanced mode alike. */
export function LazurioNav({ iconsOnly }: { iconsOnly: boolean }) {
  const place = usePlace(), names = NAMES[useSpoken()], approvals = useApprovals();
  if (!layerOn()) return null;
  const row = cn("flex min-h-9 items-center rounded-xl text-ink transition-colors focus-visible:-outline-offset-2 motion-reduce:transition-none touch:min-h-11", iconsOnly ? "mx-auto size-[46px] justify-center" : "w-full gap-2 px-3 py-1.5 text-start");
  return (
    <nav data-lazurio-nav="" aria-label={names.group} className="flex flex-col gap-0.5 px-2 py-1">
      {approvals && <a href={approvals} data-lazurio-open="approvals" aria-label={iconsOnly ? names.approvals : undefined} title={iconsOnly ? names.approvals : undefined} className={cn(row, "hover:bg-ink/[0.06]")}>
        <CircleDot size={iconsOnly ? 20 : 16} className="shrink-0 text-ink-secondary" />
        {!iconsOnly && <span className="flex-1 truncate text-[14px] leading-5">{names.approvals}</span>}
      </a>}
      {SCREENS.map((screen) => {
        const Icon = ICONS[screen], active = place?.screen === screen;
        return (
          <button key={screen} type="button" data-lazurio-open={screen} aria-current={active ? "page" : undefined} aria-label={iconsOnly ? names[screen] : undefined} title={iconsOnly ? names[screen] : undefined}
            onClick={() => openPlace({ screen, at: "" })}
            className={cn(row, active ? "bg-raised" : "hover:bg-ink/[0.06]")}>
            <Icon size={iconsOnly ? 20 : 16} className={cn("shrink-0", active ? "text-accent" : "text-ink-secondary")} />
            {!iconsOnly && <span className="flex-1 truncate text-[14px] leading-5">{names[screen]}</span>}
          </button>
        );
      })}
    </nav>
  );
}
