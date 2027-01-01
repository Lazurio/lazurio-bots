// Makes the team of HenryBot (henry.ts), for `openmausbot bot create --template HenryBot`. There is one in an Environment: two would both take
// the same work. Whether it is there already and the making of it are one step here, so two who ask at once do not both get one.
import { importPackageDocument, type PackageImportDeps } from "../package-import.ts";
import { PASS, type RouteHandler } from "../routes/pass.ts";
import { parsePackageDocument } from "../../shared/package-format.ts";
import { layerOn } from "../../shared/lazurio/areas.ts";
import { HENRY, henryAmong } from "./henry.ts";

export const TEAMS = "/api/lazurio/teams";
export interface TeamDeps {
  imports(): Promise<PackageImportDeps>;
  /** Held while bots are made, so no backup or restore runs over it. */
  claim(): () => void;
}

/** An address of the server's own, and an admin's: upstream lets nobody else to an address it does not know. */
export function lazurioTeams(deps: TeamDeps): RouteHandler {
  if (!layerOn()) return async () => PASS;
  return async ({ req, path, method, json, readBody, res }) => {
    if (path !== TEAMS) return PASS;
    if (method !== "POST") return json(res, 405, { error: "method not allowed", code: "method" });
    if ((await readBody(req) as { template?: unknown } | null)?.template !== "HenryBot") return json(res, 400, { error: "there is one template: HenryBot", code: "template" });
    const release = deps.claim();
    try {
      const document = parsePackageDocument(HENRY.document, { trust: "file" }), imports = await deps.imports();
      // Nothing is waited for from here on.
      const there = henryAmong(imports.store.bots);
      if (there) return json(res, 409, { error: `a team from HenryBot is here already, with ${there.name} (id ${there.id})`, code: "here" });
      const made = importPackageDocument(document, { trust: "file", mode: "add" }, imports);
      if (made.alreadyAdded) throw new Error("the team was not made");
      return json(res, 201, { team: made.section, release: HENRY.release, bots: made.bots.map(({ id, name }) => ({ id, name })) });
    } finally { release(); }
  };
}
