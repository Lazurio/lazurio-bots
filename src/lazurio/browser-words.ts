import { activeLocale } from "@/lib/i18n";

export const browserWords = (czech: boolean) => czech
  ? {
      browser: "Prohlížeč",
      files: "Soubory",
      routines: "Rutiny",
      data: "Data",
      newTab: "Nová karta",
      closeTab: "Zavřít kartu",
      undo: "Vrátit",
      newTabLater: "Nová karta se ukáže, až Prostředí nabídne svůj prohlížeč.",
      notKept: "Bot si tuto kartu neponechá.",
      notKeptBody: (full: boolean) => full
        ? "Bot má tolik karet, kolik smí. Zavře se 30 s poté, co ji nikdo nesleduje."
        : "Zavře se 30 s poté, co ji nikdo nesleduje.",
      tab: (n: number) => `Karta ${n}`,
      openAlone: "Otevřít samostatně",
      close: "Zavřít",
      loading: "Načítám…",
      czech: true,
      unavailableTitle: "Prohlížeč není k dispozici",
      unavailableBody: "Prohlížeč Prostředí teď není k dispozici. Karty bota se tu ukážou, až zase bude.",
      frame: "Karta prohlížeče Prostředí",
      showTab: "Ukázat kartu",
      ownBrowser: "Přihlaste se ve vlastním prohlížeči. Prohlížeč Prostředí účet Lazuria nikdy nedrží.",
      openOwnBrowser: "Otevřít ve vlastním prohlížeči",
    }
  : {
      browser: "Browser",
      files: "Files",
      routines: "Routines",
      data: "Data",
      newTab: "New tab",
      closeTab: "Close tab",
      undo: "Undo",
      newTabLater: "New tab shows once the Environment offers its browser.",
      notKept: "This bot does not keep this tab.",
      notKeptBody: (full: boolean) => full
        ? "The bot has as many tabs as it may. It closes 30 s after nobody views it."
        : "It closes 30 s after nobody views it.",
      tab: (n: number) => `Tab ${n}`,
      openAlone: "Open on its own",
      close: "Close",
      loading: "Loading…",
      czech: false,
      unavailableTitle: "Browser unavailable",
      unavailableBody: "The Environment browser is not available right now. The bot's tabs show here once it is.",
      frame: "Environment browser tab",
      showTab: "Show the tab",
      ownBrowser: "Sign in in your own browser. The Environment browser never holds a Lazurio account.",
      openOwnBrowser: "Open in your own browser",
    };

/** The panel's words, in the two languages of the shell. */
export const useBrowserWords = () => browserWords(activeLocale().startsWith("cs"));
