import type { Metadata } from "next";
import { Suspense } from "react";
import { buildPageMetadata } from "@/lib/seo";
import SearchClient from "./SearchClient";

export const metadata: Metadata = buildPageMetadata({
  title: "Search · IMAT FUTA",
  description: "Search defects, news, the knowledge base, evidence and members across IMAT FUTA.",
  path: "/search",
});

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q = "" } = await searchParams;
  // useSearchParams() inside SearchClient needs a Suspense boundary.
  return (
    <Suspense
      fallback={
        <div className="mx-auto min-h-screen max-w-7xl px-4 py-14 sm:px-6 md:py-20">
          <div className="h-10 w-64 animate-pulse rounded bg-surface" />
        </div>
      }
    >
      <SearchClient initialQuery={q} />
    </Suspense>
  );
}
