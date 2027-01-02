# Handing work to a bot

Contract 1 of `server/lazurio/work.ts`: how another service of the same Environment, such as the intake from GitHub and WhatsApp, hands work to a bot and learns how it ended. The service and Bots are released apart; within contract 1 only members are added.

**Whose job is what.** The service decides what is work, whom it belongs to, whether to try again and what a result means, and it keeps the record of every id it ever handed over. Bots takes work once, runs it, says what state it is in and stops it. Bots reads no GitHub and the service calls no model.

**Who may call.** An admin. A service on this computer is the owner by upstream's rule (no browser, no proxy). The address of the running server is in its data folder (`server/lazurio/own-server.ts`).

| Request | Answer |
| --- | --- |
| `GET /api/lazurio/work` | `{contract, startedAt}`. A real answer of the running server, for watching it from outside. |
| `PUT /api/lazurio/work/<source>` `{bot, instructions, maxPending?, trace?}` | `{bot: {id, name}, paused, ai?}`. Opens the source, or sets it again exactly as asked, whatever somebody changed on it. Only a pause stays. `bot` is an id or an exact name. |
| `POST /api/lazurio/work/<source>` `{id, event, payload}` | 201 `{duplicate: false, work}`, or 200 `{duplicate: true, work}` |
| `GET /api/lazurio/work/<source>[?id=…]` | `{work: […]}`, newest first |
| `POST /api/lazurio/work/<source>/stop` `{id, reason}` | `{work}`; also ends what the work handed on |

`ai` is `ready` or `signed-out`, as Bots last saw the AI of that bot; it is missing where Bots cannot say. Work handed to a signed-out AI only fails, so wait until somebody signs it in.

`<source>` is a name such as `github`. People see it in Automations as `Lazurio: github` and may pause it there. Any other change there (another bot, other words, a filter, a room) stops the source with `changed` until the service opens it again. The bot gets `instructions` and, marked as outside data, `event` and `payload`.

**Once.** `id` has at most 200 characters; a longer one is the service's to shorten. 201 comes only when a run of its own exists, and its run and its record are on the disk. When no answer arrives, or `failed`, send the same id again: it starts nothing twice, before a restart or after it. Bots keeps the record of each piece of work, whatever becomes of upstream's run or the conversation, until seven days after all of it ended, counted from `endedAt`, not from the end of its run. Later only the service knows the id, so it must never send one that it has in its own record.

**Work begun by an older MausBot.** Its intake ran inside the server and handed work over through a webhook of its own, which its record in the data folder names (`github-intake.json`). After a move of that data the runs it had begun go on here, so they are listed under the source `github` with the id they were given, and handing one over again is a duplicate. That holds for what has not ended and for what ended within the last hour.

**Work.**

- `state`: `queued`, `running`, `waiting`, `held` (the run has ended, something it handed on has not) or `ended`. Hand over nothing else for the same thing before `ended`.
- `waitsFor`: `person` or `team`, when it waits for one.
- `outcome`, once ended: `completed`, `failed`, `cancelled`.
- `cause`: why it ended without the bot's own end, or why it waits to start again: `server` (Bots restarted, or lost the turn or its end), `model` (the AI stopped answering, had a fault or crashed, twice in a row), `limit`, `sign-in`, `not-started`, `time-limit`, `stopped`, `no-result` (the bot ended without a word), `failed` (anything else). Fixed words, so they may be told outside.
- `retries`, `retryAt`: Bots starts it again by itself. Do not hand it over again meanwhile.
- `progressAt`: the last sign of life in it or in anything it handed on. Missing after a restart until the next one.
- `result`: `{kind, url?}` from the last line of the bot's last message, `LAZURIO-RESULT <kind> <https address>`. It is the bot's claim; the service checks it. The instructions name the kinds.
- `finishedAt`: when the run ended. `endedAt`: when all of it, what it handed on too, was first seen to be over.
- `report`: the end of that message, at most 4,000 characters. It may hold anything: never put it on a public page.

**Checking what a run did.** A service that must know it before it uses the bot's words, such as one that sends them to a person, opens its source with `trace: true`. Once the run has ended, its work then also carries `trace`:

- `engine`: the engine as it names itself (`claudeAgent`, `codex`), or `mixed` when more than one ran it. Which engines report every call is for the service to know.
- `tools`: every call in its order, `{name, command?, input?, partial?}`. `input` is the engine's masked preview; with `partial` something in it or in `command` was masked, left out or may have been cut (a command stands here with at most 200 characters). What a helper the bot started did is not in it, only the call that started it.
- `folder`: the folder the run worked in, where it is known.
- `said`: the bot's last message in the run, whole; missing above 20,000 characters or when it said nothing. Unlike `report`, nothing written there after the run gets in.

It covers the run from its first start, or it is not there: after a restart of Bots in the middle of the run or after it, for a run that was on its way when its source turned the trace on or off, for one that went on after its end, with more than 500 calls, and from an hour after the end. **No `trace` means nobody can vouch for the run.** It may hold anything, is never written to the disk here, and the service should not write it either.

An id that is not in the list is unknown here: never taken, or ended more than seven days ago.

**Refusals** are `{error, code}`; go by `code`: `invalid` 400, `unknown` 404, `not-open` 409, `paused` 409, `changed` 409, `bot-ambiguous` 409, `bot-missing` 410, `full` 429 (too much unfinished, or more than ten in a minute), `no-secret` and `busy` 503 (a backup or a restore), and `failed` for anything else. Nothing was taken, except that after `failed` nobody knows: keep the work and send the same id later.
