import { layerOn } from "./areas.ts";

export const LAZURIO_BOTS = "Lazurio Bots";
/** The main bot of an Environment, as the Chat Coordinator is its main chat. Short, so it fits under its face. Upstream makes it, keeps it from being deleted
 * and lets people rename it. */
export const BOT_COORDINATOR = "Coordinator";
export const lazurioName = (upstream: string): string => layerOn() ? LAZURIO_BOTS : upstream;
export const mainBotName = (upstream: string): string => layerOn() ? BOT_COORDINATOR : upstream;
