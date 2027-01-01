// Runs the vectors of the Environment browser's contract (lazurio/browser-contract/vectors/README.md) against our copy of the module.
// This half touches neither Node nor a page, so the server's and the page's toolchain run the same lines. After the Platform's
// tests/fixtures/browser-contract-vectors.ts, which is the reference.

export type Layout = Readonly<Record<string, unknown>>;
export interface Case {
  name: string;
  call: string;
  args?: readonly unknown[];
  expect?: unknown;
  directory?: Layout;
  alive?: readonly number[];
  daemon?: { socket: string; reply: string | null; removes?: readonly string[]; locks?: boolean; unreadable?: boolean };
  heard?: readonly string[];
  after?: Readonly<Record<string, { text?: string; json?: unknown; mode?: string }>>;
  steps?: ReadonlyArray<{ directory?: Layout; expect?: unknown; write?: string; changed?: boolean; mkdir?: string; retry?: boolean }>;
}
export interface VectorFile { schema: string; contract: string; cases: readonly Case[] }
export type Exports = Readonly<Record<string, unknown>>;
export type Call = (...args: unknown[]) => unknown;

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** What the words that begin with `$` stand for where a case runs; the pure part has none. */
export type Words = (text: string) => unknown;
export const noWords: Words = (text) => text;

/** A value of a case as the module takes it. */
export function decode(value: unknown, words: Words = noWords): unknown {
  if (typeof value === "string") return words(value);
  if (Array.isArray(value)) return value.map((item) => decode(item, words));
  if (!isRecord(value)) return value;
  if ("$" in value) {
    if (value.$ === "undefined") return undefined;
    throw new Error(`no value stands for ${String(value.$)}`);
  }
  if (isRecord(value.$map)) return new Map(Object.entries(value.$map).map(([key, item]) => [key, decode(item, words)]));
  if ("$json" in value) return JSON.stringify(decode(value.$json, words));
  if ("$repeat" in value) return String(value.$repeat).repeat(Number(value.times));
  if ("$ids" in value) return Array.from({ length: Number(value.$ids) }, (_, at) => (at + 1).toString(16).toUpperCase().padStart(32, "0"));
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, decode(item, words)]));
}

/** Where the result differs from what the case expects, or null. An object matches by the members the case names, a list and a Map
 * entry by entry, `{"$json": …}` by the value of a JSON text. */
export function differs(actual: unknown, expected: unknown, words: Words = noWords, at = "result"): string | null {
  const plain = (): string | null => {
    const wanted = decode(expected, words);
    return equal(actual, wanted) ? null : `${at} is ${show(actual)}, not ${show(wanted)}`;
  };
  const first = (found: Iterable<string | null>): string | null => { for (const one of found) if (one !== null) return one; return null; };
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual) || actual.length !== expected.length) return plain() ?? `${at} is no such list`;
    return first(expected.map((item, n) => differs(actual[n], item, words, `${at}[${n}]`)));
  }
  if (!isRecord(expected) || "$" in expected || "$repeat" in expected || "$ids" in expected) return plain();
  if ("$json" in expected) {
    if (typeof actual !== "string") return plain();
    let parsed: unknown;
    try { parsed = JSON.parse(actual); } catch { return `${at} is no JSON: ${actual}`; }
    return differs(parsed, expected.$json, words, `${at} as JSON`);
  }
  if (isRecord(expected.$map)) {
    const entries = expected.$map;
    if (!(actual instanceof Map) || !equal([...actual.keys()].sort(), Object.keys(entries).sort())) return `${at} is ${show(actual)}, not a Map with the keys ${Object.keys(entries).join(", ")}`;
    return first(Object.entries(entries).map(([key, item]) => differs(actual.get(key), item, words, `${at}.${key}`)));
  }
  if (!isRecord(actual)) return plain() ?? `${at} is no object`;
  return first(Object.entries(expected).map(([key, item]) => differs(actual[key], item, words, `${at}.${key}`)));
}

const show = (value: unknown): string => value instanceof Map ? `Map ${JSON.stringify([...value])}` : JSON.stringify(value) ?? String(value);
function equal(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, at) => equal(item, b[at]));
  if (a instanceof Map && b instanceof Map) return a.size === b.size && [...a].every(([key, item]) => b.has(key) && equal(item, b.get(key)));
  if (!isRecord(a) || !isRecord(b) || a instanceof Map || b instanceof Map) return false;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) => equal(a[key], b[key]));
}

export const throws = (value: unknown): boolean => isRecord(value) && value.$ === "throws";

/** One case of the pure part, or of a value either part exports. Null when it holds. */
export function runPure(entry: Case, target: unknown): string | null {
  if (typeof target !== "function") return entry.args === undefined ? differs(target, entry.expect) : `${entry.call} is no function`;
  const args = decode(entry.args ?? []) as unknown[];
  if (!throws(entry.expect)) return differs((target as Call)(...args), entry.expect);
  try { (target as Call)(...args); } catch { return null; }
  return "it did not throw";
}

/** What the README asks of the files themselves: each is v1 and of its contract, names a case once, and together they name every
 * export and nothing else. */
export function incomplete(files: Readonly<Record<string, VectorFile>>, exported: Exports): string[] {
  const wrong: string[] = [], called = new Set<string>();
  for (const [name, file] of Object.entries(files)) {
    if (file.schema !== "lazurio.browser-vectors.v1" || `${file.contract}.json` !== name || !file.cases.length) wrong.push(`${name} is no vector file of its contract`);
    const named = file.cases.map((entry) => `${entry.call}: ${entry.name}`);
    if (new Set(named).size !== named.length) wrong.push(`${name} names a case twice`);
    for (const entry of file.cases) called.add(entry.call);
  }
  for (const name of Object.keys(exported)) if (!called.has(name)) wrong.push(`${name} has no case`);
  for (const name of called) if (!(name in exported)) wrong.push(`${name} is no export`);
  return wrong;
}

/** Every case of the pure part, as a page runs them, where there is no directory and no daemon. */
export function runPurePart(files: Readonly<Record<string, VectorFile>>, pure: Exports): { ran: number; wrong: string[] } {
  const own: Record<string, VectorFile> = {}, wrong: string[] = [];
  let ran = 0;
  for (const [name, file] of Object.entries(files)) {
    const cases = file.cases.filter((entry) => entry.call in pure);
    if (cases.length) own[name] = { ...file, cases };
    for (const entry of cases) {
      ran += 1;
      let found: string | null;
      try { found = runPure(entry, pure[entry.call]); } catch (error) { found = String(error); }
      if (found) wrong.push(`${entry.call}: ${entry.name}: ${found}`);
    }
  }
  return { ran, wrong: [...wrong, ...incomplete(own, pure)] };
}
