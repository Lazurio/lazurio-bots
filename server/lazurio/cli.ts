// The command line's seams. It loads nothing but the list, since the shell asks it on every Tab.
import { layerOn, OFF_COMMANDS, OFF_OPTIONS } from "../../shared/lazurio/areas.ts";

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
  const options = [...OFF_OPTIONS].join("|");
  return kept.join("\n").replace(new RegExp(` \\| (?:${options})(?: HOST)?(?![a-z-])`, "g"), "").replace(new RegExp(` \\[(?:${options})(?: HOST)?\\]`, "g"), "");
}
