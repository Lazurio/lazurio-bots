// What a person's search finds in the archive (server/lazurio/archive.ts): finished automatic work that left the live history to keep it
// short. It stands below upstream's own hits and opens to be read, for nothing goes on there. Who may not read it is shown nothing.
import { useEffect, useRef, useState } from "react";
import { Archive, GitBranch, Loader2, X } from "lucide-react";
import { BotAvatar } from "@/components/Avatar";
import { ChatMarkdown } from "@/components/ChatMarkdown";
import { Layer } from "@/components/Layer";
import { useModalDialog } from "@/hooks/use-modal-dialog";
import { activeLocale, t } from "@/lib/i18n";
import { serverFetch } from "@/lib/relay-server";
import { useActiveLocale } from "@/lib/use-active-locale";
import { useStoreSelector } from "@/state/store-select";
import { ARCHIVE_ADDRESS, type ArchivedConversation, type ArchiveHit } from "../../shared/lazurio/archive";
import { layerOn } from "../../shared/lazurio/areas";

export const archiveWords = (czech: boolean) => czech
  ? { heading: "V archivu", about: "Dokončená automatická práce, která už není v živé historii.", readOnly: "Archivovaná konverzace, jen ke čtení", failed: "V archivu se teď nepodařilo hledat.", unread: "Konverzaci se nepodařilo načíst.", you: "Zadání", other: "jiná verze odpovědi", empty: "Konverzace nemá žádný text.", files: (n: number) => n === 1 ? "Je u ní jeden soubor, uložený v archivu." : `Jsou u ní soubory uložené v archivu: ${n}.` }
  : { heading: "In the archive", about: "Finished automatic work that is no longer in the live history.", readOnly: "Archived conversation, read only", failed: "The archive could not be searched right now.", unread: "The conversation could not be loaded.", you: "Task", other: "another version of the answer", empty: "The conversation has no text.", files: (n: number) => n === 1 ? "It has one file, kept in the archive." : `Files kept in the archive: ${n}.` };
const useWords = () => archiveWords(useActiveLocale().startsWith("cs"));
/** A row has little room, so there the day stands without a year of its own when it is this one. */
const day = (at: number, short = false) => new Intl.DateTimeFormat(activeLocale(), !short ? { dateStyle: "medium" } : new Date(at).getFullYear() === new Date().getFullYear() ? { day: "numeric", month: "short" } : { dateStyle: "short" }).format(at);

/** An answer of the archive; null where this person may not ask it. */
async function ask<T>(path: string, signal: AbortSignal): Promise<T | null> {
  const res = await serverFetch(`${ARCHIVE_ADDRESS}${path}`, { signal });
  if (res.status === 401 || res.status === 403) return null;
  if (!res.ok) throw new Error(String(res.status));
  return await res.json() as T;
}
/** Undefined while it is on its way. */
function useAnswer<T>(path: string | null, delay: number): { value?: T | null; failed: boolean; again: () => void } {
  const [attempt, setAttempt] = useState(0), [got, setGot] = useState<{ path: string; value?: T | null; failed: boolean }>();
  useEffect(() => {
    if (!path) return;
    const stop = new AbortController();
    const timer = window.setTimeout(() => { ask<T>(path, stop.signal).then((value) => setGot({ path, value, failed: false }), () => { if (!stop.signal.aborted) setGot({ path, failed: true }); }); }, delay);
    return () => { stop.abort(); window.clearTimeout(timer); };
  }, [path, delay, attempt]);
  const now = got?.path === path ? got : undefined;
  return { value: now?.value, failed: now?.failed ?? false, again: () => { setGot(undefined); setAttempt((n) => n + 1); } };
}

