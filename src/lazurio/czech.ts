// The Czech words, loaded like any other language's; registered in words.ts while our layer is on.
import type { LocalePack } from "@/locales";

export const czech = (): Promise<{ default: LocalePack }> => import("./cs.json");
