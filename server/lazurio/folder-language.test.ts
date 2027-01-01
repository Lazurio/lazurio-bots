// The language a place speaks until somebody sets one: its Folder's, which whoever runs the server gives it.
import { afterEach, expect, test, vi } from "vitest";
import type { AppConfig } from "../config.ts";
import { lazurioConfig } from "./layer.ts";

afterEach(() => vi.unstubAllEnvs());

test("the place speaks its Folder's language until somebody sets another", () => {
  const language = (given: string, set?: string) => {
    vi.stubEnv("LAZURIO_LANGUAGE", given);
    return lazurioConfig({ language: set } as AppConfig).language;
  };
  expect([language("cs"), language(" CS "), language("cs", "de"), language("cs", "")]).toEqual(["cs", "cs", "de", "cs"]);
  for (const unknown of ["", "czech language", "../cs"]) expect(language(unknown)).toBeUndefined();
});
