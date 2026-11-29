"use client";

import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PREV_PATH_KEY } from "@/components/layout/NavigationTracker";

/**
 * A Back link that returns to the parent list WITH its filters. When the
 * visitor arrived from that list inside the app (recorded by
 * NavigationTracker as the full URL, path + query), router.back() restores
 * the exact list URL from history — filters included. Otherwise (direct
 * link, shared URL, search result) it pushes the list URL, so Back can
 * never leave the site.
 * It stays a real <a href> so middle-click / open-in-new-tab still works
 * (those open the plain list URL).
 */
export default function BackLink({
  href,
  label,
  className,
}: {
  /** Plain list URL used as the href and as the fallback destination. */
  href: string;
  /** List name, shown after "Back to". */
  label: string;
  className?: string;
}) {
  const router = useRouter();

  return (
    <a
      href={href}
      onClick={(e) => {
        e.preventDefault();
        let prev: string | null = null;
        try {
          prev = sessionStorage.getItem(PREV_PATH_KEY);
        } catch {
          prev = null;
        }
        // The stored previous URL carries its query string; compare
        // pathnames so a filtered list still counts as "came from here".
        const prevPath = prev ? prev.split("?")[0] : null;
        if (prevPath === href) {
          router.back();
        } else {
          router.push(href);
        }
      }}
      className={`inline-flex w-fit items-center gap-2 text-sm font-semibold text-primary hover:underline ${className ?? ""}`}
    >
      <ArrowLeft size={16} /> Back to {label}
    </a>
  );
}
