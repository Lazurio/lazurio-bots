// What the automation commands ask of the server: arguments in, one request out, the answer without prompts nobody asked for.
// A webhook's secret leaves here only when asked: in the result with show_secret, or with secret_file in a file only
// its owner can read, which is checked before the server makes the secret.
import { accessSync, closeSync, constants, fsyncSync, ftruncateSync, openSync, realpathSync, renameSync, rmSync, statSync, writeSync, type Stats } from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname, resolve } from "node:path";


type Fetcher = (path: string, options?: RequestInit) => Promise<any>;
type Rec = Record<string, any>;

class AutomationInputError extends Error {}
const invalid = (message: string) => new AutomationInputError(message);

function text(args: Rec, key: string, max: number, options: { allowEmpty?: boolean } = {}): string {
  const raw = args[key];
  if (typeof raw !== "string") throw invalid(`${key} must be a string`);
  const value = raw.trim();
  if (!value && !options.allowEmpty) throw invalid(`${key} must not be empty`);
  if (value.length > max) throw invalid(`${key} must be at most ${max.toLocaleString("en-US")} characters`);
  return value;
}

function id(args: Rec, key: string): string {
  const value = text(args, key, 200);
  if (!/^[\w-]+$/.test(value)) throw invalid(`${key} is not a valid id`);
  return value;
}

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const WEEKDAY_HELP = "use mon, tue, wed, thu, fri, sat or sun, a range such as mon-fri, weekdays, weekend, or 0-6 (0 is Sunday)";

function weekday(word: string): number {
  const lower = word.trim().toLowerCase();
  if (/^[0-6]$/.test(lower)) return Number(lower);
  const index = lower.length >= 3 ? WEEKDAYS.findIndex((name) => name.startsWith(lower)) : -1;
  if (index < 0) throw invalid(`"${word}" is not a day: ${WEEKDAY_HELP}`);
  return index;
}

/** Day names, ranges (which may wrap, fri-mon) and 0-6 to the server's sorted day numbers, 0 being Sunday. */
export function parseWeekdays(values: unknown): number[] {
  if (!Array.isArray(values)) throw invalid(`weekdays must be a list: ${WEEKDAY_HELP}`);
  const days = new Set<number>();
  for (const value of values) {
    for (const part of String(value).split(",").map((piece) => piece.trim()).filter(Boolean)) {
      const lower = part.toLowerCase();
      const range = /^([a-z0-9]+)\s*-\s*([a-z0-9]+)$/.exec(lower);
      const named = lower === "weekdays" ? [1, 2, 3, 4, 5] : lower === "weekend" || lower === "weekends" ? [0, 6] : undefined;
      if (named) named.forEach((day) => days.add(day));
      else if (range) {
        const last = weekday(range[2]!);
        for (let day = weekday(range[1]!); ; day = (day + 1) % 7) {
          days.add(day);
          if (day === last) break;
        }
      } else days.add(weekday(part));
    }
  }
  if (!days.size) throw invalid(`weekdays names no day: ${WEEKDAY_HELP}`);
  return [...days].sort((a, b) => a - b);
}

function clock(args: Rec, key: string): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(text(args, key, 5));
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) throw invalid(`${key} must be a 24-hour time such as 09:00`);
  return `${match[1]!.padStart(2, "0")}:${match[2]}`;
}

const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/i;

/** RFC 3339 with an explicit offset (seconds optional), or epoch milliseconds, to epoch milliseconds. */
export function parseInstant(raw: unknown, key: string): number {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (/^\d{12,16}$/.test(value)) return Number(value);
  const parts = DATE_TIME.exec(value);
  const [year, month, day, hour, minute, second] = (parts?.slice(1, 7) ?? []).map((part) => Number(part ?? 0));
  const daysInMonth = parts ? new Date(Date.UTC(year!, month!, 0)).getUTCDate() : 0;
  const at = parts ? Date.parse(`${parts[1]}-${parts[2]}-${parts[3]}T${parts[4]}:${parts[5]}:${parts[6] ?? "00"}${parts[7] ?? ""}${parts[8]!.toUpperCase()}`) : NaN;
  if (!parts || month! < 1 || month! > 12 || day! < 1 || day! > daysInMonth || hour! > 23 || minute! > 59 || second! > 59 || !Number.isFinite(at)) {
    throw invalid(`${key} must be a date and time with its offset, such as 2026-11-02T09:00:00+01:00 or 2026-11-02T08:00:00Z`);
  }
  return at;
}

