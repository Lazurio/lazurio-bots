# Handing work to a bot

Contract 1 of `server/lazurio/work.ts`: how another service of the same Environment, such as the intake from GitHub and WhatsApp, hands work to a bot and learns how it ended. The service and Bots are released apart; within contract 1 only members are added.

**Whose job is what.** The service decides what is work, whom it belongs to, whether to try again and what a result means, and it keeps the record of every id it ever handed over. Bots takes work once, runs it, says what state it is in and stops it. Bots reads no GitHub and the service calls no model.

**Who may call.** An admin. A service on this computer is the owner by upstream's rule (no browser, no proxy). The address of the running server is in its data folder (`server/lazurio/own-server.ts`).

| Request | Answer |
| --- | --- |
| `GET /api/lazurio/work` | `{contract, startedAt}`. A real answer of the running server, for watching it from outside. |
| `PUT /api/lazurio/work/<source>` `{bot, instructions, maxPending?}` | `{bot: {id, name}, paused}`. Opens the source, or brings it up to date. `bot` is an id or an exact name. |
| `POST /api/lazurio/work/<source>` `{id, event, payload}` | 201 `{duplicate: false, work}`, or 200 `{duplicate: true, work}` |
| `GET /api/lazurio/work/<source>[?id=…]` | `{work: […]}`, newest first |
| `POST /api/lazurio/work/<source>/stop` `{id, reason}` | `{work}`; also ends what the work handed on |

`<source>` is a name such as `github`. People see it in Automations as `Lazurio: github` and may pause it there. The bot gets `instructions` and, marked as outside data, `event` and `payload`.

**Once.** `id` has at most 200 characters; a longer one is the service's to shorten. When 201 arrives, the work is on the disk. When no answer arrives, send the same id again: it starts nothing twice, before a restart or after it. Bots remembers ids for seven days. Later ones only the service knows, so it must never send an id that it has in its own record.

**Work.**

- `state`: `queued`, `running`, `waiting`, `held` (the run has ended, something it handed on has not) or `ended`. Hand over nothing else for the same thing before `ended`.
- `waitsFor`: `person` or `team`, when it waits for one.
- `outcome`, once ended: `completed`, `failed`, `cancelled`.
- `cause`: why it ended without the bot's own end, or why it waits to start again: `server` (Bots restarted or lost the turn), `model` (the AI stopped answering or had a fault), `limit`, `sign-in`, `not-started`, `time-limit`, `stopped`, `no-result` (the bot ended without a word), `failed` (anything else). Fixed words, so they may be told outside.
- `retries`, `retryAt`: Bots starts it again by itself. Do not hand it over again meanwhile.
- `progressAt`: the last sign of life in it or in anything it handed on. Missing after a restart until the next one.
- `result`: `{kind, url?}` from the last line of the bot's last message, `LAZURIO-RESULT <kind> <https address>`. It is the bot's claim; the service checks it. The instructions name the kinds.
- `report`: the end of that message, at most 4,000 characters. It may hold anything: never put it on a public page.

An id that is not in the list is unknown here: never taken, or its record is already gone.

**Refusals** are `{error, code}`; go by `code`: `invalid` 400, `unknown` 404, `not-open` 409, `paused` 409, `bot-ambiguous` 409, `bot-missing` 410, `full` 429 (too much unfinished, or more than ten in a minute), `no-secret` and `busy` 503 (a backup or a restore), `failed` otherwise. Nothing was taken; keep the work and try later.
