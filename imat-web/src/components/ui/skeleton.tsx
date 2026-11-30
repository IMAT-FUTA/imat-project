import clsx from "clsx";
import MapSkeleton from "@/components/map/MapSkeleton";

/**
 * Shared skeleton kit — every page gets a loading skeleton shaped like
 * THAT page, not a generic spinner. Theme-aware tokens only (never
 * hard-coded white/grey); the branded teal shimmer lives in the
 * `.skeleton-block` class in globals.css. Phone-first: everything is
 * single-column on phones and opens up on wider screens.
 *
 * All pieces are plain presentational Server Components — safe to use in
 * `loading.tsx` files and in client pages' Suspense fallbacks alike.
 */

export function Sk({ className }: { className?: string }) {
  return <span aria-hidden="true" className={clsx("skeleton-block", className)} />;
}

function SkLine({ w = "w-full", className }: { w?: string; className?: string }) {
  return <Sk className={clsx("h-3.5", w, className)} />;
}

export function SkChipRow({ count = 5 }: { count?: number }) {
  return (
    <div className="flex flex-wrap gap-2" aria-hidden="true">
      {Array.from({ length: count }).map((_, i) => (
        <Sk key={i} className={clsx("h-8 rounded-full", i % 3 === 0 ? "w-20" : i % 3 === 1 ? "w-24" : "w-16")} />
      ))}
    </div>
  );
}

export function SkSearchBar({ className }: { className?: string }) {
  return <Sk className={clsx("h-11 w-full rounded-lg sm:max-w-sm", className)} />;
}

function SkHero({ withActions = true }: { withActions?: boolean }) {
  return (
    <div className="mb-6">
      <Sk className="mb-3 h-8 w-56 sm:w-72" />
      <SkLine w="w-full max-w-xl" />
      <SkLine w="w-2/3 max-w-md" className="mt-2" />
      {withActions && (
        <div className="mt-4 flex flex-wrap gap-2">
          <Sk className="h-10 w-32 rounded-lg" />
          <Sk className="h-10 w-28 rounded-lg" />
        </div>
      )}
    </div>
  );
}

function SkStatCards({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4" aria-hidden="true">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="rounded-xl border border-soft bg-bg2 p-4">
          <SkLine w="w-16" />
          <Sk className="mt-3 h-7 w-14" />
          <SkLine w="w-20" className="mt-2" />
        </div>
      ))}
    </div>
  );
}

export function SkListRows({ count = 5, withImage = false }: { count?: number; withImage?: boolean }) {
  return (
    <div className="space-y-3" aria-hidden="true">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="flex gap-3 rounded-xl border border-soft bg-bg2 p-4">
          {withImage && <Sk className="h-16 w-16 shrink-0 rounded-lg" />}
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-3">
              <SkLine w={i % 2 === 0 ? "w-3/4" : "w-2/3"} />
              <Sk className="h-6 w-16 shrink-0 rounded-full" />
            </div>
            <SkLine w="w-full" className="mt-2" />
            <SkLine w="w-1/2" className="mt-2" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function SkCards({ count = 6 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="overflow-hidden rounded-xl border border-soft bg-bg2">
          <Sk className="h-40 w-full !rounded-none" />
          <div className="p-4">
            <SkLine w="w-4/5" />
            <SkLine w="w-full" className="mt-2" />
            <SkLine w="w-1/2" className="mt-2" />
          </div>
        </div>
      ))}
    </div>
  );
}

function SkTable({ rows = 5 }: { rows?: number }) {
  return (
    <div className="overflow-hidden rounded-xl border border-soft bg-bg2" aria-hidden="true">
      <div className="flex gap-4 border-b border-soft bg-bg3/60 px-4 py-3">
        <Sk className="h-3.5 w-24" />
        <Sk className="h-3.5 w-32" />
        <Sk className="h-3.5 w-20" />
        <Sk className="h-3.5 w-24" />
      </div>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 border-b border-soft/60 px-4 py-3 last:border-b-0">
          <Sk className="h-4 w-28" />
          <Sk className="h-4 flex-1" />
          <Sk className="h-6 w-20 rounded-full" />
          <Sk className="h-4 w-16" />
        </div>
      ))}
    </div>
  );
}

function SkField({ withTextarea = false }: { withTextarea?: boolean }) {
  return (
    <div>
      <SkLine w="w-24" className="mb-2" />
      <Sk className={clsx("w-full rounded-lg", withTextarea ? "h-28" : "h-11")} />
    </div>
  );
}

