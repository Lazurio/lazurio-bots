// What Bots took from another service (work.ts), kept beside upstream's runs, which are dropped when there are too many. One small file
// for each piece of work, so a change never writes the others again, in <data>/lazurio-work/.
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { writeFileAtomic } from "../atomic.ts";
import type { RoutineRun } from "../routines.ts";
import { ROUTINE_TURN_GONE } from "../routine-occurrences.ts";

const OUTPUT_MAX = 4_000;
const runSchema = z.object({
  id: z.string().min(1), status: z.enum(["queued", "running", "waiting", "completed", "failed", "cancelled"]), createdAt: z.number(),
  startedAt: z.number().optional(), finishedAt: z.number().optional(), retryAt: z.number().optional(), threadId: z.string().optional(), asked: z.literal(true).optional(),
  retried: z.enum(["stalled", "restarted", "rate_limited", "provider", "usage_limit", "failed"]).optional(), errorCode: z.string().optional(), error: z.string().optional(), output: z.string().optional(),
});
/** `endedAt`: when all of it, what the run handed on too, was first seen to be over. */
const entrySchema = z.object({ source: z.string(), id: z.string(), botId: z.string(), run: runSchema, endedAt: z.number().optional() });
const sourceSchema = z.object({ webhookId: z.string(), botId: z.string(), prompt: z.string(), maxPendingRuns: z.number(), trace: z.literal(true).optional() });
export type KeptRun = z.infer<typeof runSchema>;
export type Entry = z.infer<typeof entrySchema>;
/** A source as the service last opened it: a webhook that differs was changed by somebody else. */
export type Source = z.infer<typeof sourceSchema>;

/** What the contract needs of a run. Of its error only the one line that says its turn vanished; the rest may name a person's files. */
export function keptRun(run: RoutineRun): KeptRun {
  const { id, createdAt, startedAt, finishedAt, retryAt, threadId, retried, errorCode, output } = run;
  return JSON.parse(JSON.stringify({ id, status: KEPT.has(run.status) ? run.status : "failed", createdAt, startedAt, finishedAt, retryAt, threadId, retried, errorCode, asked: run.asked ? true : undefined,
    error: run.error?.includes(ROUTINE_TURN_GONE) ? ROUTINE_TURN_GONE : undefined, output: output?.slice(-OUTPUT_MAX) })) as KeptRun;
}
const KEPT: ReadonlySet<string> = new Set(runSchema.shape.status.options);

export function openRecord(dataDir: string) {
  const root = join(dataDir, "lazurio-work"), entries = new Map<string, Entry>(), byRun = new Map<string, string>(), written = new Map<string, string>(), sources = new Map<string, Source>();
  for (const folder of ["work", "sources"]) mkdirSync(join(root, folder), { recursive: true, mode: 0o700 });
  const read = <T>(folder: string, schema: z.ZodType<T>, take: (value: T, name: string) => void) => {
    for (const file of readdirSync(join(root, folder))) {
      if (!file.endsWith(".json")) continue;
      try { take(schema.parse(JSON.parse(readFileSync(join(root, folder, file), "utf8"))), file.slice(0, -".json".length)); }
      catch { console.error(`lazurio-work: ${folder}/${file} cannot be read and is left as it is`); }
    }
  };
  const keyOf = (source: string, id: string) => `${source}\n${id}`;
  const fileOf = ({ source, id }: Pick<Entry, "source" | "id">) => join(root, "work", `${createHash("sha256").update(keyOf(source, id)).digest("hex")}.json`);
  const hold = (entry: Entry) => { entries.set(keyOf(entry.source, entry.id), entry); byRun.set(entry.run.id, keyOf(entry.source, entry.id)); };
  read("work", entrySchema, (entry) => { hold(entry); written.set(keyOf(entry.source, entry.id), JSON.stringify(entry)); });
  read("sources", sourceSchema, (source, name) => { sources.set(name, source); });
  return {
    all: (): Entry[] => [...entries.values()],
    get: (source: string, id: string): Entry | undefined => entries.get(keyOf(source, id)),
    ofRun: (runId: string): Entry | undefined => entries.get(byRun.get(runId) ?? ""),
    /** On the disk before anyone is told. */
    keep(entry: Entry): Entry {
      const key = keyOf(entry.source, entry.id), text = JSON.stringify(entry);
      if (written.get(key) !== text) writeFileAtomic(fileOf(entry), text, { mode: 0o600 });
      written.set(key, text);
      hold(entry);
      return entry;
    },
    /** A change upstream tells of: a full disk must not stop the run it is about. What could not be written is known here until a
     * restart, which reads it from the run again. */
    note(entry: Entry): void {
      hold(entry);
      try { this.keep(entry); } catch (error) { console.error(`lazurio-work: the state of ${entry.run.id} could not be written`, error); }
    },
    forget(entry: Entry): void {
      rmSync(fileOf(entry), { force: true });
      entries.delete(keyOf(entry.source, entry.id));
      byRun.delete(entry.run.id);
      written.delete(keyOf(entry.source, entry.id));
    },
    source: (name: string): Source | undefined => sources.get(name),
    open(name: string, source: Source): void {
      if (JSON.stringify(sources.get(name)) !== JSON.stringify(source)) writeFileAtomic(join(root, "sources", `${name}.json`), JSON.stringify(source), { mode: 0o600 });
      sources.set(name, source);
    },
  };
}
