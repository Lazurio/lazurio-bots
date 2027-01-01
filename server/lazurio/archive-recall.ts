// A bot's own search (session_search) also finds what of its work went into the archive, and reads it there: after what is live, only its
// own, never in a room, whose people may see less than the bot. Upstream's route answers first, so who asks is settled when this adds.
import { layerOn } from "../../shared/lazurio/areas.ts";
import type { RouteHandler } from "../routes/table.ts";
import { readCopy, type ArchiveCopy } from "./archive-copy.ts";
import type { ArchivedTask } from "./archive.ts";
import type { ArchivedConversation } from "../../shared/lazurio/archive.ts";

export interface ArchiveReader { search(query: string, options: { botId?: string; limit?: number }): ArchivedTask[]; pathOf(threadId: string): string | undefined }
let reader: ArchiveReader | null = null;
export function archiveReadBy(archive: ArchiveReader): void { reader = archive; }

const READ_MAX = 8_000, AROUND = 120, plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
type Said = { messageId: string; at: number; role: string; text: string; from?: string; peer?: string };
/** A digest is what a bot reads of its own turn; a person reads only what was said. */
function said(copy: ArchiveCopy, kinds: readonly unknown[] = ["text", "digest"]): Said[] {
  return (copy.tables.messages ?? []).flatMap((row) => {
    if (!kinds.includes(row.kind) || typeof row.text !== "string" || typeof row.id !== "string") return [];
    const whole = JSON.parse(String(row.json)) as { from?: { name?: string }; peerAsk?: { name?: string } };
    return [{ messageId: row.id, at: Number(row.at), role: String(row.role), text: row.text, ...(whole.from?.name ? { from: whole.from.name } : {}), ...(whole.peerAsk?.name ? { peer: whole.peerAsk.name } : {}) }];
  });
}
/** The conversation as a person reads it, with the other versions of an answer in their place by time. */
export function readable(copy: ArchiveCopy): ArchivedConversation {
  const parents = new Map((copy.tables.messages ?? []).map((row) => [row.id, (JSON.parse(String(row.json)) as { parentId?: string | null }).parentId ?? null])), shown = new Set<unknown>();
  for (let at: unknown = copy.tables.thread_state?.[0]?.active_leaf_id; typeof at === "string" && !shown.has(at); at = parents.get(at)) shown.add(at);
  return {
    messages: said(copy, ["text"]).sort((a, b) => a.at - b.at).map(({ messageId, at, role, text, from }) => ({ id: messageId, at, role, text, ...(from ? { from } : {}), ...(shown.size && !shown.has(messageId) ? { otherVersion: true as const } : {}) })),
    files: copy.files.filter((file) => file.kind === "attachment" && file.sha256).length,
  };
}
/** The message that holds most of the words, the first of equals, and the words around the first of them. */
function best(messages: Said[], words: string[]): { message: Said; snippet: string } | undefined {
  const held = messages.map((message) => ({ message, flat: plain(message.text) })).map((one) => ({ ...one, count: words.filter((word) => one.flat.includes(word)).length })).sort((a, b) => b.count - a.count)[0];
  if (!held) return undefined;
  const at = Math.max(0, Math.min(...words.map((word) => held.flat.indexOf(word)).filter((place) => place >= 0), held.flat.length) - AROUND), text = held.message.text.slice(held.count ? at : 0, (held.count ? at : 0) + 2 * AROUND);
  return { message: held.message, snippet: `${held.count && at ? "…" : ""}${text.trim()}${held.message.text.length > at + 2 * AROUND ? "…" : ""}` };
}

type Deps = { fromThreadId: string; groupByThread(threadId: string): unknown };
/** Upstream's maker of the route, with the archive behind it. */
export function lazurioRecall<D extends Deps>(make: (deps: D) => RouteHandler): (deps: D) => RouteHandler {
  return (deps) => {
    const route = make(deps);
    if (!layerOn()) return route;
    return async (context) => {
      const { url, path, json } = context, botId = url.searchParams.get("fromBotId") ?? "", query = url.searchParams.get("q")?.trim() ?? "";
      if (!reader || deps.groupByThread(deps.fromThreadId)) return route(context);
      const archive = reader;
      if (path === "/api/internal/session-search" && query) return route({ ...context, json: (res, status, body) => {
        const answer = body as { hits?: unknown[] }, limit = Number(url.searchParams.get("limit")) || 12;
        // A span of time has nothing of the archive: what is there ended before anything a bot calls recent.
        if (status !== 200 || !Array.isArray(answer.hits) || answer.hits.length >= limit || url.searchParams.has("since") || url.searchParams.has("until")) return json(res, status, body);
        const words = plain(query).match(/[\p{L}\p{N}]+/gu) ?? [];
        const more = archive.search(query, { botId, limit: Math.min(25, limit) - answer.hits.length }).flatMap((task) => {
          const found = best(said(readCopy(task.path)), words);
          return found ? [{ threadId: task.threadId, messageId: found.message.messageId, at: found.message.at, role: found.message.role, snippet: found.snippet, ...(found.message.from ? { from: found.message.from } : {}), ...(found.message.peer ? { peer: found.message.peer } : {}), task: `${task.title} (archived)`, current: false, crossed: false }] : [];
        });
        return json(res, status, { ...answer, hits: [...answer.hits, ...more] });
      } });
      if (path === "/api/internal/session-read") return route({ ...context, json: (res, status, body) => {
        // Only upstream's own "no such message", which it says once the sender is known.
        const file = status === 404 ? archive.pathOf(url.searchParams.get("threadId") ?? "") : undefined, copy = file ? readCopy(file) : undefined;
        const message = copy?.bot.id === botId ? said(copy).find((one) => one.messageId === url.searchParams.get("messageId")) : undefined;
        if (!copy || !message) return json(res, status, body);
        return json(res, 200, { threadId: copy.threadId, ...message, crossed: false, text: message.text.length > READ_MAX ? `${message.text.slice(0, READ_MAX)}…` : message.text, task: `${String(copy.task.title)} (archived)` });
      } });
      return route(context);
    };
  };
}
