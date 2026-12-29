import { layerOn } from "./areas.ts";

export const LAZURIO_BOTS = "Lazurio Bots";
export const lazurioName = (upstream: string): string => layerOn() ? LAZURIO_BOTS : upstream;
