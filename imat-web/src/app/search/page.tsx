import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo";
import SearchClient from "./SearchClient";

export const metadata: Metadata = buildPageMetadata({
  title: "Search | IMAT FUTA",
  description: "Search defects, news, the knowledge base, evidence and members across IMAT FUTA.",
  path: "/search",
});

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q = "" } = await searchParams;
  return <SearchClient initialQuery={q} />;
}