const SCHEDULE_KEYS: Record<string, readonly string[]> = {
  once: ["at"],
  daily: ["time", "weekdays"],
  weekly: ["time", "weekdays"],
  cron: ["cron", "time_zone"],
  interval: ["every_minutes", "starts_at", "weekdays", "window_start", "window_end", "ends_at"],
};
const SCHEDULE_EXAMPLE = "for example {\"schedule\":\"daily\",\"time\":\"09:00\"}, {\"schedule\":\"cron\",\"cron\":\"0 9 * * 1-5\",\"time_zone\":\"Europe/Prague\"}, "
  + "{\"schedule\":\"interval\",\"every_minutes\":60} or {\"schedule\":\"once\",\"at\":\"2026-11-02T09:00:00+01:00\"}";

function scheduleType(args: Rec): string | undefined {
  if (args.schedule !== undefined) return text(args, "schedule", 20);
  const named = Object.entries({ once: ["at"], daily: ["time"], cron: ["cron", "time_zone"], interval: ["every_minutes", "starts_at", "window_start", "window_end", "ends_at"] })
    .filter(([, keys]) => keys.some((key) => args[key] !== undefined)).map(([type]) => type);
  if (named.length > 1) throw invalid(`these fields belong to different schedules (${named.join(", ")}): give one, ${SCHEDULE_EXAMPLE}`);
  if (!named.length && args.weekdays !== undefined) throw invalid(`weekdays needs a daily, weekly or interval schedule, ${SCHEDULE_EXAMPLE}`);
  return named[0];
}

/** Undefined when the arguments name no schedule. An update replaces the schedule whole: an interval's restrictions
 * left out are cleared (null), where the server would keep them. */
export function routineSchedule(args: Rec, now: number, replacing: boolean): Rec | undefined {
  const type = scheduleType(args);
  if (type === undefined) return undefined;
  const allowed = SCHEDULE_KEYS[type];
  if (!allowed) throw invalid(`schedule must be once, daily, weekly, cron or interval, ${SCHEDULE_EXAMPLE}`);
  const stray = Object.values(SCHEDULE_KEYS).flat().find((key) => args[key] !== undefined && !allowed.includes(key));
  if (stray) throw invalid(`${stray} does not belong to ${type} schedules, which take ${allowed.join(", ")}`);
  const required = type === "once" ? ["at"] : type === "cron" ? ["cron", "time_zone"] : type === "interval" ? ["every_minutes"]
    : type === "weekly" ? ["time", "weekdays"] : ["time"];
  if (required.some((key) => args[key] === undefined)) throw invalid(`${type} schedules need ${required.join(" and ")}, ${SCHEDULE_EXAMPLE}`);
  const weekdays = args.weekdays === undefined ? undefined : parseWeekdays(args.weekdays);
  if (type === "once") {
    const at = parseInstant(args.at, "at");
    if (at <= now) throw invalid("at must be in the future");
    return { type: "once", at };
  }
  if (type === "daily" || type === "weekly") return { type: "daily", time: clock(args, "time"), weekdays: weekdays ?? [0, 1, 2, 3, 4, 5, 6] };
  if (type === "cron") return { type: "cron", expression: text(args, "cron", 256), timeZone: text(args, "time_zone", 128) };
  if ((args.window_start === undefined) !== (args.window_end === undefined)) throw invalid("window_start and window_end go together, such as 09:00 and 17:00");
  const window = args.window_start === undefined ? undefined : { start: clock(args, "window_start"), end: clock(args, "window_end") };
  const endsAt = args.ends_at === undefined ? undefined : parseInstant(args.ends_at, "ends_at");
  const kept = <T>(value: T | undefined) => (value === undefined ? (replacing ? null : undefined) : value);
  return Object.fromEntries(Object.entries({
    type: "interval",
    everyMinutes: args.every_minutes,
    anchorAt: args.starts_at === undefined ? now : parseInstant(args.starts_at, "starts_at"),
    weekdays: kept(weekdays),
    window: kept(window),
    endsAt: kept(endsAt),
  }).filter(([, value]) => value !== undefined));
}

