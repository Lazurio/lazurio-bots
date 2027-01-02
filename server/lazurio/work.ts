// Work that another service of this Environment hands to a bot (the intake from GitHub and WhatsApp): lazurio/work.md is the contract.
// The service decides what is work and what its result means; here it is only taken under a lasting id, followed and stopped. It
// travels upstream's own way, as an event of a webhook: one queue behind a busy bot, receipts, the switch in Automations, the mark of
// outside data. Upstream drops ended runs when it holds too many, so what was taken is kept here (work-record.ts). Nothing here calls
// a model or reads GitHub.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { layerOn } from "../../shared/lazurio/areas.ts";
import type { RoutineRun } from "../routines.ts";
import type { JsonValue } from "../schema.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";
import type { WebhookEvent, WebhookReceiveResult, WebhookTrigger } from "../webhooks.ts";
import { ROUTINE_TURN_GONE } from "../routine-occurrences.ts";
import { keepWhatLeaves, listenToRuns } from "./work-heard.ts";
import { keptRun, openRecord, type Entry, type KeptRun, type Source } from "./work-record.ts";
import { traces, type WorkTrace } from "./work-trace.ts";
import type { RuntimeEvent } from "../../shared/runtime-events.ts";

export const WORK_CONTRACT = 1;
const BASE = "/api/lazurio/work", SOURCE = /^\/api\/lazurio\/work\/([a-z][a-z0-9-]{0,39})(\/stop)?$/u;
/** What upstream keeps of a delivery's id; a longer one would meet another's receipt. */
const ID_MAX = 200, REPORT_MAX = 4_000, THREADS_MAX = 10_000, KEEP_MS = 7 * 24 * 60 * 60_000, SWEEP_MS = 60 * 60_000, AI_LOOK_MS = 5_000;
/** What the older MausBot, which handed work over by itself, kept of it in the data folder: the webhook it did so by. */
const EARLIER = { github: "github-intake.json" }, EARLIER_ENDED_MS = 60 * 60_000;
const ENDED: ReadonlySet<string> = new Set(["completed", "failed", "cancelled"]);

/** Why work ended without its bot's own end, or waits to start again, in fixed words: they may be told outside. */
export type WorkCause = "server" | "model" | "limit" | "sign-in" | "not-started" | "time-limit" | "stopped" | "no-result" | "failed";
export interface WorkView {
  id: string;
  run: string;
  /** `held`: the run has ended, work it handed on has not. */
  state: "queued" | "running" | "waiting" | "held" | "ended";
  /** Who an unfinished piece of it waits for. */
  waitsFor?: "person" | "team";
  outcome?: "completed" | "failed" | "cancelled";
  cause?: WorkCause;
  /** Bots starts it again by itself, at `retryAt` at the earliest. */
  retries: boolean;
  retryAt?: number;
  createdAt: number;
  startedAt?: number;
  /** When the run ended; what it handed on may have gone on. */
  finishedAt?: number;
  /** When all of it was first seen to be over. */
  endedAt?: number;
  /** The last sign of life in the run or in anything it handed on; unknown after a restart until the next one. */
  progressAt?: number;
  /** What the bot's last message names as the result of its work (RESULT_LINE), as it was written: the service checks it. */
  result?: { kind: string; url?: string };
  /** The end of the bot's last message. */
  report?: string;
  /** What the ended run did, where the source asked for it and Bots heard all of it (work-trace.ts). */
  trace?: WorkTrace;
}

