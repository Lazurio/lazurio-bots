// What the archive of finished automatic work (server/lazurio/archive-host.ts) tells the page.
export const ARCHIVE_ADDRESS = "/api/lazurio/archive";
export interface ArchiveHit { threadId: string; botId: string; botName: string; title: string; createdAt: number; archivedAt: number; request?: string; snippet?: string }
export interface ArchivedConversation {
  messages: Array<{ id: string; at: number; role: string; text: string; from?: string; /** Not on the branch the conversation ended on. */ otherVersion?: true }>;
  /** How many attachments it has; they stay in the archive. */
  files: number;
}
