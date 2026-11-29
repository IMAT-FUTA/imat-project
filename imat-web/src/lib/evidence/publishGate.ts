/**
 * Resolved-only publish rule for evidence.
 *
 * Evidence goes on the public board only once its linked issue is resolved.
 * Enforced in both publish paths: direct publish by an editor/approver in
 * the evidence manager (client-side, with a toast) and approval of a
 * pending item in the shared approve path (lib/approvals/decide, server).
 * The homepage board also filters to resolved-linked items as a backstop,
 * so evidence for a defect that is later reopened drops off the board.
 */

export const EVIDENCE_UNRESOLVED_MESSAGE =
  "Evidence can only be published once the linked issue is resolved.";

export const EVIDENCE_UNLINKED_MESSAGE =
  "Link this evidence to a resolved issue before publishing it.";

export function canPublishEvidence(defectStatus: string | null | undefined): boolean {
  return defectStatus === "resolved";
}
