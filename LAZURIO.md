# Lazurio Bots

Bots of a Lazurio Environment: teams of AI bots with their own conversations, work and routines. It is built from
[OpenMausBot](https://github.com/milind-soni/OpenMausBot) (Apache-2.0) and is not affiliated with its authors. OpenMausBot
and MausBot are their trademarks, so the product here carries our name.

## The one rule

**Upstream's code stays as it is.** Taking a new release quickly matters more than a tidy tree, so what does not belong in an
Environment is switched off, never removed.

- What is off, and why, is one list: `shared/lazurio/areas.ts`.
- Our code lives in folders named `lazurio`. An upstream file calls it from one line, a *seam*. Every seam is listed with its
  reason in `lazurio/upstream/seams.txt`, and `lazurio/upstream/check-seams.sh` fails on any other change of upstream's files.
- "Off" is proven on the running program by `lazurio/check-off.mjs`: the address refuses, the bot is not offered the tool, its
  instructions and the command line's help do not mention it, and nothing is sent to upstream.

Before you change an upstream file, look for a place where one line is enough. A new seam needs a line in `seams.txt`.

## What the Environment gives instead

| Upstream's own | Here |
| --- | --- |
| Browser, cloud computers, Boat, phones on USB | The Environment's one browser (`agent-browser`, session `bot-<id>`) and its shell |
| App connections, MCP registry, research and memory services | The Environment's Integrations, shared with Lazurio Chat |
| Sign-ins, password store, accounts of the engines | The Environment's sign-ins and its vault |
| MausBot Cloud, tunnels, relay, published pages, updates, offers | Nothing. The Environment has its own address and Lazurio brings releases |

Past 1,000 live conversations, finished automatic work goes into an archive in the data folder and out of the live history, by
upstream's own removal (`server/lazurio/archive.ts` says what goes and what stays). It limits the harm of upstream's one file for all
conversations until their database is on; then it is measured again and may go. `lazurio/check-long-history.mjs` proves it.

**The main bot's template.** The Coordinator comes from `server/lazurio/templates/coordinator-bot.openmaus.json`, with its Czech beside it. To
change what it is told from the start, change the text and raise `release`: every main bot takes it over at its next start, field by field, and
only where nobody has changed it since (`server/lazurio/templates.ts`). Its language is the one set for the place (`language` in `config.json`). What no one may change is in `server/lazurio/prompt.ts`.

Bots start with full access, as chats in Lazurio Chat do. Narrower rights mean another Environment.

## Working here

```bash
npx pnpm@10.33.0 install --frozen-lockfile
lazurio/upstream/check-seams.sh
node --experimental-strip-types lazurio/check-off.mjs
```

A test or a server started by hand needs a data folder of its own (`OMB_DATA_DIR`) and its own ports (`OMB_PORT`,
`OMB_WEBHOOK_PORT`). Never point it at the data of a running installation.

Upstream's own tests run without the layer, so they keep saying whether upstream's code works with our seams in it:
`lazurio/upstream/suite.sh 1/8`, in a checkout nobody works in. What cannot pass here is in `lazurio/upstream/known-failures.txt`
with its reason. Our own tests run with the layer on, as every server does. So do those of
upstream that read every source file: `lazurio/upstream/rules.sh` runs them, for every pull request too, since a file of ours can break them.

## Releasing

[`lazurio/releasing/README.md`](lazurio/releasing/README.md): one archive, first as a pre-release, then the same one as stable.