export function routineRequest(args: Rec, now: number, replacing: boolean): Rec {
  const body: Rec = {};
  if (args.name !== undefined) body.name = text(args, "name", 80);
  if (args.prompt !== undefined) body.prompt = text(args, "prompt", 20_000);
  if (args.bot_id !== undefined) body.botId = id(args, "bot_id");
  if (args.channel_id !== undefined) {
    Object.assign(body, args.channel_id === null ? { target: "bot", groupId: null } : { target: "room-goal", groupId: id(args, "channel_id") });
  }
  const schedule = routineSchedule(args, now, replacing);
  if (schedule) body.schedule = schedule;
  if (args.enabled !== undefined) body.enabled = args.enabled;
  if (args.duration_minutes !== undefined) body.durationMinutes = args.duration_minutes;
  if (args.timeout_minutes !== undefined) body.timeoutMinutes = args.timeout_minutes;
  if (args.overlap !== undefined) body.overlap = args.overlap;
  if (args.continuity !== undefined) body.continuity = args.continuity;
  if (args.run_on_startup !== undefined) body.runOnStartup = args.run_on_startup;
  if (args.results_thread_id !== undefined) {
    body.resultsThreadId = text(args, "results_thread_id", 200) === "main" ? null : id(args, "results_thread_id");
  }
  return body;
}

const records = (value: unknown): Rec[] => (Array.isArray(value) ? value.filter((item) => item && typeof item === "object") : []);

function routineSummary(routine: Rec): Rec {
  const { prompt: _prompt, attachments, ...summary } = routine;
  return { ...summary, ...(Array.isArray(attachments) && attachments.length ? { attachmentCount: attachments.length } : {}) };
}

function runSummary(run: Rec): Rec {
  const { prompt: _prompt, attachments: _attachments, ...summary } = run;
  return summary;
}

const endpointUrl = (baseUrl: unknown, endpointId: unknown) =>
  typeof baseUrl === "string" && typeof endpointId === "string" ? `${baseUrl.replace(/\/$/, "")}/hooks/${endpointId}` : undefined;

async function found<T>(request: Promise<T>, what: "Routine" | "Webhook", key: string): Promise<T> {
  try {
    return await request;
  } catch (error) {
    if ((error as { status?: unknown }).status === 404 && new RegExp(`no such ${what.toLowerCase()}`).test(String((error as Error).message))) {
      throw new Error(`${what} not found: ${key} (list_${what.toLowerCase()}s lists them)`);
    }
    throw error;
  }
}

async function routinesNow(fetcher: Fetcher): Promise<{ routines: Rec[]; runs: Rec[] }> {
  const state = await fetcher("/api/routines");
  return { routines: records(state?.routines), runs: records(state?.runs) };
}

/** The room goal's coordinator must be in the room; said here, where the server would only say the room is missing. */
async function checkRoomGoal(fetcher: Fetcher, botId: string, channelId: string): Promise<void> {
  const fleet = await fetcher("/api/bots?messages=0");
  const room = records(fleet?.groups).find((group) => group.id === channelId && !group.dm);
  if (!room) throw invalid(`channel_id ${channelId} is not a room: list_channels gives the rooms`);
  const members: string[] = Array.isArray(room.memberIds) ? room.memberIds : [];
  if (!members.includes(botId)) {
    const names = members.map((member) => `${records(fleet?.bots).find((bot) => bot.id === member)?.name ?? "a bot"} (${member})`);
    throw invalid(`bot ${botId} is not in the room "${room.name}": a room goal's bot_id must be one of its members, ${names.join(", ")}`);
  }
}

interface SecretTarget { show: boolean; file?: string; prepared?: string }
/** More than a secret takes, so writing it later needs no room that is not there already. */
const SECRET_ROOM = 512;
const codeOf = (error: unknown) => (error as NodeJS.ErrnoException).code ?? "error";

/** All of it before the request: the server makes a secret once and a rotation ends the old one at that moment, so the place for the new
 * one is made and written to first, beside the file it will become. */
function secretTarget(args: Rec, tool: string): SecretTarget {
  const show = args.show_secret === true;
  if (args.secret_file === undefined) {
    if (args.replace_secret_file !== undefined) throw invalid("replace_secret_file goes with secret_file");
    if (!show) throw invalid(`${tool} makes a secret that is shown only once: pass show_secret true to see it, or secret_file "/path/to/file" to save it to a file only you can read`);
    return { show };
  }
  const path = text(args, "secret_file", 4_096);
  if (path === "-" || path.startsWith("/dev/")) throw invalid("secret_file must be a file, never a terminal or a device: use show_secret to see the secret");
  const asked = resolve(path), existing = statOrNothing(asked, "secret_file");
  if (existing && !existing.isFile()) throw invalid(`secret_file ${asked} is not a regular file`);
  if (existing && args.replace_secret_file !== true) throw invalid(`secret_file ${asked} already exists: pass replace_secret_file true to replace it`);
  if (!statOrNothing(dirname(asked), "secret_file")?.isDirectory()) throw invalid(`the folder of secret_file ${asked} does not exist`);
  const file = existing ? realpathSync(asked) : asked, prepared = `${file}.${randomUUID()}.new`;
  let made = false;
  try {
    if (existing) accessSync(file, constants.W_OK);
    const descriptor = openSync(prepared, "wx", 0o600);
    made = true;
    fill(descriptor, " ".repeat(SECRET_ROOM));
  } catch (error) {
    if (made) forget(prepared); // never one that was there before
    throw invalid(`secret_file ${file} cannot be written (${codeOf(error)}), so no secret was made`);
  }
  return { show, file, prepared };
}