export function SkFormBody({ fields = 6 }: { fields?: number }) {
  return (
    <div className="space-y-5" aria-hidden="true">
      {Array.from({ length: fields }).map((_, i) => (
        <SkField key={i} withTextarea={i === fields - 1} />
      ))}
      <div className="flex flex-wrap gap-2 pt-1">
        <Sk className="h-11 w-36 rounded-lg" />
        <Sk className="h-11 w-24 rounded-lg" />
      </div>
    </div>
  );
}

function SkParagraph({ lines = 4 }: { lines?: number }) {
  return (
    <div className="space-y-2.5" aria-hidden="true">
      {Array.from({ length: lines }).map((_, i) => (
        <SkLine key={i} w={i === lines - 1 ? "w-2/3" : "w-full"} />
      ))}
    </div>
  );
}

function SkTimeline({ count = 4 }: { count?: number }) {
  return (
    <div className="space-y-4" aria-hidden="true">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="flex gap-3">
          <Sk className="mt-1 h-3.5 w-3.5 shrink-0 rounded-full" />
          <div className="flex-1">
            <SkLine w={i % 2 === 0 ? "w-1/2" : "w-2/3"} />
            <SkLine w="w-1/3" className="mt-2" />
          </div>
        </div>
      ))}
    </div>
  );
}

function Shell({
  label,
  children,
  container = "mx-auto max-w-6xl px-4 py-6 sm:px-6",
}: {
  label: string;
  children: React.ReactNode;
  container?: string;
}) {
  return (
    <div role="status" aria-label={label} className={container}>
      {children}
    </div>
  );
}

/* ── Page skeletons ─────────────────────────────────────────────── */

export function HomeSkeleton() {
  return (
    <Shell label="Loading homepage" container="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <div className="mb-8 rounded-2xl bg-bg2 px-5 py-10 sm:px-10">
        <Sk className="h-9 w-3/4 max-w-lg sm:h-11" />
        <SkLine w="w-full max-w-xl" className="mt-4" />
        <SkLine w="w-2/3 max-w-md" className="mt-2" />
        <div className="mt-6 flex flex-wrap gap-2">
          <Sk className="h-11 w-40 rounded-lg" />
          <Sk className="h-11 w-32 rounded-lg" />
        </div>
      </div>
      <div className="mb-10">
        <SkStatCards count={4} />
      </div>
      <Sk className="mb-4 h-6 w-48" />
      <SkCards count={3} />
      <div className="mt-10">
        <Sk className="mb-4 h-6 w-40" />
        <SkListRows count={3} />
      </div>
    </Shell>
  );
}

export function PublicListSkeleton({
  variant = "rows",
  withSearch = true,
}: {
  variant?: "rows" | "cards";
  withSearch?: boolean;
}) {
  return (
    <Shell label="Loading page">
      <SkHero />
      {withSearch && <SkSearchBar className="mb-4" />}
      <div className="mb-5">
        <SkChipRow />
      </div>
      {variant === "cards" ? <SkCards count={6} /> : <SkListRows count={5} withImage />}
    </Shell>
  );
}

export function DashboardListSkeleton() {
  return (
    <Shell label="Loading page" container="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <div className="mb-6">
        <Sk className="mb-3 h-8 w-56 sm:w-72" />
        <SkLine w="w-full max-w-xl" />
      </div>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <SkSearchBar className="mb-0 flex-1 sm:max-w-xs" />
        <Sk className="h-10 w-28 rounded-lg" />
      </div>
      <div className="mb-5">
        <SkChipRow />
      </div>
      <div className="hidden md:block">
        <SkTable rows={6} />
      </div>
      <div className="md:hidden">
        <SkListRows count={4} />
      </div>
    </Shell>
  );
}

export function DetailSkeleton({
  withImage = true,
  withTimeline = true,
}: {
  withImage?: boolean;
  withTimeline?: boolean;
}) {
  return (
    <Shell label="Loading details" container="mx-auto max-w-4xl px-4 pb-20 pt-6 sm:px-6">
      <SkLine w="w-48" className="mb-6" />
      <Sk className="mb-3 h-8 w-3/4 sm:h-9" />
      <div className="mb-5 flex flex-wrap gap-2">
        <Sk className="h-6 w-20 rounded-full" />
        <Sk className="h-6 w-24 rounded-full" />
        <Sk className="h-6 w-16 rounded-full" />
      </div>
      <SkLine w="w-1/2" className="mb-6" />
      {withImage && <Sk className="mb-6 h-56 w-full rounded-xl sm:h-72" />}
      <SkParagraph lines={5} />
      <div className="mt-8 flex flex-wrap gap-2">
        <Sk className="h-10 w-36 rounded-lg" />
        <Sk className="h-10 w-28 rounded-lg" />
      </div>
      {withTimeline && (
        <div className="mt-10">
          <Sk className="mb-4 h-6 w-40" />
          <SkTimeline count={4} />
        </div>
      )}
    </Shell>
  );
}

