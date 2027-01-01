// The cases of the contract's Node part: each in a directory of its own, with the daemon it describes (vectors/README.md).
import { chmod, lstat, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { decode, differs, isRecord, throws, type Call, type Case, type Layout, type Words } from "./vectors.ts";

/** Null when the case holds. */
export async function runNode(entry: Case, call: Call): Promise<string | null> {
  const dir = await mkdtemp(join(tmpdir(), "browser-contract-"));
  const locked: string[] = [], servers: Server[] = [], heard: string[] = [], later: Promise<void>[] = [];
  let changes = 0;
  const words: Words = (text) => text === "$alive" ? (pid: number) => (entry.alive ?? []).includes(pid)
    : text === "$read" ? (path: string) => readFile(join(dir, path), "utf8")
      : text === "$pid" ? process.pid
        : text === "$changed" ? () => { changes += 1; }
          : text.startsWith("$dir") ? dir + text.slice("$dir".length) : text;

  /** Files first, then the modes, so a file can lie in a directory that cannot be listed. */
  const layOut = async (layout: Layout): Promise<void> => {
    const unreadable: string[] = [];
    for (const [path, what] of Object.entries(layout)) {
      const target = join(dir, path), shut = isRecord(what) && what.unreadable === true;
      if (shut) unreadable.push(target);
      if (path.endsWith("/")) { await mkdir(target, { recursive: true }); continue; }
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, String(shut ? what.text ?? "" : decode(what, words)));
    }
    for (const path of unreadable.sort().reverse()) { await chmod(path, 0o000); locked.push(path); }
  };

  const listen = async (daemon: NonNullable<Case["daemon"]>): Promise<void> => {
    const path = join(dir, daemon.socket);
    const server = createServer((socket) => {
      let buffer = "";
      socket.on("data", (chunk) => {
        buffer += chunk.toString("utf8");
        const end = buffer.indexOf("\n");
        if (end < 0) return;
        heard.push(buffer.slice(0, end));
        buffer = "";
        if (daemon.reply === null) { socket.end(); return; }
        socket.write(`${daemon.reply}\n`);
        later.push((async () => {
          for (const file of daemon.removes ?? []) await rm(join(dir, file), { force: true });
          if (daemon.locks) { locked.push(dir); await chmod(dir, 0o000); }
        })());
      });
    });
    servers.push(server);
    await new Promise<void>((ready) => server.listen(path, ready));
    if (daemon.unreadable) { await chmod(path, 0o000); locked.push(path); }
  };

  /** A watch may miss a change made the instant it starts, so the file is written until it is seen, for five seconds at most. */
  const writeUntil = async (path: string, seen: () => boolean): Promise<string | null> => {
    for (let n = 0, end = Date.now() + 5_000; ; n += 1) {
      if (Date.now() > end) return `no change was seen for ${path}`;
      await writeFile(path, `{"n":${n}}`);
      await new Promise((again) => setTimeout(again, 50));
      if (seen()) return null;
    }
  };

  const runSteps = async (steps: NonNullable<Case["steps"]>, result: unknown): Promise<string | null> => {
    const watch = isRecord(result) ? result : null;
    try {
      for (const [n, step] of steps.entries()) {
        if (step.directory) {
          for (const name of await readdir(dir)) await rm(join(dir, name), { recursive: true, force: true });
          await layOut(step.directory);
        }
        if (typeof result === "function") { const wrong = differs(await (result as Call)(), step.expect, words, `step ${n + 1}`); if (wrong) return wrong; }
        if (step.mkdir !== undefined) await mkdir(join(dir, step.mkdir), { recursive: true });
        if (step.retry && typeof watch?.retry === "function") (watch.retry as Call)();
        if (step.write !== undefined) { const before = changes, wrong = await writeUntil(join(dir, step.write), () => !step.changed || changes > before); if (wrong) return wrong; }
      }
      return null;
    } finally {
      if (typeof watch?.stop === "function") (watch.stop as Call)();
    }
  };

  const entries = async (below = ""): Promise<Record<string, { text?: string; mode: string }>> => {
    const found: Record<string, { text?: string; mode: string }> = {};
    for (const name of await readdir(join(dir, below))) {
      const path = below + name, info = await lstat(join(dir, path)), mode = (info.mode & 0o777).toString(8);
      if (info.isDirectory()) Object.assign(found, { [`${path}/`]: { mode } }, await entries(`${path}/`));
      else found[path] = { text: await readFile(join(dir, path), "utf8"), mode };
    }
    return found;
  };

  try {
    await layOut(entry.directory ?? {});
    if (entry.daemon) await listen(entry.daemon);
    const args = decode(entry.args ?? [], words) as unknown[];
    if (throws(entry.expect)) return await Promise.resolve().then(() => call(...args)).then(() => "it did not throw", () => null);
    const result = await call(...args);
    const wrong = entry.steps ? await runSteps(entry.steps, result) : differs(result, entry.expect, words);
    if (wrong) return wrong;
    if (entry.heard) { const missed = differs(heard, entry.heard, words, "what the daemon heard"); if (missed) return missed; }
    if (!entry.after) return null;
    const after = await entries(), listed = differs(Object.keys(after).sort(), Object.keys(entry.after).sort(), (text) => text, "the directory after");
    if (listed) return listed;
    for (const [path, wanted] of Object.entries(entry.after)) {
      const is = after[path]!;
      if (wanted.text !== undefined && is.text !== wanted.text) return `${path} holds ${is.text}`;
      if (wanted.json !== undefined) { const other = differs(is.text, { $json: wanted.json }, words, path); if (other) return other; }
      if (wanted.mode !== undefined && is.mode !== wanted.mode) return `${path} has mode ${is.mode}, not ${wanted.mode}`;
    }
    return null;
  } finally {
    // The daemon's own steps first, so nothing it locks after the call returned stays locked.
    await Promise.allSettled(later);
    for (const path of locked.reverse()) await chmod(path, 0o700).catch(() => undefined);
    for (const server of servers) await new Promise((closed) => server.close(closed));
    await rm(dir, { recursive: true, force: true });
  }
}