/** Puts the content in place of what the open file holds, to the disk, and closes it. */
function fill(descriptor: number, content: string): void {
  try {
    writeSync(descriptor, content);
    ftruncateSync(descriptor, Buffer.byteLength(content));
    fsyncSync(descriptor);
  } finally { closeSync(descriptor); }
}

/** Takes our own file away if it can. What stays behind holds no secret, or one that was shown because it could not be saved. */
function forget(path: string): void {
  try { rmSync(path, { force: true }); } catch { /* the folder was closed meanwhile; the answer matters more */ }
}

/** Asks for the secret, and leaves nothing behind when none came. */
async function withSecret(target: SecretTarget, action: "created" | "rotated", ask: () => Promise<Rec>): Promise<Rec> {
  try { return credentialResult(await ask(), target, action); } finally { if (target.prepared) forget(target.prepared); }
}

function statOrNothing(path: string, key: string): Stats | undefined {
  try {
    return statSync(path);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return undefined;
    throw invalid(`${key} ${path} cannot be used (${code ?? "error"})`);
  }
}

function credentialResult(response: Rec, target: SecretTarget, action: "created" | "rotated"): Rec {
  const webhook = response?.webhook;
  const credential = response?.credential;
  if (!webhook || typeof webhook.id !== "string" || typeof credential?.secret !== "string") throw new Error("the server did not return the webhook and its secret");
  let saveError: string | undefined;
  if (target.file && target.prepared) {
    try {
      fill(openSync(target.prepared, "r+"), `${credential.secret}\n`);
      renameSync(target.prepared, target.file);
    } catch (error) { saveError = `webhook ${webhook.id} was ${action}, but its secret could not be saved to ${target.file} (${codeOf(error)})`; }
  }
  // Nobody can ask for it again, so one that could not be saved is shown instead of lost.
  const show = target.show || saveError !== undefined;
  return {
    success: saveError === undefined,
    webhook,
    ingress: response.ingress,
    ...(saveError === undefined ? {} : { error: saveError }),
    credential: {
      endpointUrl: credential.endpointUrl,
      ...(show ? { secret: credential.secret, url: credential.url } : {}),
      ...(target.file && saveError === undefined ? { secretFile: target.file } : {}),
    },
  };
}

/** A bot as the commands show it: what it is, not its conversations' content. */
const botSummary = ({ messages: _messages, avatarUrl: _avatarUrl, ...bot }: Rec): Rec => bot;

