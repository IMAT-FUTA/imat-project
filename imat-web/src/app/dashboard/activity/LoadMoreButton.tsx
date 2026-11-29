"use client";

import Link from "next/link";

// "Load more" for the activity timeline: remembers the last entry the
// member could see, so after the page reloads with 200 more rows the
// view jumps back to that entry instead of the top of the list.
export default function LoadMoreButton({ href, lastLogId }: { href: string; lastLogId: string }) {
  return (
    <Link
      href={href}
      scroll={false}
      onClick={() => {
        try {
          window.sessionStorage.setItem("imat:activity-anchor", lastLogId);
        } catch {
          // Storage unavailable — the list still loads, just from the top.
        }
      }}
      className="inline-flex items-center gap-2 rounded-lg border border-soft bg-bg2 px-4 py-2 text-sm font-semibold text-textDefault hover:border-primary hover:text-primary transition-colors"
    >
      Load 200 more
    </Link>
  );
}
