// What our layer keeps in the data folder, as a backup has to know it (server/workspace-backup*.ts). The archive's database is taken by
// SQLite's own snapshot, like upstream's, and never its live log; the copies are files that no longer change.
//
// A team's export is its owner's, and leaves out what is one member's alone. Whose an archived conversation was is no longer on upstream's
// records, so every archived one counts as private there: the archive stays out, and so does whatever else still carries its name or only it
// used. So does the record of handed-over work, which holds what a bot said last.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

export const ARCHIVE_FOLDER = "lazurio-archive", ARCHIVE_DATABASE = "lazurio-archive.db";
export const ARCHIVE_SNAPSHOT = { [ARCHIVE_DATABASE]: "lazurio-archive-snapshot.db" };
export const ARCHIVE_SIDECARS = [`${ARCHIVE_DATABASE}-wal`, `${ARCHIVE_DATABASE}-shm`];

/** By the name alone, in whatever spelling a file system takes for the same. */
export const keptFromTeam = (path: string): boolean => /^lazurio-(?:archive|work)/.test(path.toLowerCase());

/** Every conversation that has a copy, and the uploads they name. An archive that cannot be read stops the export: then nobody knows. */
export function archivedIn(dataDir: string): { threads: string[]; uploads: string[] } {
  const file = join(dataDir, ARCHIVE_DATABASE);
  if (!existsSync(file)) return { threads: [], uploads: [] };
  const book = new DatabaseSync(file, { readOnly: true, timeout: 5_000 });
  try {
    return { threads: (book.prepare("SELECT thread_id AS id FROM copies").all() as Array<{ id: string }>).map(({ id }) => id), uploads: (book.prepare("SELECT DISTINCT name FROM uploads").all() as Array<{ name: string }>).map(({ name }) => name) };
  } finally { book.close(); }
}
