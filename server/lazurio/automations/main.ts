// Runs `openmausbot routine`, `webhook` and `bot` with upstream's own parser rules, sign-ins and output.
import { parseArgs, type ParseArgsOptionsConfig } from "node:util";
import { EXIT, HeadlessError, usageError, type Flags } from "../../headless/args.ts";
import { inBotShell } from "../../headless/bot-shell.ts";
import { explain, loadMcp, openClient, type ClientDeps, type HeadlessClient } from "../../headless/client.ts";
import type { VerbContext, VerbOutcome } from "../../headless/context.ts";
import { Output, processIo, type HeadlessIo } from "../../headless/output.ts";
import { SavedServers } from "../../headless/saved-servers.ts";
import { askAutomation } from "./api.ts";
import * as run from "./commands.ts";

const texts = <T extends string>(...names: T[]) => Object.fromEntries(names.map((name) => [name, { type: "string" }])) as Record<T, { type: "string" }>;
const switches = <T extends string>(...names: T[]) => Object.fromEntries(names.map((name) => [name, { type: "boolean" }])) as Record<T, { type: "boolean" }>;
const GLOBAL = { ...texts("url", "port", "token-file"), ...switches("json", "quiet"), help: { type: "boolean", short: "h" } } satisfies ParseArgsOptionsConfig;
const PROMPT = texts("prompt", "prompt-file"), DRY = switches("dry-run");
const ROUTINE = { ...texts("at", "daily", "cron", "tz", "every", "weekdays", "window", "starts-at", "ends-at", "name", "bot", "channel", "timeout", "duration", "overlap", "results-thread"),
  ...switches("continuity", "run-on-startup"), ...PROMPT, ...DRY };
const SECRET = { ...switches("show-secret", "force"), ...texts("secret-file"), ...DRY };
const PROFILE = { ...texts("name", "title", "description", "team"), ...PROMPT, ...DRY };

/** What a command takes, how many values stand beside its flags, and what runs it. */
const VERBS: Record<string, [options: ParseArgsOptionsConfig, positionals: number, run: (ctx: VerbContext) => Promise<VerbOutcome>]> = {
  "routine list": [texts("bot"), 0, run.routineList],
  "routine show": [texts("runs"), 1, run.routineShow],
  "routine create": [{ ...ROUTINE, ...switches("paused") }, 1, run.routineCreate],
  "routine update": [{ ...ROUTINE, ...switches("pause", "resume", "no-channel", "no-timeout", "no-continuity", "no-run-on-startup") }, 1, run.routineUpdate],
  "routine delete": [DRY, 1, run.routineDelete],
  "routine run": [DRY, 1, run.routineRun],
  "webhook list": [texts("bot"), 0, run.webhookList],
  "webhook create": [{ ...SECRET, ...PROMPT, ...texts("name", "bot", "event-types", "delivery"), ...switches("paused") }, 1, run.webhookCreate],
  "webhook delete": [DRY, 1, run.webhookDelete],
  "webhook rotate": [SECRET, 1, run.webhookRotate],
  "bot list": [{}, 0, run.botList],
  "bot show": [{}, 1, run.botShow],
  "bot create": [{ ...PROFILE, ...texts("model", "effort", "template") }, 1, run.botCreate],
  "bot update": [{ ...PROFILE, ...switches("no-team") }, 1, run.botUpdate],
  "bot model": [{ ...texts("effort", "task"), ...DRY }, 2, run.botModel],
};

