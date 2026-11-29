import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Inbox } from "lucide-react";

/**
 * One consistent empty state for list pages: icon + line + optional
 * guidance and action. Empty states used to range from a bare mono line
 * ("No applications yet.") to an icon + two lines — now they all read
 * the same.
 */
export default function EmptyState({
  icon: Icon = Inbox,
  title,
  body,
  action,
}: {
  icon?: LucideIcon;
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-soft bg-bg px-4 py-10 text-center">
      <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-soft bg-bg2 text-text3">
        <Icon size={18} />
      </span>
      <p className="text-sm font-semibold text-textDefault">{title}</p>
      {body ? <p className="max-w-sm text-sm text-text3">{body}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}
