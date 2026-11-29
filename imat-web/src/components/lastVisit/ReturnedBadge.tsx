/**
 * "Returned for changes" pill for manager lists (news, wiki, evidence,
 * reports) and the dashboard home. A returned item is a draft carrying a
 * review note — the approver sent it back and the author has not
 * resubmitted it yet. Pure presentational marker; callers decide who
 * sees it (author, approver, or anyone who can see the row).
 */
export default function ReturnedBadge() {
  return (
    <span className="inline-flex items-center rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 text-[10px] font-semibold text-warning">
      Returned for changes
    </span>
  );
}