const HELP: Record<string, string> = {
  routine: "openmausbot routine list | show | create | update | delete | run   (see help routine create)\n  Scheduled work for a bot, or a goal for a room.",
  "routine list": "openmausbot routine list [--bot BOT]\n  Every routine (or one bot's): its schedule, whether it is on, its next run and its id.",
  "routine show": "openmausbot routine show ROUTINE [--runs 10]\n  One routine by name or id: its prompt and its recent runs (at most 50).",
  "routine create": `openmausbot routine create NAME --bot BOT (--prompt TEXT | --prompt-file FILE | --prompt -) SCHEDULE [options] [--dry-run]
  Schedule work for a bot. BOT and ROOM are a name or an id. SCHEDULE is one of:
    --at 2026-11-02T09:00:00+01:00          once (a date and time with its offset)
    --daily 09:00 [--weekdays mon-fri]      every day, or on those days (the server's local time)
    --cron "0 9 * * 1-5" --tz Europe/Prague a cron rule in an IANA time zone
    --every 30m [--weekdays mon-fri] [--window 09:00-17:00] [--starts-at TIME] [--ends-at TIME]
  --channel ROOM makes it a goal for that room, led by BOT (a member). --paused creates it off.
  --timeout 45m stops a run that works longer; --duration 30m is its length in the calendar.
  --overlap skip|queue: when it is due while still running. --continuity hands each run the last report.
  --run-on-startup also runs it when OpenMausBot starts. --results-thread ID|main: where results go.
  It runs unattended, at the bot's approval level.`,
  "routine update": `openmausbot routine update ROUTINE [--pause | --resume] [--name N] [--prompt TEXT | --prompt-file FILE] [SCHEDULE] [--bot BOT]
                 [--channel ROOM | --no-channel] [--timeout 45m | --no-timeout] [--continuity | --no-continuity] [--dry-run] …
  Change a routine (by name or id): only what you give changes. A SCHEDULE (as in routine create) replaces the
  whole schedule, so give all its parts. The other options are those of routine create.`,
  "routine delete": "openmausbot routine delete ROUTINE [--dry-run]\n  Delete a routine (by name or id). A run waiting to start is cancelled.",
  "routine run": "openmausbot routine run ROUTINE [--dry-run]\n  Run a routine once now, besides its schedule; routine show follows it.",
  webhook: "openmausbot webhook list | create | delete | rotate   (see help webhook create)\n  Addresses other apps call to start a bot's work.",
  "webhook list": "openmausbot webhook list [--bot BOT]\n  Every webhook (or one bot's), with the address it listens on. Secrets are never listed.",
  "webhook create": `openmausbot webhook create NAME --bot BOT (--secret-file FILE [--force] | --show-secret) [--prompt TEXT | --prompt-file FILE]
                   [--event-types push,pull_request] [--delivery run|post] [--paused] [--dry-run]
  A webhook for a bot: each POST to its address with its secret starts the bot's work (the prompt says what to do).
  The secret exists only now: --secret-file saves it to a new file only you can read (--force replaces one),
  --show-secret prints it. Without a prompt, each call's own task field is the work.`,
  "webhook delete": "openmausbot webhook delete WEBHOOK [--dry-run]\n  Delete a webhook (by name or id); its address stops answering.",
  "webhook rotate": "openmausbot webhook rotate WEBHOOK (--secret-file FILE [--force] | --show-secret) [--dry-run]\n  Give a webhook a new secret; the old one stops working at once.",
  bot: "openmausbot bot list | show | create | update | model   (see help bot create)\n  Your bots: one with its routines and webhooks, a new one, its profile or its model.",
  "bot list": "openmausbot bot list\n  Your bots and what each is doing (the same as openmausbot bots).",
  "bot show": "openmausbot bot show BOT\n  One bot by name or id: its team, model and conversations, and its routines and webhooks.",
  "bot create": `openmausbot bot create NAME [--title TEXT] [--description TEXT] [--team TEAM] [--model INSTANCE/MODEL [--effort E]]
                [--prompt TEXT | --prompt-file FILE] [--dry-run]
  Make a bot. The prompt is its instructions (its SOUL.md): how it works and what it always or never does
  (--prompt - or --prompt-file - reads them from stdin). --description is the line rosters and other bots see.
  Without --model it starts on the workspace's default model. Then give it work with openmausbot run.
openmausbot bot create --template HenryBot [--model INSTANCE/MODEL [--effort E]] [--dry-run]
  Make Henry, who takes work from GitHub, with his team of three. A newer release keeps its texts up to date,
  except those somebody changed. Once: it refuses where such a team is already.`,
  "bot update": `openmausbot bot update BOT [--name NAME] [--title TEXT] [--description TEXT] [--team TEAM | --no-team]
                [--prompt TEXT | --prompt-file FILE] [--dry-run]
  Change a bot's profile (by name or id): only what you give changes, and a prompt replaces its instructions.`,
  "bot model": "openmausbot bot model BOT INSTANCE/MODEL [--effort E] [--task ID] [--dry-run]\n  Change an idle bot's model (or one idle conversation's, with --task); openmausbot models lists them.",
};