export function ArticleSkeleton() {
  return (
    <Shell label="Loading article" container="mx-auto max-w-3xl px-4 pb-20 pt-6 sm:px-6">
      <SkLine w="w-40" className="mb-6" />
      <Sk className="mb-3 h-9 w-full sm:h-10" />
      <Sk className="mb-4 h-9 w-2/3 sm:h-10" />
      <div className="mb-6 flex items-center gap-3">
        <Sk className="h-9 w-9 rounded-full" />
        <div className="flex-1">
          <SkLine w="w-32" />
          <SkLine w="w-24" className="mt-1.5" />
        </div>
      </div>
      <Sk className="mb-6 h-56 w-full rounded-xl sm:h-80" />
      <SkParagraph lines={5} />
      <div className="mt-6">
        <SkParagraph lines={4} />
      </div>
      <div className="mt-6">
        <SkParagraph lines={3} />
      </div>
    </Shell>
  );
}

export function FormSkeleton({ fields = 6 }: { fields?: number }) {
  return (
    <Shell label="Loading form" container="mx-auto max-w-4xl px-4 pb-20 pt-6 sm:px-6">
      <SkLine w="w-48" className="mb-6" />
      <Sk className="mb-3 h-8 w-64" />
      <SkLine w="w-full max-w-lg" className="mb-8" />
      <div className="rounded-xl border border-soft bg-bg2 p-5 sm:p-6">
        <SkFormBody fields={fields} />
      </div>
    </Shell>
  );
}

export function AuthSkeleton() {
  return (
    <Shell label="Loading sign-in" container="mx-auto flex min-h-[70vh] max-w-md flex-col justify-center px-4 py-10 sm:px-6">
      <div className="rounded-xl border border-soft bg-bg2 p-6 sm:p-8">
        <div className="mb-6 flex flex-col items-center text-center">
          <Sk className="mb-4 h-12 w-12 rounded-full" />
          <Sk className="mb-2 h-6 w-44" />
          <SkLine w="w-56" />
        </div>
        <div className="space-y-5">
          <SkField />
          <SkField />
          <Sk className="h-11 w-full rounded-lg" />
        </div>
        <SkLine w="w-40" className="mx-auto mt-5" />
      </div>
    </Shell>
  );
}

export function SearchSkeleton() {
  return (
    <Shell label="Loading search">
      <Sk className="mb-3 h-8 w-48" />
      <SkLine w="w-full max-w-lg" className="mb-6" />
      <Sk className="mb-4 h-12 w-full rounded-lg" />
      <div className="mb-6">
        <SkChipRow count={6} />
      </div>
      {["Defects", "News", "Knowledge base"].map((group) => (
        <div key={group} className="mb-8">
          <Sk className="mb-3 h-5 w-32" />
          <SkListRows count={3} />
        </div>
      ))}
    </Shell>
  );
}

export function AnalyticsSkeleton() {
  return (
    <Shell label="Loading analytics" container="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <SkLine w="w-40" className="mb-6" />
      <Sk className="mb-3 h-8 w-64" />
      <SkLine w="w-full max-w-lg" className="mb-6" />
      <div className="mb-6">
        <SkStatCards count={4} />
      </div>
      <div className="mb-6 grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-soft bg-bg2 p-4">
          <Sk className="mb-4 h-5 w-40" />
          <Sk className="h-56 w-full rounded-lg" />
        </div>
        <div className="rounded-xl border border-soft bg-bg2 p-4">
          <Sk className="mb-4 h-5 w-36" />
          <Sk className="h-56 w-full rounded-lg" />
        </div>
      </div>
      <SkTable rows={5} />
    </Shell>
  );
}

export function DashboardHomeSkeleton() {
  return (
    <Shell label="Loading dashboard" container="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <Sk className="mb-2 h-8 w-72" />
      <SkLine w="w-full max-w-md" className="mb-6" />
      <div className="mb-6">
        <SkStatCards count={4} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-soft bg-bg2 p-5">
          <Sk className="mb-4 h-5 w-44" />
          <SkListRows count={3} />
        </div>
        <div className="rounded-xl border border-soft bg-bg2 p-5">
          <Sk className="mb-4 h-5 w-36" />
          <SkParagraph lines={4} />
          <div className="mt-4 flex gap-2">
            <Sk className="h-10 w-28 rounded-lg" />
            <Sk className="h-10 w-28 rounded-lg" />
          </div>
        </div>
      </div>
    </Shell>
  );
}

