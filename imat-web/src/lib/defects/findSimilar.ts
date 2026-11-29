/**
 * Duplicate / similar-report matching. Before a new defect is submitted, the
 * reporter is warned when an already-open defect looks like the same issue,
 * so the same collapsed drain is not reported five times.
 *
 * Matching is deliberately simple and transparent. Within the same
 * category and zone, a match needs the same defect type or a similar title.
 * A similar title (word-overlap >= 0.25) ALSO matches across categories:
 * a reporter who files "Cracked walkway slab near the Obanla academic core" under
 * Structures should still be warned about the identical open report under
 * Walkways. Title similarity is word-overlap (Jaccard) over normalised
 * words, ignoring short filler words.
 */

export type SimilarCandidate = {
  id: string;
  title: string;
  category: string;
  defect_type: string;
  status: string;
  campus_zone_id: string | null;
  zoneName: string | null;
};

const STOPWORDS = new Set([
  "the", "and", "near", "with", "from", "that", "this", "there", "here",
  "outside", "inside", "around", "beside", "front", "back", "area", "block",
]);

function words(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !STOPWORDS.has(w)),
  );
}

/** 0–1 word-overlap score between two titles. */
export function titleSimilarity(a: string, b: string): number {
  const wa = words(a);
  const wb = words(b);
  if (wa.size === 0 || wb.size === 0) return 0;
  let shared = 0;
  for (const w of wa) if (wb.has(w)) shared += 1;
  return shared / (wa.size + wb.size - shared);
}

export type SimilarMatch = SimilarCandidate & { score: number };

/**
 * Rank open defects against a draft report. Same-category defects in the
 * same zone match on the same defect type or a title score of at least
 * 0.25; a title score of at least 0.25 also matches across categories, so
 * an exact-title duplicate filed under the wrong category still warns.
 * The zone is optional on the public form — without a zone, matches on
 * category + type/title only. Returns at most `limit` matches, best
 * first.
 */
export function findSimilarDefects(
  draft: { title: string; category: string; defect_type: string; campus_zone_id: string | null },
  open: SimilarCandidate[],
  limit = 3,
): SimilarMatch[] {
  const scored: SimilarMatch[] = [];
  for (const d of open) {
    if (d.status === "resolved") continue;
    if (draft.campus_zone_id && d.campus_zone_id && d.campus_zone_id !== draft.campus_zone_id) continue;
    const score = titleSimilarity(draft.title, d.title);
    const sameType = Boolean(draft.defect_type) && d.defect_type === draft.defect_type;
    if (d.category === draft.category) {
      if (!sameType && score < 0.25) continue;
      scored.push({ ...d, score: sameType ? Math.max(score, 0.5) : score });
    } else {
      // Cross-category: only a similar title counts — a matching defect
      // type in another category is not the same issue.
      if (score < 0.25) continue;
      scored.push({ ...d, score });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit);
}