function parse(argv: readonly string[]): { verb: string; flags: Flags; positionals: string[] } {
  const asked = argv[0] === "help", [head = "", action = "", ...rest] = asked ? argv.slice(1) : argv;
  const verb = `${head} ${action}`, actions = Object.keys(VERBS).filter((name) => name.startsWith(`${head} `)).map((name) => name.slice(head.length + 1));
  if (!VERBS[verb]) {
    if (asked || action === "--help" || action === "-h") return { verb: head, flags: { help: true }, positionals: [] };
    throw usageError(`${head} needs one of: ${actions.join(", ")}`, `run openmausbot help ${head}`);
  }
  if (asked) return { verb, flags: { help: true }, positionals: [] };
  const [options, most] = VERBS[verb]!;
  let parsed: { values: Flags; positionals: string[] };
  try {
    parsed = parseArgs({ args: rest, options: { ...GLOBAL, ...options }, strict: true, allowPositionals: true }) as typeof parsed;
  } catch (error) {
    throw usageError(error instanceof Error ? error.message : String(error), `run openmausbot help ${verb}`);
  }
  if (!parsed.values.help && parsed.positionals.length > most) {
    throw usageError(most ? `${verb} takes at most ${most} value${most === 1 ? "" : "s"} besides its flags; put text with spaces in quotes` : `${verb} takes no values, only flags`, `run openmausbot help ${verb}`);
  }
  return { verb, flags: parsed.values, positionals: parsed.positionals };
}

/** The client of these commands: what api.ts knows goes there, the rest to upstream's tools. */
function withAutomations(client: HeadlessClient): HeadlessClient {
  const fetcher = (path: string, init?: RequestInit) => client.json(path, init);
  return { ...client, async tool(name, args, hooks, signal) {
    const answer = await askAutomation(name, args, fetcher, (message) => usageError(message));
    if (answer !== undefined) return answer;
    const { instructions, ...rest } = args as { instructions?: string };
    if (name !== "create_bot" || instructions === undefined) return client.tool(name, args, hooks, signal);
    // A bot is made with its instructions in one request, so there is never one without them. Upstream's tool knows no such field.
    return (await loadMcp()).handleToolCall(name, rest, (path, init = {}) => fetcher(path, init.method === "POST" && path === "/api/bots"
      ? { ...init, body: JSON.stringify({ ...JSON.parse(String(init.body)), settings: { soul: instructions.trim() } }) } : init), signal, hooks);
  } };
}

export async function runAutomations(argv: readonly string[], options: { env?: NodeJS.ProcessEnv; io?: HeadlessIo; request?: ClientDeps["request"] } = {}): Promise<number> {
  const env = options.env ?? process.env, io = options.io ?? processIo(), botShell = inBotShell(env);
  let client: HeadlessClient | undefined, output = new Output(io, { json: argv.includes("--json") });
  try {
    const { verb, flags, positionals } = parse(argv);
    output = new Output(io, { json: flags.json === true, quiet: flags.quiet === true });
    if (flags.help) {
      const text = HELP[verb]!;
      await output.result({ result: { help: text }, human: [text] });
      return EXIT.done;
    }
    const saved = botShell ? null : new SavedServers({ env });
    const never = async () => false;
    const outcome = await VERBS[verb]![2]({ verb, flags, positionals, env, io, output, saved, botShell, signal: new AbortController().signal, defaultWaitMs: 0, interactive: false, confirm: never, openBrowser: never,
      client: async () => client ??= withAutomations(await openClient(flags, { env, ...(options.request ? { request: options.request } : {}), ...(saved ? { saved } : {}) }, false)) });
    if (!outcome.printed) await output.result(outcome);
    return outcome.exitCode;
  } catch (error) {
    output.settle();
    const reported = error instanceof HeadlessError ? error : await explain(error, client?.baseUrl, { botShell, ...(client ? { identity: client.identity } : {}) });
    output.error(reported, env);
    return reported.exitCode;
  }
}
