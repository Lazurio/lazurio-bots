// The ways into a bot's panel of the Environment's browser, taken over from Lazurio's older MausBot (DEV-6673; root decisions
// 0191 and 0195). A plain click on a link to a tab of this Environment's view opens the panel on it, and the bot then holds it.
// The panel opens by itself, where it sits beside the chat, on a tab the bot has just opened. Its tabs are in BrowserPanel.tsx.
import { lazy, Suspense, useCallback, useEffect } from "react";

import {
  botBrowserStrip,
  fetchBotBrowserStrip,
  forgetBrowserPanelBot,
  requestBrowserTab,
  stripHolds,
  takeAnnouncedTabs,
  useAnnouncedTabs,
  useBrowserPanelBotId,
  viewTabOfLink,
} from "./browser-panel";
import { api, type Bot } from "@/state/store";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { layerOn } from "../../shared/lazurio/areas";

/** Opens the bot's panel on its browser, on `tabId` when given. */
export function useOpenBrowserTab(botId: string) {
  const dispatch = useStoreDispatch();
  return useCallback((tabId?: string) => {
    if (tabId) requestBrowserTab(botId, tabId);
    dispatch({ type: "toggleComputer", open: true });
  }, [botId, dispatch]);
}

const isPlainPrimaryClick = (event: MouseEvent) =>
  event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && !event.defaultPrevented;

/** Where the panel sits beside the chat rather than over it: only there does it open by itself. */
const panelBesideChat = () => typeof window.matchMedia !== "function" || window.matchMedia("(min-width: 768px)").matches;

/**
 * ChatView's and GroupView's one hook, for the bots the chat shows (one, or a room's members): reads their strips
 * (so a link knows this Environment's view), opens the panel on a tab of this Environment's view a plain click asks
 * for, which the chat's bot then holds, and by itself on a tab a bot's session newly opened. In a room a link opens only a tab a member already holds.
 */
export function useLazurioBrowserPanel(botIds: readonly string[]): void {
  const dispatch = useStoreDispatch();
  const key = botIds.join(",");
  const open = useCallback((botId: string, tabId: string) => {
    requestBrowserTab(botId, tabId);
    dispatch({ type: "toggleComputer", open: true });
  }, [dispatch]);

  useEffect(() => {
    for (const botId of key.split(",").filter(Boolean)) void fetchBotBrowserStrip(botId, api).catch(() => {});
  }, [key]);

  useEffect(() => {
    const ids = key.split(",").filter(Boolean);
    const onClick = (event: MouseEvent) => {
      if (!isPlainPrimaryClick(event) || !(event.target instanceof Element)) return;
      const link = event.target.closest("a[href]");
      if (!(link instanceof HTMLAnchorElement) || link.hasAttribute("data-lazurio-own-browser")) return;
      const room = ids.length > 1;
      const target = ids.map((botId) => ({ botId, tabId: viewTabOfLink(link.href, botBrowserStrip(botId)) }))
        .find(({ botId, tabId }) => tabId !== null && (!room || stripHolds(botBrowserStrip(botId), tabId)));
      if (!target?.tabId) return;
      event.preventDefault();
      event.stopPropagation();
      open(target.botId, target.tabId);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [key, open]);

  const announced = useAnnouncedTabs();
  useEffect(() => {
    const taken = takeAnnouncedTabs(new Set(key.split(",").filter(Boolean)));
    const last = taken.at(-1);
    if (last && panelBesideChat()) open(last.botId, last.tabId);
  }, [announced, key, open]);
}

/** The panel holds files, routines and data too, so the first load of the app leaves it out. */
const LazurioBrowserPanel = lazy(() => import("./BrowserPanel").then((module) => ({ default: module.LazurioBrowserPanel })));

/** Whether a room shows a member's panel, so the app makes room for it and a phone's Back closes it. */
export function useRoomBrowser(memberIds: readonly string[] | undefined, open: boolean): boolean {
  const asked = useBrowserPanelBotId();
  return layerOn() && open && asked !== null && memberIds?.includes(asked) === true;
}

/** Stands beside the panel in the app: the panel of the bot in view when it is open, and what opens it. */
export function LazurioBrowser({ bot, botIds, open }: { bot: Bot | null | undefined; botIds: readonly string[]; open: boolean }) {
  useLazurioBrowserPanel(botIds);
  // A room has no bot in view: the panel is the member's whose tab a link, a card or a new window asked for.
  const asked = useBrowserPanelBotId();
  const member = useStoreSelector((state) => !bot && asked && botIds.includes(asked) ? state.bots.find(({ id }) => id === asked) : undefined);
  useEffect(() => { if (!open) forgetBrowserPanelBot(); }, [open]);
  const shown = bot ?? member;
  return open && shown ? <Suspense fallback={null}><LazurioBrowserPanel key={`computer:${shown.id}`} bot={shown} /></Suspense> : null;
}
