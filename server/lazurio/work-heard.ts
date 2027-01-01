// What upstream's routine manager tells of its runs (server/index.ts), for the record of handed-over work (work.ts) and for the archive
// (archive-host.ts): the last state of a run is heard even when the run is dropped in the same moment.
import { layerOn } from "../../shared/lazurio/areas.ts";
import type { RoutineRun } from "../routines.ts";

type Who = "work" | "archive";
const listeners: Partial<Record<Who, (run: RoutineRun) => void>> = {}, early: Record<Who, RoutineRun[]> = { work: [], archive: [] };

export function workHeard(frame: Record<string, unknown>): void {
  if (frame.kind !== "routine.run" || !layerOn()) return;
  for (const who of ["work", "archive"] as const) { const listener = listeners[who]; if (listener) listener(frame.run as RoutineRun); else early[who].push(frame.run as RoutineRun); }
}
/** One listener each, the latest. What changed before it came waits for it. */
export function listenToRuns(who: Who, listener: (run: RoutineRun) => void): void {
  listeners[who] = listener;
  for (const run of early[who].splice(0)) listener(run);
}

let keep: ((threadId: string) => void) | null = null;
/** A conversation goes into the archive: what its bot said last is kept by the record of the work, for the service that asks later. */
export const workLeaves = (threadId: string): void => keep?.(threadId);
export function keepWhatLeaves(with_: (threadId: string) => void): void { keep = with_; }
