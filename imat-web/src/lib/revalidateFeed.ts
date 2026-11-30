import { revalidatePath } from "next/cache";
import { PUBLIC_DEFECTS_FEED_PATH } from "@/lib/defects";

/**
 * Purge the cached public defects feed after any write that changes
 * what it serves — a new report, a dashboard lifecycle change (status,
 * edit, delete), a comment created, hidden or deleted. Call it in the
 * same code path as the write, after the write succeeds, so a
 * just-reported defect is visible on the next load right away instead
 * of waiting out the feed's 30s cache window.
 *
 * Best-effort on purpose: a purge failure must never turn a successful
 * write into an error for the caller — the feed's 30s max-age is the
 * fallback bound in that case.
 */
export function revalidatePublicDefectsFeed() {
  try {
    revalidatePath(PUBLIC_DEFECTS_FEED_PATH);
  } catch (error) {
    console.warn(
      "Public defects feed revalidation failed; the 30s cache bound applies.",
      error,
    );
  }
}
