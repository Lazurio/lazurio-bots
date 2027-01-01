// Work that another service of this Environment hands to a bot (the intake from GitHub and WhatsApp): lazurio/work.md is the contract.
// The service decides what is work and what its result means; here it is only taken under a lasting id, followed and stopped. It
// travels upstream's own way, as an event of a webhook: one queue behind a busy bot, receipts, the switch in Automations, the mark of
// outside data. Nothing here calls a model or reads GitHub.
import { layerOn } from "../../shared/lazurio/areas.ts";
import type { RoutineRun } from "../routines.ts";
import type { JsonValue } from "../schema.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";
import type { WebhookEvent, WebhookReceiveResult, WebhookTrigger } from "../webhooks.ts";

export const WORK_CONTRACT = 1;
const BASE = "/api/lazurio/work", SOURCE = /^\/api\/lazurio\/work\/([a-z][a-z0-9-]{0,39})(\/stop)?$/u;
/** What upstream keeps of a delivery's id; a longer one would meet another's receipt. */
const ID_MAX = 200, REPORT_MAX = 4_000, THREADS_MAX = 10_000;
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
  finishedAt?: number;
  /** The last sign of life in the run or in anything it handed on; unknown after a restart until the next one. */
  progressAt?: number;
  /** What the bot's last message names as the result of its work (RESULT_LINE), as it was written: the service checks it. */
  result?: { kind: string; url?: string };
  /** The end of the bot's last message. */
  report?: string;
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
  routines(): { listRuns(): RoutineRun[]; cancelRun(id: string, reason?: string): Promise<unknown> };
  coordinator: {
    job(threadId: string, since: number): { rows: readonly TreeRow[] };
    cancelDirect(threadId: string, reason?: string): void;
    cancelRoom(groupId: string, threadId?: string, reason?: string): void;
  };
  bots(): ReadonlyArray<{ id: string; name: string; hidden?: boolean }>;
  lastMessage(threadId: string, botId: string): string | undefined;
  /** Refuses while a backup or a restore owns the data; the returned function lets it go. */
  claim(): () => void;
  observe(listener: (event: { threadId: string }) => void): unknown;
  now?: () => number;
}

/** The last line of a bot's last message that says how its work ended: `LAZURIO-RESULT approved https://…`. */
const RESULT_LINE = /^LAZURIO-RESULT ([a-z][a-z-]{0,39})(?: (https:\/\/\S{1,500}))?$/u;
export function resultOf(text: string | undefined): WorkView["result"] {
  const found = RESULT_LINE.exec(text?.trimEnd().split("\n").at(-1)?.trim() ?? "");
  return found ? { kind: found[1]!, ...(found[2] ? { url: found[2] } : {}) } : undefined;
}

const RETRIED: Record<NonNullable<RoutineRun["retried"]>, WorkCause> = { usage_limit: "limit", rate_limited: "limit", restarted: "server", stalled: "model", provider: "model", failed: "failed" };
const CODED: Record<string, WorkCause> = {
  "routines.server.signedOut": "sign-in", "routines.server.overLimit": "time-limit", "routines.server.overOwnLimit": "time-limit",
  "routines.server.stillBusy": "not-started", "routines.server.busyTooLong": "not-started", "routines.server.duplicate": "not-started",
  "routines.server.failedAfterStreamIdleRetry": "model",
};
/** Upstream's words for a turn that vanished (routine-occurrences.ts ROUTINE_TURN_GONE) have no code of their own. */
const TURN_GONE = "its turn ended without reporting back";

export function causeOf(run: RoutineRun, report: string | undefined): WorkCause | undefined {
  if (run.status === "queued") return run.retried && RETRIED[run.retried];
  if (run.status === "cancelled") return "stopped";
  if (run.status === "completed") return report?.trim() ? undefined : "no-result";
  if (run.status !== "failed") return undefined;
  if (run.error?.includes(TURN_GONE)) return "server";
  return CODED[run.errorCode ?? ""] ?? (run.retried ? RETRIED[run.retried] : "failed");
}

const refuse = (status: number, code: string, error: string): never => { throw Object.assign(new Error(error), { status, code }); };
const text = (value: unknown, name: string, max: number): string => typeof value === "string" && value.trim() && value.length <= max ? value : refuse(400, "invalid", `${name} must be a text of 1 to ${max} characters`);