interface TreeRow { id: string; parentId?: string; status: string; createdAt: number; startedAt?: number; lastActivityAt?: number; assignee: { destination: { threadId: string; groupId?: string } } }
export interface WorkDeps {
  webhooks: {
    list(): WebhookTrigger[];
    create(input: JsonValue): { webhook: WebhookTrigger };
    update(id: string, patch: JsonValue): WebhookTrigger | null;
    currentSecret(id: string, mintIfUnreached: boolean): { secret: string | null } | null;
    receive(endpointId: string, secret: string, event: WebhookEvent): WebhookReceiveResult | Promise<WebhookReceiveResult>;
  };
  routines(): { runById(id: string): RoutineRun | undefined; listRuns(): RoutineRun[]; cancelRun(id: string, reason?: string): Promise<unknown> };
  dataDir: string;
  coordinator: {
    job(threadId: string, since: number): { rows: readonly TreeRow[] };
    cancelDirect(threadId: string, reason?: string): void;
    cancelRoom(groupId: string, threadId?: string, reason?: string): void;
  };
  /** The engine the bot runs on, and how every engine stood when it was last looked at. */
  engineOf(botId: string): string | undefined;
  engines(): Promise<ReadonlyArray<{ instanceId: string; snapshot: { state: string; authenticated?: boolean; unverified?: boolean } }>>;
  bots(): ReadonlyArray<{ id: string; name: string; hidden?: boolean }>;
  lastMessage(threadId: string, botId: string): string | undefined;
  /** Refuses while a backup or a restore owns the data; the returned function lets it go. */
  claim(): () => void;
  observe(listener: (event: RuntimeEvent) => void): unknown;
  /** The folder a conversation of the bot works in, once it began. */
  folderOf(botId: string, threadId: string): string | null | undefined;
  now?: () => number;
}

/** The last line of a bot's last message that says how its work ended: `LAZURIO-RESULT approved https://…`. */
const RESULT_LINE = /^LAZURIO-RESULT ([a-z][a-z-]{0,39})(?: (https:\/\/\S{1,500}))?$/u;
export function resultOf(text: string | undefined): WorkView["result"] {
  const found = RESULT_LINE.exec(text?.trimEnd().split("\n").at(-1)?.trim() ?? "");
  return found ? { kind: found[1]!, ...(found[2] ? { url: found[2] } : {}) } : undefined;
}

/** Why Bots started a run again. `failed` is a turn whose AI broke off with an error nobody knows, such as its program crashing. */
const RETRIED: Record<NonNullable<RoutineRun["retried"]>, WorkCause> = { usage_limit: "limit", rate_limited: "limit", restarted: "server", stalled: "model", provider: "model", failed: "model" };
const CODED: Record<string, WorkCause> = {
  "routines.server.signedOut": "sign-in", "routines.server.overLimit": "time-limit", "routines.server.overOwnLimit": "time-limit",
  "routines.server.stillBusy": "not-started", "routines.server.busyTooLong": "not-started", "routines.server.duplicate": "not-started",
  "routines.server.failedAfterStreamIdleRetry": "model",
};

export function causeOf(run: Pick<RoutineRun, "status" | "retried" | "error" | "errorCode">, report: string | undefined): WorkCause | undefined {
  if (run.status === "queued") return run.retried && RETRIED[run.retried];
  if (run.status === "cancelled") return "stopped";
  if (run.status === "completed") return report?.trim() ? undefined : "no-result";
  if (run.status !== "failed") return undefined;
  // A turn that vanished has no code of its own.
  if (run.error?.includes(ROUTINE_TURN_GONE)) return "server";
  return CODED[run.errorCode ?? ""] ?? (run.retried ? RETRIED[run.retried] : "failed");
}

const refuse = (status: number, code: string, error: string): never => { throw Object.assign(new Error(error), { status, code }); };
const text = (value: unknown, name: string, max: number): string => typeof value === "string" && value.trim() && value.length <= max ? value : refuse(400, "invalid", `${name} must be a text of 1 to ${max} characters`);

const begun = (run: KeptRun): boolean => run.startedAt !== undefined || run.threadId !== undefined || run.retried !== undefined;
const PLAIN = { eventTypes: [], payloadFilter: null, groupId: null, delivery: "run", runOn: "maus", sameConversation: false } as const;
/** Every event of this webhook becomes one run of the bot the service named, with the words it gave. */
const fits = (hook: WebhookTrigger, source: Source): boolean => hook.botId === source.botId && hook.prompt === source.prompt && hook.maxPendingRuns === source.maxPendingRuns &&
  !hook.automationId && !hook.eventTypes?.length && !hook.payloadFilter && !hook.groupId && hook.delivery !== "post" && hook.runOn !== "cloud" && !hook.sameConversation;

function earlierWebhook(file: string): string | undefined {
  try { const { webhookId } = JSON.parse(readFileSync(file, "utf8")) as { webhookId?: unknown }; return typeof webhookId === "string" && webhookId ? webhookId : undefined; } catch { return undefined; }
}

