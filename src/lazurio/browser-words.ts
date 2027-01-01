import { useActiveLocale } from "@/lib/use-active-locale";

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
      failedTitle: "Karty se nepodařilo načíst",
      failedBody: "Bots se na ně zeptají za chvíli znovu, nebo to zkuste hned.",
      retry: "Zkusit znovu",
      czech: true,
      unavailableTitle: "Prohlížeč není k dispozici",
      unavailableBody: "Prohlížeč Prostředí teď není k dispozici. Karty bota se tu ukážou, až zase bude.",
      frame: "Karta prohlížeče Prostředí",
      showTab: "Ukázat kartu",
      typeThere: "Heslo, kód i údaje o kartě pište jen do té stránky, nikdy do chatu.",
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
      failedTitle: "The tabs could not be loaded",
      failedBody: "Bots asks again in a moment, or you can try now.",
      retry: "Try again",
      czech: false,
      unavailableTitle: "Browser unavailable",
      unavailableBody: "The Environment browser is not available right now. The bot's tabs show here once it is.",
      frame: "Environment browser tab",
      showTab: "Show the tab",
      typeThere: "Type a password, a code or card details only into that page, never into the chat.",
      ownBrowser: "Sign in in your own browser. The Environment browser never holds a Lazurio account.",
      openOwnBrowser: "Open in your own browser",
    };

/** The panel's words, in the two languages of the shell. */
export const useBrowserWords = () => browserWords(useActiveLocale().startsWith("cs"));
