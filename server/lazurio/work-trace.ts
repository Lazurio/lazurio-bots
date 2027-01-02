// What a run did, for a service that asks to check it before it uses the bot's words (work.ts, `trace`): which tools the run called, in
// which folder, and what the bot said last. It is the engine's own report, heard as the run goes, and kept in memory only: a call's input
// may name people. Whoever checks it must be able to trust that it is whole, so there is a trace of a run from its first start or none.
import type { RuntimeEvent } from "../../shared/runtime-events.ts";
import { COMMAND_SUMMARY_MAX, previewIsPartial } from "../tool-summary.ts";

export interface WorkTrace {
  /** The engine that ran it, as its events name it; `mixed` when more than one did. */
  engine: string;
  /** Every call in its order. `partial`: something in the input was masked, left out or cut, so it does not show all the call did. */
  tools: Array<{ name: string; command?: string; input?: string; partial?: true }>;
  /** The folder the run worked in. */
  folder?: string;
  /** The bot's last message, whole. */
  said?: string;
}

const CALLS_MAX = 500, SAID_MAX = 20_000, KEEP_MS = 60 * 60_000, TRACES_MAX = 200;
type Held = { trace: WorkTrace & { calls: Map<string, WorkTrace["tools"][number]> }; threadId: string; endedAt?: number };

/** A command stands on one line of at most so many characters: one that long may have been longer. */
const cutCommand = (command: string) => command.length >= COMMAND_SUMMARY_MAX || previewIsPartial(command);

export function traces(options: {
  /** Runs still on their way whose service wants a trace, each with its conversation once it has one. */
  wanted(): Iterable<{ run: string; threadId?: string }>;
  folderOf(run: string, threadId: string): string | undefined;
  now(): number;
}) {
  const held = new Map<string, Held>(), lost = new Set<string>();
  /** Nothing outlives its hour, whether or not anything else happens meanwhile. */
  const expire = () => { for (const [id, { endedAt }] of held) if (endedAt !== undefined && (endedAt <= options.now() - KEEP_MS || held.size > TRACES_MAX)) held.delete(id); };
  const ofThread = (threadId: string) => [...held].find(([, one]) => one.threadId === threadId && one.endedAt === undefined);
  const drop = (run: string) => { held.delete(run); lost.add(run); };
  return {
    /** A part of it went by unheard, so nobody can vouch for the run any more, whatever was heard before or is heard later. */
    missed: drop,
    hear(event: RuntimeEvent): void {
      let [run, one] = ofThread(event.threadId) ?? [];
      if (!one) {
        const starts = event.type === "session.started" || event.type === "turn.started", works = (event.type === "item.started" || event.type === "item.updated") && event.itemType === "tool";
        if (!starts && !works) return;
        const found = [...options.wanted()].find((each) => each.threadId === event.threadId && !lost.has(each.run));
        if (!found) return;
        run = found.run;
        const earlier = held.get(run);
        // Bots started it again in another conversation: what it did in the first one counts too.
        if (earlier && earlier.endedAt === undefined) { earlier.threadId = event.threadId; one = earlier; }
        // A call before any start of a turn: the start went by unheard.
        else if (earlier || !starts) return drop(run);
        else held.set(run, one = { threadId: event.threadId, trace: { engine: event.provider, tools: [], calls: new Map() } });
      }
      const { trace } = one;
      if (trace.engine !== event.provider) trace.engine = "mixed";
      if ((event.type === "item.started" || event.type === "item.updated") && event.itemType === "tool") {
        const known = event.itemId === undefined ? undefined : trace.calls.get(event.itemId);
        if (!known && event.type === "item.updated") return;
        if (!known && trace.tools.length >= CALLS_MAX) return drop(run!);
        const call = known ?? { name: "unknown" };
        if (!known) { trace.tools.push(call); if (event.itemId !== undefined) trace.calls.set(event.itemId, call); }
        if (event.title) call.name = event.title;
        if (event.summary) call.command = event.summary;
        if (event.input) call.input = event.input;
        if ((call.input && previewIsPartial(call.input)) || (call.command && cutCommand(call.command))) call.partial = true; else delete call.partial;
      } else if (event.type === "item.completed" && event.itemType === "assistant_text" && !event.synthetic) {
        if (event.text && event.text.length <= SAID_MAX) trace.said = event.text; else delete trace.said;
      }
    },
    /** It is on its way. After an end it was closed for a while, so part of it may have gone by. */
    going(run: string): void { if (held.get(run)?.endedAt !== undefined) drop(run); },
    /** Closed with the run: what somebody writes in the conversation afterwards is not the run's. */
    ended(run: string): void {
      const one = held.get(run);
      if (one && one.endedAt === undefined) { one.trace.folder = options.folderOf(run, one.threadId); one.endedAt = options.now(); }
      expire();
      setTimeout(expire, KEEP_MS).unref();
    },
    of(run: string): WorkTrace | undefined {
      expire();
      const one = held.get(run);
      if (!one || one.endedAt === undefined) return undefined;
      const { calls: _, ...trace } = one.trace;
      return trace;
    },
  };
}