/* ── Shell skeletons ───────────────────────────────────────────────
   The session-resolving loading branch of DashboardShell: the shell
   itself is still deciding between sidebar and top bar, so the
   skeleton mirrors the shell layout, not a page — a sidebar-shaped
   skeleton + content blocks for members, a plain content skeleton
   under the already-rendered Navbar for visitors. No visible text:
   "Loading…" lives only in the aria-label. */

export function DashboardShellSkeleton() {
  return (
    <div role="status" aria-label="Loading…" className="min-h-screen flex flex-col md:h-dvh md:flex-row md:overflow-hidden">
      <aside className="hidden w-72 flex-col border-r border-borderDark bg-surfaceStrong md:sticky md:top-0 md:flex md:h-dvh md:shrink-0" aria-hidden="true">
        <div className="flex items-center gap-3 border-b border-borderDark p-6">
          <Sk className="h-10 w-10 shrink-0 rounded-lg" />
          <div className="min-w-0 flex-1">
            <SkLine w="w-24" />
            <SkLine w="w-16" className="mt-2" />
          </div>
        </div>
        <div className="min-h-0 flex-grow space-y-2 overflow-hidden p-4">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 rounded-lg px-4 py-3">
              <Sk className="h-[18px] w-[18px] shrink-0 rounded" />
              <SkLine w={i % 3 === 0 ? "w-28" : i % 3 === 1 ? "w-36" : "w-24"} />
            </div>
          ))}
          <SkLine w="w-24" className="px-4 pb-1 pt-2" />
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 rounded-lg px-4 py-3">
              <Sk className="h-[18px] w-[18px] shrink-0 rounded" />
              <SkLine w={i % 2 === 0 ? "w-32" : "w-24"} />
            </div>
          ))}
        </div>
        <div className="border-t border-borderDark bg-bg2 p-4">
          <div className="flex items-center gap-3 rounded-md px-4 py-3">
            <Sk className="h-[18px] w-[18px] shrink-0 rounded" />
            <SkLine w="w-20" />
          </div>
        </div>
      </aside>
      <div className="flex-grow flex flex-col min-h-screen md:h-dvh md:min-h-0 md:overflow-y-auto">
        <div className="sticky top-0 z-10 flex h-16 items-center justify-between gap-2 border-b border-borderDark bg-surfaceStrong px-4 sm:px-6 md:px-8" aria-hidden="true">
          <SkLine w="w-48" />
          <div className="flex items-center gap-3">
            <Sk className="h-9 w-9 rounded-full" />
            <Sk className="h-9 w-9 rounded-full" />
            <Sk className="h-9 w-9 rounded-full" />
          </div>
        </div>
        <div className="flex-grow p-4 md:p-8">
          <Sk className="mb-2 h-8 w-72" />
          <SkLine w="w-full max-w-md" className="mb-6" />
          <div className="mb-6">
            <SkStatCards count={4} />
          </div>
          <SkListRows count={4} />
        </div>
      </div>
    </div>
  );
}

export function MapPageSkeleton() {
  return (
    <Shell label="Loading campus map" container="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <Sk className="mb-3 h-8 w-56" />
      <SkLine w="w-full max-w-xl" className="mb-5" />
      <div className="mb-4 flex flex-wrap gap-3">
        <SkSearchBar className="mb-0 flex-1 sm:max-w-xs" />
        <Sk className="h-10 w-24 rounded-lg" />
      </div>
      <div className="mb-4">
        <SkChipRow />
      </div>
      <div className="h-[420px] w-full overflow-hidden rounded-xl border border-soft sm:h-[520px]">
        <MapSkeleton />
      </div>
    </Shell>
  );
}

export function PortalSkeleton() {
  return (
    <Shell label="Loading portal">
      <div className="mb-8 rounded-2xl bg-bg2 px-5 py-8 sm:px-8">
        <Sk className="h-8 w-2/3 max-w-md" />
        <SkLine w="w-full max-w-lg" className="mt-4" />
        <SkLine w="w-1/2 max-w-sm" className="mt-2" />
      </div>
      <div className="mb-8">
        <SkStatCards count={3} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="rounded-xl border border-soft bg-bg2 p-5">
            <Sk className="mb-3 h-9 w-9 rounded-lg" />
            <Sk className="mb-2 h-5 w-3/4" />
            <SkLine w="w-full" />
            <SkLine w="w-2/3" className="mt-2" />
          </div>
        ))}
      </div>
    </Shell>
  );
}
