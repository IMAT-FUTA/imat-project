/**
 * Reporter self-delete window (like the visitor comment delete, but
 * time-boxed): a visitor who just submitted a report can delete it for
 * 10 minutes afterwards, using the delete token issued at submit time.
 * After that the report is permanent for the reporter — only owner/admin
 * can delete it. The window is enforced server-side in
 * DELETE /api/defects/[id]; the client only uses this to show or hide
 * the delete button, never to decide by itself.
 */

export const REPORTER_DELETE_WINDOW_MS = 10 * 60 * 1000;

export function isWithinReporterDeleteWindow(createdAt: string, now: number = Date.now()): boolean {
  const createdMs = new Date(createdAt).getTime();
  if (Number.isNaN(createdMs)) return false;
  return now - createdMs >= 0 && now - createdMs <= REPORTER_DELETE_WINDOW_MS;
}