export function createWork(deps: WorkDeps) {
  const now = deps.now ?? Date.now, seen = new Map<string, number>(), record = openRecord(deps.dataDir);
  const trace = traces({
    now, folderOf: (run, threadId) => deps.folderOf(record.ofRun(run)?.botId ?? "", threadId) ?? undefined,
    *wanted() { for (const { source, run } of record.all()) if (record.source(source)?.trace && !ENDED.has(run.status)) yield { run: run.id, threadId: deps.routines().runById(run.id)?.threadId ?? run.threadId }; },
  });
  deps.observe((event) => {
    const { threadId } = event;
    trace.hear(event);
    seen.delete(threadId);
    seen.set(threadId, now());
    if (seen.size > THREADS_MAX) seen.delete(seen.keys().next().value!);
  });
  const startedAt = now();
  const hookOf = (source: string) => { const id = record.source(source)?.webhookId; return id ? deps.webhooks.list().find((hook) => hook.id === id) : undefined; };
  const botOf = (wanted: string) => {
    const live = deps.bots().filter((bot) => !bot.hidden), named = live.filter((bot) => bot.name.trim().toLowerCase() === wanted.trim().toLowerCase());
    return live.find((bot) => bot.id === wanted) ?? (named.length > 1 ? refuse(409, "bot-ambiguous", "more than one bot has this name; use its id") : named[0]) ?? refuse(410, "bot-missing", "there is no such bot");
  };
  const treeOf = ({ run }: Entry) => run.threadId ? deps.coordinator.job(run.threadId, run.startedAt ?? run.createdAt).rows : [];
  /** The entry with the end of the whole work: from there its record is kept, not from the end of the run that handed the rest on. */
  const settled = (entry: Entry): Entry => {
    const over = ENDED.has(entry.run.status) && treeOf(entry).every((row) => ENDED.has(row.status));
    if (over === (entry.endedAt !== undefined)) return entry;
    const { endedAt: _, ...open } = entry, next = over ? { ...open, endedAt: now() } : open;
    record.note(next);
    return next;
  };

  const hear = (run: RoutineRun) => {
    const entry = record.ofRun(run.id);
    if (!entry) return;
    record.note({ ...entry, run: keptRun(run) });
    if (ENDED.has(run.status)) trace.ended(run.id); else trace.going(run.id);
  };
  // What it did before this server started, nobody heard.
  for (const { run } of record.all()) if (!ENDED.has(run.status) && begun(run)) trace.missed(run.id);
  listenToRuns("work", hear);
  // Work an older MausBot had begun goes on here after the move, so the service has to find it, or it would hand all of it over again.
  for (const [source, file] of Object.entries(EARLIER)) {
    const webhookId = earlierWebhook(join(deps.dataDir, file));
    for (const run of webhookId ? deps.routines().listRuns() : []) {
      if (run.webhookId !== webhookId || !run.deliveryId || run.deliveryId.length > ID_MAX || record.get(source, run.deliveryId)) continue;
      if (!ENDED.has(run.status) || (run.finishedAt ?? 0) > now() - EARLIER_ENDED_MS) record.keep({ source, id: run.deliveryId, botId: run.botId, run: keptRun(run) });
    }
  }
  // What changed while nobody listened. An unfinished run that is gone was dropped after an end nobody heard.
  for (const entry of record.all()) {
    if (ENDED.has(entry.run.status)) continue;
    const run = deps.routines().runById(entry.run.id);
    record.keep({ ...entry, run: run ? keptRun(run) : { ...entry.run, status: "failed", error: ROUTINE_TURN_GONE, finishedAt: now() } });
  }

  const view = (known: Entry): WorkView => {
    const entry = settled(known), { run } = entry, rows = treeOf(entry), live = rows.filter((row) => !ENDED.has(row.status)), ended = ENDED.has(run.status);
    const said = (run.threadId ? deps.lastMessage(run.threadId, entry.botId) : undefined) ?? run.output;
    const state = run.status === "queued" ? "queued" : !ended ? run.status === "waiting" ? "waiting" : "running" : live.length ? "held" : "ended";
    const progress = [run.threadId && seen.get(run.threadId), ...rows.flatMap((row) => [row.lastActivityAt ?? row.startedAt ?? row.createdAt, seen.get(row.assignee.destination.threadId)])].filter((at): at is number => typeof at === "number");
    const waitsFor = state === "ended" || state === "queued" ? undefined : run.asked || live.some((row) => row.status === "needs_input") ? "person" : live.length ? "team" : undefined;
    const cause = causeOf(run, said), result = ended ? resultOf(said) : undefined, traced = ended && record.source(entry.source)?.trace ? trace.of(run.id) : undefined;
    return {
      id: entry.id, run: run.id, state, retries: run.status === "queued" && run.retried !== undefined, createdAt: run.createdAt,
      ...(waitsFor ? { waitsFor } : {}), ...(state === "ended" ? { outcome: run.status as "completed" } : {}), ...(cause ? { cause } : {}),
      ...(run.status === "queued" && run.retryAt ? { retryAt: run.retryAt } : {}), ...(run.startedAt ? { startedAt: run.startedAt } : {}), ...(ended && run.finishedAt ? { finishedAt: run.finishedAt } : {}), ...(entry.endedAt ? { endedAt: entry.endedAt } : {}),
      ...(progress.length ? { progressAt: Math.max(...progress) } : {}), ...(result ? { result } : {}), ...(ended && said ? { report: said.slice(-REPORT_MAX) } : {}), ...(traced ? { trace: traced } : {}),
    };
  };

  let swept = 0;
  const sweep = () => {
    if (now() - swept < SWEEP_MS) return;
    swept = now();
    for (const entry of record.all()) if ((settled(entry).endedAt ?? Infinity) < now() - KEEP_MS) record.forget(entry);
  };
  sweep();

  /** Whether the bot's AI is signed in. Undefined where nobody can say: then the work itself shows it. */
  const aiOf = async (botId: string): Promise<"ready" | "signed-out" | undefined> => {
    const late = new Promise<[]>((done) => { setTimeout(done, AI_LOOK_MS, []).unref(); });
    const engine = (await Promise.race([deps.engines().catch(() => []), late])).find((one) => one.instanceId === deps.engineOf(botId))?.snapshot;
    if (!engine || engine.unverified || engine.state !== "available") return undefined;
    return engine.authenticated === false ? "signed-out" : "ready";
  };

  keepWhatLeaves((threadId) => {
    for (const entry of record.all()) if (entry.run.threadId === threadId) record.keep({ ...settled(entry), run: keptRun({ ...entry.run, output: deps.lastMessage(threadId, entry.botId) ?? entry.run.output } as RoutineRun) });
  });

  return {
    health: () => ({ contract: WORK_CONTRACT, startedAt }),
    /** The source's webhook as the service wants it, whatever was changed on it. Only a person's pause stays. */
    async open(source: string, body: Record<string, unknown>) {
      const bot = botOf(text(body.bot, "bot", 200)), prompt = text(body.instructions, "instructions", 20_000).trim();
      const maxPendingRuns = body.maxPending === undefined ? 6 : Number.isInteger(body.maxPending) && Number(body.maxPending) > 0 && Number(body.maxPending) <= 50 ? Number(body.maxPending) : refuse(400, "invalid", "maxPending must be a whole number from 1 to 50");
      const wanted = { botId: bot.id, prompt, maxPendingRuns };
      // One of upstream's code routes can be made into nothing else, so it is left alone.
      const held = hookOf(source), door = held?.automationId ? undefined : held;
      const hook = door && fits(door, { ...wanted, webhookId: door.id }) ? door : door ? deps.webhooks.update(door.id, { ...PLAIN, eventTypes: [], ...wanted })! : deps.webhooks.create({ name: `Lazurio: ${source}`, ...wanted }).webhook;
      const opened: Source = { webhookId: hook.id, ...wanted, ...(body.trace === true ? { trace: true } : {}) };
      if (!fits(hook, opened)) refuse(500, "failed", "the source could not be set as the service wants it");
      // Turned on or off in the middle of a run: a part of it is unheard either way.
      if (opened.trace !== record.source(source)?.trace) for (const entry of record.all()) if (entry.source === source && !ENDED.has(entry.run.status) && begun(entry.run)) trace.missed(entry.run.id);
      record.open(source, opened);
      const ai = await aiOf(bot.id);
      return { bot: { id: bot.id, name: bot.name }, paused: !hook.enabled, ...(ai ? { ai } : {}) };
    },
    /** Work taken under this id, now or before. Its run and its record are on the disk when this answers. */
    async take(source: string, body: Record<string, unknown>) {
      const id = text(body.id, "id", ID_MAX), event = text(body.event, "event", 100), known = record.get(source, id);
      if (id !== id.trim()) refuse(400, "invalid", "id must not begin or end with a space");
      if (known) return { duplicate: true, work: view(known) };
      sweep();
      const opened = record.source(source), hook = hookOf(source);
      if (!opened || !hook) return refuse(409, "not-open", "this source is not open, or a person deleted it in Automations");
      if (!fits(hook, opened)) refuse(409, "changed", "a person changed this source in Automations; open it again");
      if (!hook.enabled) refuse(409, "paused", "a person paused this source in Automations");
      const secret = deps.webhooks.currentSecret(hook.id, true)?.secret ?? refuse(503, "no-secret", "the source's secret cannot be read");
      const taken = await deps.webhooks.receive(hook.endpointId, secret, { payload: (body.payload ?? null) as JsonValue, contentType: "application/json", eventName: event, userAgent: "Lazurio", deliveryId: id });
      const run = taken.runId ? deps.routines().runById(taken.runId) : undefined;
      if (run ? run.webhookId !== hook.id || run.deliveryId !== id : !taken.duplicate || !taken.runId) refuse(409, "changed", "the source started no work of its own; open it again");
      // Taken before, its record lost here and its run dropped there: nobody knows its end, and it is not started again.
      const kept = run ? keptRun(run) : { id: taken.runId!, status: "failed" as const, createdAt: now(), finishedAt: now(), error: ROUTINE_TURN_GONE };
      const entry = record.get(source, id) ?? record.keep({ source, id, botId: opened.botId, run: kept });
      return { duplicate: taken.duplicate, work: view(entry) };
    },
    list: (source: string, id: string | null): WorkView[] => (id === null ? record.all().filter((entry) => entry.source === source).sort((a, b) => b.run.createdAt - a.run.createdAt) : [record.get(source, id)].filter((entry) => entry !== undefined)).map(view),
    /** What the run handed on goes first, while the run still holds it together; then the run. */
    async stop(source: string, body: Record<string, unknown>): Promise<WorkView> {
      const id = text(body.id, "id", ID_MAX), reason = text(body.reason, "reason", 300), entry = record.get(source, id) ?? refuse(404, "unknown", "no such work here");
      const live = treeOf(entry).filter((row) => !ENDED.has(row.status)), ids = new Set(live.map((row) => row.id));
      for (const row of live) {
        if (row.parentId && ids.has(row.parentId)) continue;
        const { threadId, groupId } = row.assignee.destination;
        if (groupId) deps.coordinator.cancelRoom(groupId, threadId, reason);
        else deps.coordinator.cancelDirect(threadId, reason);
      }
      await deps.routines().cancelRun(entry.run.id, reason);
      return view(record.get(source, id) ?? entry);
    },
  };
}