async function dispatch(name: string, args: Rec, fetcher: Fetcher): Promise<unknown> {
  switch (name) {
    case "list_routines": {
      const botId = args.bot_id === undefined ? undefined : id(args, "bot_id");
      const { routines } = await routinesNow(fetcher);
      return { routines: routines.filter((routine) => !botId || routine.botId === botId).map(routineSummary) };
    }

    case "get_routine": {
      const routineId = id(args, "routine_id");
      const { routines, runs } = await routinesNow(fetcher);
      const routine = routines.find((candidate) => candidate.id === routineId);
      if (!routine) throw new Error(`Routine not found: ${routineId} (list_routines lists them)`);
      const limit = typeof args.runs === "number" ? args.runs : 10;
      return { routine, runs: runs.filter((run) => run.routineId === routineId).slice(0, limit).map(runSummary) };
    }

    case "create_routine": {
      const body = routineRequest(args, Date.now(), false);
      if (!body.schedule) throw invalid(`a routine needs a schedule, ${SCHEDULE_EXAMPLE}`);
      if (body.target === "room-goal") await checkRoomGoal(fetcher, body.botId, body.groupId);
      const created = await fetcher("/api/routines", { method: "POST", body: JSON.stringify(body) });
      if (!created?.routine?.id) throw new Error("the server did not return the created routine");
      return { success: true, routine: created.routine };
    }

    case "update_routine": {
      const routineId = id(args, "routine_id");
      const { routine_id: _routineId, ...fields } = args;
      const body = routineRequest(fields, Date.now(), true);
      if (!Object.keys(body).length) throw invalid("give at least one field to change, such as enabled false to pause it");
      if (body.target === "room-goal") {
        const current = (await routinesNow(fetcher)).routines.find((routine) => routine.id === routineId);
        if (!current) throw new Error(`Routine not found: ${routineId} (list_routines lists them)`);
        await checkRoomGoal(fetcher, body.botId ?? current.botId, body.groupId);
      }
      const updated = await found(fetcher(`/api/routines/${encodeURIComponent(routineId)}`, { method: "PATCH", body: JSON.stringify(body) }), "Routine", routineId);
      if (!updated?.routine?.id) throw new Error("the server did not return the updated routine");
      return { success: true, routine: updated.routine };
    }

    case "delete_routine": {
      const routineId = id(args, "routine_id");
      await found(fetcher(`/api/routines/${encodeURIComponent(routineId)}`, { method: "DELETE" }), "Routine", routineId);
      return { success: true, routineId };
    }

    case "run_routine": {
      const routineId = id(args, "routine_id");
      const started = await found(fetcher(`/api/routines/${encodeURIComponent(routineId)}/run`, { method: "POST", body: "{}" }), "Routine", routineId);
      if (!started?.run?.id) throw new Error("the server did not return the run");
      return { success: true, run: runSummary(started.run) };
    }

    case "list_webhooks": {
      const botId = args.bot_id === undefined ? undefined : id(args, "bot_id");
      const state = await fetcher("/api/webhooks");
      return {
        webhooks: records(state?.webhooks).filter((webhook) => !botId || webhook.botId === botId)
          .map((webhook) => ({ ...webhook, endpointUrl: endpointUrl(state?.ingress?.baseUrl, webhook.endpointId) })),
        ingress: state?.ingress,
      };
    }

    case "create_webhook": {
      const body: Rec = {
        name: text(args, "name", 80),
        prompt: args.prompt === undefined ? "" : text(args, "prompt", 20_000, { allowEmpty: true }),
        botId: id(args, "bot_id"),
        ...(args.event_types === undefined ? {} : { eventTypes: args.event_types }),
        ...(args.delivery === undefined ? {} : { delivery: args.delivery }),
        ...(args.enabled === undefined ? {} : { enabled: args.enabled }),
      };
      const target = secretTarget(args, "create_webhook");
      return await withSecret(target, "created", () => fetcher("/api/webhooks", { method: "POST", body: JSON.stringify(body) }));
    }

    case "delete_webhook": {
      const webhookId = id(args, "webhook_id");
      await found(fetcher(`/api/webhooks/${encodeURIComponent(webhookId)}`, { method: "DELETE" }), "Webhook", webhookId);
      return { success: true, webhookId };
    }

    case "rotate_webhook_secret": {
      const webhookId = id(args, "webhook_id");
      const target = secretTarget(args, "rotate_webhook_secret");
      return await withSecret(target, "rotated", () => found(fetcher(`/api/webhooks/${encodeURIComponent(webhookId)}/rotate`, { method: "POST", body: "{}" }), "Webhook", webhookId));
    }

    // Upstream's tool for a bot's profile leaves its instructions out.
    case "update_bot_profile": {
      const botId = id(args, "bot_id");
      const patch: Rec = {
        ...(args.name === undefined ? {} : { name: text(args, "name", 100) }),
        ...(args.title === undefined ? {} : { title: text(args, "title", 200, { allowEmpty: true }) }),
        ...(args.description === undefined ? {} : { description: text(args, "description", 4_000, { allowEmpty: true }) }),
        ...(args.section === undefined ? {} : { section: args.section === null ? null : text(args, "section", 60) }),
        ...(args.instructions === undefined ? {} : { soul: text(args, "instructions", 24_000, { allowEmpty: true }) }),
      };
      const updated = await fetcher(`/api/bots/${encodeURIComponent(botId)}`, { method: "PATCH", body: JSON.stringify(patch) });
      if (!updated?.bot?.id) throw new Error("the server did not return the updated bot");
      return { success: true, bot: botSummary(updated.bot) };
    }

    default:
      return undefined;
  }
}

/** Input errors come out as the caller's `inputError` class. Undefined for a name that is not one of these. */
export async function askAutomation(name: string, args: Record<string, unknown>, fetcher: Fetcher, inputError: (message: string) => Error): Promise<any> {
  try {
    return await dispatch(name, args, fetcher);
  } catch (error) {
    throw error instanceof AutomationInputError ? inputError(error.message) : error;
  }
}
