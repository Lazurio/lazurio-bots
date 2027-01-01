// The command line's seams. It loads nothing but the list, since the shell asks it on every Tab.
import { layerOn, OFF_COMMANDS, OFF_OPTIONS } from "../../shared/lazurio/areas.ts";

/** Ours, for what upstream has no command for. */
const OWN_COMMANDS = new Set(["routine", "webhook", "bot"]);

/** A command that is ours or off, with its exit code. Null leaves it to upstream. */
export async function lazurioCommand(argv: readonly string[]): Promise<number | null> {
  const off = lazurioRefusal(argv);
  if (off) { console.error(off); return 2; }
  return layerOn() && OWN_COMMANDS.has((argv[0] === "help" ? argv[1] : argv[0]) ?? "") ? (await import("./automations/main.ts")).runAutomations(argv) : null;
}

/** What to say to a command that is off, or null to run it. */
export function lazurioRefusal(argv: readonly string[]): string | null {
  if (!layerOn()) return null;
  const command = argv[0] === "help" ? argv[1] : argv[0];
  const off = command !== undefined && OFF_COMMANDS.has(command) ? command : argv.map((arg) => arg.split("=")[0]!).find((arg) => OFF_OPTIONS.has(arg));
  return off === undefined ? null : `${off} is not part of Lazurio Bots. Use the Environment's own tools.`;
}

/** Help without what is off: an entry starts at the margin or at two spaces, its deeper lines belong to it. */
export function lazurioUsage(text: string): string {
  if (!layerOn()) return text;
  let dropped = false;
  const kept = text.split("\n").filter((line) => {
    const entry = /^(?: {2})?(?:openmausbot )?(--[a-z-]+|[a-z][a-z-]*)(?![a-z-])/.exec(line);
    if (entry) dropped = OFF_COMMANDS.has(entry[1]!) || OFF_OPTIONS.has(entry[1]!);
    else if (!line.trim()) dropped = false;
    return !dropped;
  });
  const options = [...OFF_OPTIONS].join("|"), next = kept.findLastIndex((line) => /^ {2}openmausbot /.test(line)) + 1;
  // Only upstream's list of every command names ours too; its other texts are about one command.
  if (kept.some((line) => line.startsWith("  openmausbot new-bot"))) kept.splice(next, 0, "  openmausbot routine | webhook | bot    scheduled work, addresses other apps call, a bot's profile (help routine)");
  return kept.join("\n").replace(new RegExp(` \\| (?:${options})(?: HOST)?(?![a-z-])`, "g"), "").replace(new RegExp(` \\[(?:${options})(?: HOST)?\\]`, "g"), "");
}
