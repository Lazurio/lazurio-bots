// What the archive keeps in the data folder, as a backup has to know it (server/workspace-backup*.ts): its database is taken by SQLite's own
// snapshot, like upstream's, and never its live log; the copies are files that no longer change. A team's export is its owner's, and which
// member an archived conversation belonged to is no longer on upstream's records, so that export leaves the archive out whole.
export const ARCHIVE_FOLDER = "lazurio-archive", ARCHIVE_DATABASE = "lazurio-archive.db";
export const ARCHIVE_SNAPSHOT = { [ARCHIVE_DATABASE]: "lazurio-archive-snapshot.db" };
export const ARCHIVE_SIDECARS = [`${ARCHIVE_DATABASE}-wal`, `${ARCHIVE_DATABASE}-shm`];
/** By its name alone, in whatever spelling a file system takes for the same. */
export const ofArchive = (path: string): boolean => path.toLowerCase().split("/")[0]!.startsWith(ARCHIVE_FOLDER);