export function ArchiveResults({ query }: { query: string }) {
  const words = useWords(), bots = useStoreSelector((state) => state.bots), [open, setOpen] = useState<ArchiveHit | null>(null);
  const { value, failed, again } = useAnswer<{ found: ArchiveHit[] }>(layerOn() ? `/search?q=${encodeURIComponent(query)}` : null, 250);
  if (!layerOn() || (!failed && !value?.found.length)) return null;
  return (
    <section aria-label={words.heading} className="mt-2 border-t border-hairline/40 pt-2">
      <div className="px-3 pb-1 text-[12px] font-medium text-ink-secondary" title={words.about}>{failed ? words.failed : `${words.heading} · ${value!.found.length}${value!.found.length === 20 ? "+" : ""}`}</div>
      {failed && <button type="button" className="ui-button ui-button-sm ms-3" onClick={again}>{t("common.tryAgain")}</button>}
      {value?.found.map((hit) => {
        const bot = bots.find((one) => one.id === hit.botId);
        return (
          <button key={hit.threadId} type="button" onClick={() => setOpen(hit)} className="flex w-full items-start gap-2.5 rounded-md px-3 py-2 text-start hover:bg-ink/[0.06] focus-visible:bg-ink/[0.06]">
            {bot ? <BotAvatar bot={bot} state="idle" size={26} animated={false} /> : <span className="flex size-[26px] shrink-0 items-center justify-center rounded-full bg-raised text-ink-secondary"><Archive size={14} aria-hidden="true" /></span>}
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline gap-1.5 text-[12px] text-ink-secondary">
                <span className="max-w-[55%] shrink-0 truncate font-medium text-ink" title={hit.botName}>{hit.botName}</span>
                <span className="min-w-0 truncate" title={hit.title}>· {hit.title}</span>
                <span className="ms-auto shrink-0 tabular-nums">{day(hit.createdAt, true)}</span>
              </span>
              {hit.snippet && <span dir="auto" className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-ink-secondary [overflow-wrap:anywhere]">{hit.snippet}</span>}
            </span>
          </button>
        );
      })}
      {open && <ArchivedDialog hit={open} onClose={() => setOpen(null)} />}
    </section>
  );
}

function ArchivedDialog({ hit, onClose }: { hit: ArchiveHit; onClose: () => void }) {
  const words = useWords(), dialog = useRef<HTMLDivElement>(null);
  const { value, failed, again } = useAnswer<ArchivedConversation>(`/${hit.threadId}/messages`, 0);
  useModalDialog(dialog, onClose);
  return (
    <Layer modal>
      <div className="ui-scrim fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
        <div ref={dialog} tabIndex={-1} role="dialog" data-look="dialog" aria-modal="true" aria-label={hit.title} className="popover-surface flex max-h-[85dvh] w-full max-w-[720px] flex-col overflow-hidden rounded-xl">
          <div className="flex items-start gap-3 border-b border-hairline/40 px-4 py-3">
            <div className="min-w-0 flex-1">
              <h2 className="text-[15px] font-semibold text-ink [overflow-wrap:anywhere]">{hit.title}</h2>
              <p className="mt-0.5 text-[12px] text-ink-secondary">{hit.botName} · {day(hit.createdAt)} · {words.readOnly}</p>
            </div>
            <button type="button" onClick={onClose} aria-label={t("common.close")} title={t("common.close")} className="ui-icon-button ui-button-ghost shrink-0 touch:min-h-10 touch:min-w-10"><X size={16} aria-hidden="true" /></button>
          </div>
          <div tabIndex={0} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
            {failed || value === null ? <div role="alert" className="py-6 text-center text-[13px] text-ink-secondary"><p>{words.unread}</p>{failed && <button type="button" className="ui-button ui-button-sm mt-3" onClick={again}>{t("common.tryAgain")}</button>}</div>
              : !value ? <div role="status" aria-label={t("chat.find.searching")} className="flex justify-center py-8 text-ink-secondary"><Loader2 size={18} aria-hidden="true" className="motion-safe:animate-spin" /></div>
              : <>
                {!value.messages.length && <p className="py-6 text-center text-[13px] text-ink-secondary">{words.empty}</p>}
                {value.messages.map((message) => (
                  <article key={message.id} className="border-b border-hairline/30 py-3 last:border-0">
                    <div className="mb-1 flex flex-wrap items-baseline gap-x-2 text-[12px] text-ink-secondary">
                      <span className="font-medium text-ink">{message.from ?? (message.role === "user" ? words.you : hit.botName)}</span>
                      <time dateTime={new Date(message.at).toISOString()} className="tabular-nums">{new Intl.DateTimeFormat(activeLocale(), { dateStyle: "short", timeStyle: "short" }).format(message.at)}</time>
                      {message.otherVersion && <span className="inline-flex items-center gap-1"><GitBranch size={12} aria-hidden="true" />{words.other}</span>}
                    </div>
                    <div dir="auto" className="text-[14px] leading-relaxed text-ink [overflow-wrap:anywhere]"><ChatMarkdown text={message.text} /></div>
                  </article>
                ))}
                {value.files > 0 && <p className="pt-3 text-[12px] text-ink-secondary">{words.files(value.files)}</p>}
              </>}
          </div>
        </div>
      </div>
    </Layer>
  );
}