export function createWork(deps: WorkDeps) {
  const now = deps.now ?? Date.now, seen = new Map<string, number>();
  deps.observe(({ threadId }) => {
    seen.delete(threadId);
    seen.set(threadId, now());
    if (seen.size > THREADS_MAX) seen.delete(seen.keys().next().value!);
  });
  const startedAt = now();
  const nameOf = (source: string) => `Lazurio: ${source}`;
  const doorOf = (source: string) => deps.webhooks.list().find((hook) => hook.name === nameOf(source));
  const botOf = (wanted: string) => {
    const live = deps.bots().filter((bot) => !bot.hidden), named = live.filter((bot) => bot.name.trim().toLowerCase() === wanted.trim().toLowerCase());
    return live.find((bot) => bot.id === wanted) ?? (named.length > 1 ? refuse(409, "bot-ambiguous", "more than one bot has this name; use its id") : named[0]) ?? refuse(410, "bot-missing", "there is no such bot");
  };
  const runsOf = (source: string) => { const door = doorOf(source); return door ? deps.routines().listRuns().filter((run) => run.webhookId === door.id && run.deliveryId) : []; };
  const treeOf = (run: RoutineRun) => run.threadId ? deps.coordinator.job(run.threadId, run.startedAt ?? run.createdAt).rows : [];

  const view = (run: RoutineRun): WorkView => {
    const rows = treeOf(run), live = rows.filter((row) => !ENDED.has(row.status)), over = ENDED.has(run.status);
    const last = run.threadId ? deps.lastMessage(run.threadId, run.botId) : undefined, said = last ?? run.output;
    const state = run.status === "queued" ? "queued" : !over ? run.status === "waiting" ? "waiting" : "running" : live.length ? "held" : "ended";
    const progress = [run.threadId && seen.get(run.threadId), ...rows.flatMap((row) => [row.lastActivityAt ?? row.startedAt ?? row.createdAt, seen.get(row.assignee.destination.threadId)])].filter((at): at is number => typeof at === "number");
    const waitsFor = state === "ended" || state === "queued" ? undefined : run.asked || live.some((row) => row.status === "needs_input") ? "person" : live.length ? "team" : undefined;
    const cause = causeOf(run, said), result = over ? resultOf(said) : undefined;
    return {
      id: run.deliveryId!, run: run.id, state, retries: run.status === "queued" && run.retried !== undefined, createdAt: run.createdAt,
      ...(waitsFor ? { waitsFor } : {}), ...(state === "ended" ? { outcome: run.status as "completed" } : {}), ...(cause ? { cause } : {}),
      ...(run.status === "queued" && run.retryAt ? { retryAt: run.retryAt } : {}), ...(run.startedAt ? { startedAt: run.startedAt } : {}), ...(over && run.finishedAt ? { finishedAt: run.finishedAt } : {}),
      ...(progress.length ? { progressAt: Math.max(...progress) } : {}), ...(result ? { result } : {}), ...(over && said ? { report: said.slice(-REPORT_MAX) } : {}),
    };
  };

  return {
    health: () => ({ contract: WORK_CONTRACT, startedAt }),
    /** The source's webhook as the service wants it. People may pause it in Automations, which stays so. */
    open(source: string, body: Record<string, unknown>) {
      const bot = botOf(text(body.bot, "bot", 200)), prompt = text(body.instructions, "instructions", 20_000);
      const maxPendingRuns = body.maxPending === undefined ? 6 : Number.isInteger(body.maxPending) && Number(body.maxPending) > 0 && Number(body.maxPending) <= 50 ? Number(body.maxPending) : refuse(400, "invalid", "maxPending must be a whole number from 1 to 50");
      const wanted = { botId: bot.id, prompt, maxPendingRuns }, door = doorOf(source);
      const same = door && door.botId === bot.id && door.prompt === prompt && door.maxPendingRuns === maxPendingRuns;
      const hook = same ? door : door ? deps.webhooks.update(door.id, wanted)! : deps.webhooks.create({ name: nameOf(source), ...wanted }).webhook;
      return { bot: { id: bot.id, name: bot.name }, paused: !hook.enabled };
    },
    /** Work taken under this id, now or before. It is on the disk when this answers. */
    async take(source: string, body: Record<string, unknown>) {
      const id = text(body.id, "id", ID_MAX), event = text(body.event, "event", 100), door = doorOf(source) ?? refuse(409, "not-open", "this source is not open yet");
      if (id !== id.trim()) refuse(400, "invalid", "id must not begin or end with a space");
      const known = runsOf(source).find((run) => run.deliveryId === id);
      if (known) return { duplicate: true, work: view(known) };
      if (!door.enabled) refuse(409, "paused", "a person paused this source in Automations");
      const secret = deps.webhooks.currentSecret(door.id, true)?.secret ?? refuse(503, "no-secret", "the source's secret cannot be read");
      const taken = await deps.webhooks.receive(door.endpointId, secret, { payload: (body.payload ?? null) as JsonValue, contentType: "application/json", eventName: event, userAgent: "Lazurio", deliveryId: id });
      const run = deps.routines().listRuns().find((one) => one.id === taken.runId);
      return { duplicate: taken.duplicate, work: run ? view(run) : null };
    },
    list: (source: string, id: string | null): WorkView[] => runsOf(source).filter((run) => id === null || run.deliveryId === id).map(view),
    /** What the run handed on goes first, while the run still holds it together; then the run. */
    async stop(source: string, body: Record<string, unknown>): Promise<WorkView> {
      const id = text(body.id, "id", ID_MAX), reason = text(body.reason, "reason", 300), run = runsOf(source).find((one) => one.deliveryId === id) ?? refuse(404, "unknown", "no such work here");
      const live = treeOf(run).filter((row) => !ENDED.has(row.status)), ids = new Set(live.map((row) => row.id));
      for (const row of live) {
        if (row.parentId && ids.has(row.parentId)) continue;
        const { threadId, groupId } = row.assignee.destination;
        if (groupId) deps.coordinator.cancelRoom(groupId, threadId, reason);
        else deps.coordinator.cancelDirect(threadId, reason);
      }
      await deps.routines().cancelRun(run.id, reason);
      return view(runsOf(source).find((one) => one.deliveryId === id) ?? run);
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
        if (method === "PUT") return json(res, 200, work.open(source, body));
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
