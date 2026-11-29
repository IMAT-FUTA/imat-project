import { PublicListSkeleton } from "@/components/ui/skeleton";

/** Loading skeleton shaped like this page — shown while the route loads. */
export default function Loading() {
  return <PublicListSkeleton variant="cards" />;
}