/** An admin's addresses, as every one nobody listed for a member (server/request-auth.ts): a service on this computer is its owner. */
export function lazurioWork(deps: WorkDeps): RouteHandler {
  if (!layerOn()) return async () => PASS;
  const work = createWork(deps);
  return async ({ req, res, url, path, method, json, readBody }) => {
    if (path !== BASE && !path.startsWith(`${BASE}/`)) return PASS;
    res.setHeader("cache-control", "no-store");
    try {
      if (path === BASE) return method === "GET" ? json(res, 200, work.health()) : json(res, 405, { error: "method not allowed", code: "method" });
      const at = SOURCE.exec(path);
      if (!at) return json(res, 404, { error: "no such address", code: "address" });
      const source = at[1]!, stop = Boolean(at[2]);
      if (method === "GET" && !stop) return json(res, 200, { work: work.list(source, url.searchParams.get("id")) });
      if (method !== "POST" && (method !== "PUT" || stop)) return json(res, 405, { error: "method not allowed", code: "method" });
      const raw = await readBody(req), body = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
      const release = deps.claim();
      try {
        if (method === "PUT") return json(res, 200, await work.open(source, body));
        if (stop) return json(res, 200, { work: await work.stop(source, body) });
        const taken = await work.take(source, body);
        return json(res, taken.duplicate ? 200 : 201, taken);
      } finally { release(); }
    } catch (error) {
      const { status = 500, code } = error as { status?: number; code?: string };
      return json(res, status, { error: error instanceof Error ? error.message : String(error), code: code ?? (status === 429 ? "full" : status === 410 ? "bot-missing" : status === 503 ? "busy" : "failed") });
    }
  };
}
