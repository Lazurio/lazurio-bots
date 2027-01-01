// The card of a step a bot hands to the person (server/lazurio/handoffs.ts). Upstream's card leads to a live picture of the bot's own
// browser and offers to save a login with the bot; both are off here. This one leads to the bot's tab in the panel Browser, or, for a
// page with a Lazurio account, to the person's own browser. Its look, its words, its answer and its end are upstream's.
import { useState } from "react";
import { Check, ExternalLink, Globe, Loader2, LockKeyhole, RefreshCw } from "lucide-react";

import { lazurioAccountSite, type BrowserHandoff } from "../../shared/lazurio/browser";
import { isHandoff } from "../../shared/sign-in-request";
import { ASK_DARK_PRIMARY, ASK_QUIET_BUTTON, ASK_SECONDARY_BUTTON, AskCard, AskError, returnFocusToComposer } from "@/components/AskCard";
import { HandoffSettledRow } from "@/components/HandoffCard";
import { cn } from "@/lib/cn";
import { handoffEnd, handoffPlaceLabel, handoffSummary, handoffTitle } from "@/lib/handoff";
import { t } from "@/lib/i18n";
import { answerSignIn } from "@/lib/sign-in";
import type { Message } from "@/state/store";
import { useStoreSource } from "@/state/store-select";
import { askForBrowserPanel, requestBrowserTab } from "./browser-panel";
import { useBrowserWords } from "./browser-words";

export function LazurioHandoffCard({ botId, botName, threadId, message, onSettled }: {
  botId: string;
  botName: string;
  threadId: string;
  message: Message;
  onSettled?: () => void;
}) {
  const store = useStoreSource();
  const words = useBrowserWords();
  const card = message.signIn! as NonNullable<Message["signIn"]> & BrowserHandoff;
  const [pending, setPending] = useState<"done" | "cancel" | null>(null);
  const [failed, setFailed] = useState(false);
  const end = handoffEnd(card);
  const instruction = isHandoff(card) ? card.instruction! : card.site;

  const answer = async (choice: "done" | "cancel") => {
    if (pending) return;
    setPending(choice);
    setFailed(false);
    try {
      await answerSignIn({ botId, threadId, messageId: message.id, place: card.place }, choice);
      onSettled?.();
      returnFocusToComposer();
    } catch {
      setFailed(true);
    } finally {
      setPending(null);
    }
  };

  if (end) {
    const error = failed ? t("handoff.error") : card.error;
    const retry = (end === "done" || end === "skipped") && !card.resumed && error ? (
      <button type="button" onClick={() => void answer(end === "done" ? "done" : "cancel")} disabled={pending !== null} className={cn(ASK_QUIET_BUTTON, "text-accent-text")}>
        {pending ? <Loader2 size={14} className="motion-safe:animate-spin" /> : <RefreshCw size={14} />}
        {t("signIn.retry")}
      </button>
    ) : undefined;
    return <HandoffSettledRow place="browser" summary={handoffSummary(end, instruction)} action={retry} error={retry ? error : undefined} />;
  }

  const own = !card.tab && lazurioAccountSite(card.url);
  const showTab = () => {
    const { groups, selectedId, activeView } = store.getState();
    // In a room the panel opens beside the room; from the inbox the conversation that asked comes first.
    const chat = groups.find((group) => group.threadId === threadId || group.tasks?.some((task) => task.threadId === threadId))?.id ?? botId;
    if (selectedId !== chat || activeView !== "chat") store.dispatch({ type: "select", id: chat });
    if (card.tab) requestBrowserTab(botId, card.tab);
    else askForBrowserPanel(botId);
    store.dispatch({ type: "toggleComputer", open: true });
  };
  const minutes = card.expiresAt ? Math.max(1, Math.ceil((card.expiresAt - Date.now()) / 60_000)) : null;

  return (
    <AskCard
      ariaLabel={t("handoff.cardLabel", { name: botName, instruction })}
      kicker={{ icon: <Globe />, label: handoffPlaceLabel("browser"), meta: minutes !== null && minutes <= 30 ? t("handoff.minutesLeft", { minutes }) : undefined }}
      title={handoffTitle(card.need)}
      subtitle={<>
        <bdi dir="auto">{instruction}</bdi>
        {own && <p className="mt-2">{words.ownBrowser}</p>}
        {card.need === "captcha" && <p className="mt-2 font-medium text-ink">{t("handoff.captchaWarning")}</p>}
      </>}
      footer={<>
        <button type="button" onClick={() => void answer("cancel")} disabled={pending !== null} aria-busy={pending === "cancel" || undefined}
          title={t("handoff.skipHint", { name: botName })} className={ASK_SECONDARY_BUTTON}>
          {pending === "cancel" && <Loader2 size={14} className="motion-safe:animate-spin" />}
          {t("handoff.skip")}
        </button>
        <button type="button" onClick={() => void answer("done")} disabled={pending !== null} aria-busy={pending === "done" || undefined} className={ASK_SECONDARY_BUTTON}>
          {pending === "done" ? <Loader2 size={14} className="motion-safe:animate-spin" /> : <Check size={14} />}
          {t("handoff.done")}
        </button>
        {own ? (
          <a href={card.url} target="_blank" rel="noopener noreferrer" data-lazurio-own-browser className={ASK_DARK_PRIMARY}>
            <ExternalLink size={14} /> {words.openOwnBrowser}
          </a>
        ) : (
          <button type="button" onClick={showTab} disabled={pending !== null} data-lazurio-show-tab className={ASK_DARK_PRIMARY}>
            <Globe size={14} /> {words.showTab}
          </button>
        )}
      </>}
    >
      {(card.need === "sign_in" || card.need === "payment") && (
        <p className="flex items-center gap-1 text-[12px] text-ink-tertiary"><LockKeyhole size={11} aria-hidden="true" className="shrink-0" /> {words.typeThere}</p>
      )}
      {failed && <AskError>{t("handoff.error")}</AskError>}
    </AskCard>
  );
}
