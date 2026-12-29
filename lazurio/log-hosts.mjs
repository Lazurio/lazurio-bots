// Preloaded by check-off.mjs: writes down every name the program looks up, and by what code.
import dns from "node:dns"; import { appendFileSync } from "node:fs"; import { syncBuiltinESMExports } from "node:module"; import net from "node:net";
const file = process.env.LAZURIO_HOSTS_LOG;
const note = (host) => { if (typeof host === "string" && !/^(localhost|127\.|::1|0\.0\.0\.0)/.test(host)) appendFileSync(file, `${host}\t${(new Error().stack ?? "").split("\n").slice(3, 9).map((line) => line.trim()).join(" < ")}\n`); };
const lookup = dns.lookup; dns.lookup = (host, ...rest) => { note(host); return lookup(host, ...rest); };
const connect = net.Socket.prototype.connect; net.Socket.prototype.connect = function (...args) { const to = Array.isArray(args[0]) ? args[0][0] : args[0]; note(to?.host); return connect.apply(this, args); };
const fetching = globalThis.fetch; globalThis.fetch = (input, init) => { try { note(new URL(typeof input === "string" ? input : input.url ?? String(input)).hostname); } catch { /* not an address */ } return fetching(input, init); };
syncBuiltinESMExports();
