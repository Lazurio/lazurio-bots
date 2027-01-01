// The folder every new bot starts in when its creation names none: in an Environment the Lazurio Folder, so that bots read its AGENTS.md
// and work in its worktrees, as the chats do. OMB_DEFAULT_BOT_CWD says which; it is the name the older MausBot has for it.
import { layerOn } from "../../shared/lazurio/areas.ts";
import { validateBotCwd } from "../bot-cwd.ts";

/** Checked as a bot's own folder is. What cannot be used stops the server at its start, not each bot later. */
export function defaultBotCwd(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const given = env.OMB_DEFAULT_BOT_CWD;
  if (!layerOn() || !given?.trim()) return undefined;
  const checked = validateBotCwd(given);
  if (!checked.ok) throw new Error(`OMB_DEFAULT_BOT_CWD: ${checked.error}`);
  return checked.cwd ?? undefined;
}
/** An empty folder is an answer as well: that bot keeps a folder of its own. */
export const newBotCwd = (asked: string | undefined, env?: NodeJS.ProcessEnv): string | undefined => asked ?? defaultBotCwd(env);
