import Link from "next/link";
import { BookOpen, Clock3, Plus, Search } from "lucide-react";
import { createSupabaseClient } from "@/lib/supabase/server";
import { formatDistanceToNow } from "date-fns";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import { canApproveContent, isMemberAuthor } from "@/lib/access";
import { markdownToPlainText } from "@/lib/markdown";
import EmptyState from "@/components/ui/EmptyState";
import MobileFilterPanel from "@/components/ui/MobileFilterPanel";
import WikiNewBadge from "@/components/lastVisit/WikiNewBadge";
import ReturnedBadge from "@/components/lastVisit/ReturnedBadge";

export const dynamic = "force-dynamic";

type WikiPage = {
  id: string;
  title: string;
  slug: string;
  category: string;
  created_at: string;
  updated_at: string;
  status: "draft" | "pending_approval" | "published" | null;
  review_note: string | null;
  author_id: string | null;
  content_markdown: string | null;
  author: { full_name: string } | null;
};

const CATEGORIES = ["SOPs", "Assessment Guides", "Past Reports", "Decisions", "Operations"];

export default async function WikiIndexPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; category?: string; mine?: string; status?: string; sort?: string }>;
}) {
  const { q = "", category = "", mine = "", status = "", sort = "" } = await searchParams;
  const mineOnly = mine === "1";
  const selectedStatus =
    status === "draft" || status === "pending_approval" || status === "published" ? status : "all";
  const selectedSort = sort === "title" ? "title" : "updated";
  const supabase = await createSupabaseClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Any member (except applicants, who are not members yet) can write.
  // Wiki editors publish directly; everyone else submits for approval.
  let canWrite = false;
  let isApprover = false;
  if (user?.id) {
    const { data: profile } = await supabase
      .from("users")
      .select("role")
      .eq("id", user.id)
      .single();

    canWrite = isMemberAuthor(profile?.role);
    isApprover = canApproveContent(profile?.role);
  }

  // RLS already limits the rows: published pages for everyone, plus own
  // drafts/pending for authors and everything for approvers.
  const { data, error } = await supabase
    .from("wiki_pages")
    .select("id, title, slug, category, created_at, updated_at, status, review_note, author_id, content_markdown, author:users!wiki_pages_author_id_fkey(full_name)")
    .order("updated_at", { ascending: false });

  const allPages = (data ?? []) as unknown as WikiPage[];
  const pendingCount = allPages.filter((page) => page.status === "pending_approval").length;

  // Search + category + mine + status filter (server-side, via the URL).
  // Sort: Recently updated (default) or Title A–Z.
  const query = q.trim().toLowerCase();
  const pages = allPages
    .filter((page) => {
      if (mineOnly && page.author_id !== user?.id) return false;
      if (selectedStatus !== "all" && page.status !== selectedStatus) return false;
      if (category && page.category !== category) return false;
      if (!query) return true;
      const haystack = `${page.title} ${page.category} ${page.author?.full_name ?? ""} ${markdownToPlainText(page.content_markdown ?? "")}`.toLowerCase();
      return haystack.includes(query);
    })
    .sort((a, b) =>
      selectedSort === "title"
        ? a.title.localeCompare(b.title)
        : Date.parse(b.updated_at) - Date.parse(a.updated_at),
    );

  // Link builder for the chips and the Clear action: preserves the other
  // filters, so toggling "My pages" never loses the search or the status.
  const withParams = (overrides: Record<string, string | undefined>) => {
    const params = new URLSearchParams();
    const next: Record<string, string | undefined> = {
      q: q || undefined,
      category: category || undefined,
      mine: mineOnly ? "1" : undefined,
      status: selectedStatus !== "all" ? selectedStatus : undefined,
      sort: selectedSort !== "updated" ? selectedSort : undefined,
      ...overrides,
    };
    for (const [key, value] of Object.entries(next)) {
      if (value) params.set(key, value);
    }
    const qs = params.toString();
    return qs ? `/dashboard/wiki?${qs}` : "/dashboard/wiki";
  };
  const hasFilters = Boolean(q || category || mineOnly || selectedStatus !== "all" || selectedSort !== "updated");

  return (
    <div className="mx-auto max-w-6xl animate-in fade-in duration-500 px-4 py-4 sm:px-6 sm:py-6">
      <Breadcrumbs className="mb-3 sm:mb-8" />

      <div className="mb-3 sm:mb-8 flex flex-col gap-3">
        <div className="inline-flex items-center gap-2 text-primary font-mono text-sm uppercase tracking-wider bg-primary/10 px-3 py-1 rounded-full border border-primary/20 w-fit">
          <BookOpen size={16} /> Knowledge Base
        </div>
        <h1 className="text-2xl md:text-3xl font-bold text-textDefault">Operational wiki and internal guides</h1>
        <p className="hidden text-text2 max-w-2xl sm:block">Reference notes, procedures, and internal knowledge pages for IMAT members.</p>
        <p className="text-sm text-text3">
          {pages.length} of {allPages.length} page{allPages.length === 1 ? "" : "s"}
        </p>
        {isApprover && pendingCount > 0 && (
          <>
            <p className="w-fit rounded-full border border-warning/40 bg-warning/10 px-3 py-1 text-xs font-semibold text-warning">
              {pendingCount} page{pendingCount === 1 ? "" : "s"} awaiting review
            </p>
            <Link href="/dashboard/approvals" className="btn btn-outline btn-sm">
              View all approvals →
            </Link>
          </>
        )}
        {canWrite && (
          <div>
            <Link href="/dashboard/wiki/new" aria-label="Create page" title="Create page" className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary hover:brightness-110 text-white font-semibold text-sm transition-colors">
              <Plus size={16} /> <span className="hidden sm:inline">Create Page</span>
            </Link>
          </div>
        )}
      </div>

      {/* Search + category + status + sort filter */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Link
          href={mineOnly ? withParams({ mine: undefined }) : withParams({ mine: "1" })}
          aria-pressed={mineOnly}
          className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors ${mineOnly ? "border-primary bg-primary/10 text-primary" : "border-soft bg-bg text-textDefault hover:border-primary"}`}
        >
          My pages
        </Link>
      </div>
      <MobileFilterPanel
        badge={
          (q.trim() ? 1 : 0) +
          (category ? 1 : 0) +
          (mineOnly ? 1 : 0) +
          (selectedStatus !== "all" ? 1 : 0) +
          (selectedSort !== "updated" ? 1 : 0)
        }
        summary={
          <span className="text-xs font-normal text-text3">
            {pages.length} of {allPages.length}
          </span>
        }
      >
      {/* Search on its own row, then category / status / sort / Search on a
          wrapping row: one packed row squeezes the search field down to a
          sliver over the category select and clips the Search button. */}
      <form method="get" className="mb-4 sm:mb-6 space-y-3">
        {mineOnly && <input type="hidden" name="mine" value="1" />}
        <div className="relative">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text3" />
          <input
            type="search"
            name="q"
            defaultValue={q}
            placeholder="Search titles, content, or author"
            aria-label="Search wiki pages"
            className="w-full rounded-lg border border-soft bg-bg2 py-2.5 pl-9 pr-3 text-sm text-textDefault placeholder:text-text3 focus:border-primary focus:outline-none"
          />
        </div>
        <div className="flex flex-wrap items-center gap-3">
        <select
          name="category"
          defaultValue={category}
          aria-label="Filter by category"
          className="rounded-lg border border-soft bg-bg2 px-3 py-2.5 text-sm text-textDefault focus:border-primary focus:outline-none"
        >
          <option value="">All categories</option>
          {CATEGORIES.map((item) => (
            <option key={item} value={item}>{item}</option>
          ))}
        </select>
        <select
          name="status"
          defaultValue={selectedStatus}
          aria-label="Filter by status"
          className="rounded-lg border border-soft bg-bg2 px-3 py-2.5 text-sm text-textDefault focus:border-primary focus:outline-none"
        >
          <option value="all">All statuses</option>
          <option value="draft">Draft</option>
          <option value="pending_approval">Pending approval</option>
          <option value="published">Published</option>
        </select>
        <select
          name="sort"
          defaultValue={selectedSort}
          aria-label="Sort pages"
          className="rounded-lg border border-soft bg-bg2 px-3 py-2.5 text-sm text-textDefault focus:border-primary focus:outline-none"
        >
          <option value="updated">Recently updated</option>
          <option value="title">Title A–Z</option>
        </select>
        <button type="submit" aria-label="Search" title="Search" className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-white hover:brightness-110 transition-colors">
          <Search size={16} /> <span className="hidden sm:inline">Search</span>
        </button>
        {hasFilters && (
          <Link href={withParams({ q: undefined, category: undefined })} className="text-center text-sm font-semibold text-primary hover:underline">
            Clear
          </Link>
        )}
        </div>
      </form>
      </MobileFilterPanel>

      {error ? (
        <EmptyState
          icon={BookOpen}
          title="Could not load the wiki"
          body="Something went wrong while loading the pages. Check your connection and try again."
          action={
            <Link href="/dashboard/wiki" className="text-sm font-semibold text-primary hover:underline">
              Try again
            </Link>
          }
        />
      ) : pages.length === 0 ? (
        allPages.length === 0 ? (
          <EmptyState
            icon={BookOpen}
            title="No articles yet"
            body={canWrite ? "Be the first to document a procedure or decision — create the first guide." : "No guides have been published yet. Ask a documentation officer or an admin to add the first one."}
            action={canWrite ? (
              <Link href="/dashboard/wiki/new" className="text-sm font-semibold text-primary hover:underline">
                Create the first guide
              </Link>
            ) : undefined}
          />
        ) : (
          <EmptyState
            icon={BookOpen}
            title="No pages match"
            body="Try a different search or category."
            action={
              <Link href={withParams({ q: undefined, category: undefined })} className="text-sm font-semibold text-primary hover:underline">
                Clear search
              </Link>
            }
          />
        )
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {pages.map((page) => {
            const excerpt = markdownToPlainText(page.content_markdown ?? "").slice(0, 140);
            return (
              <article key={page.id} className="group flex flex-col glass-panel rounded-xl p-6 transition-colors hover:border-primary shadow-lg shadow-black/5">
                <Link href={`/dashboard/wiki/${page.slug}`} className="flex flex-1 flex-col">
                  <div className="text-xs font-mono uppercase tracking-wider text-text3 mb-3 flex flex-wrap items-center gap-2">
                    <span>{page.category}</span>
                    <WikiNewBadge createdAt={page.created_at} updatedAt={page.updated_at} />
                    {page.status === "draft" && page.review_note && (page.author_id === user?.id || isApprover) && (
                      <ReturnedBadge />
                    )}
                    {page.status === "pending_approval" && (
                      <span className="rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 text-[10px] font-semibold text-warning">Pending approval</span>
                    )}
                    {page.status === "draft" && (
                      <span className="rounded-full border border-soft bg-bg px-2 py-0.5 text-[10px] font-semibold text-text3">Draft</span>
                    )}
                  </div>
                  <h2 className="text-xl font-bold text-textDefault group-hover:text-primary transition-colors mb-3 line-clamp-2">{page.title}</h2>
                  {excerpt && (
                    <p className="mb-6 text-sm text-text2 leading-relaxed line-clamp-2">{excerpt}</p>
                  )}
                  <div className="flex items-center justify-between gap-4 text-xs text-text3 font-mono mt-auto pt-4 border-t border-soft">
                    <span className="flex items-center gap-2"><Clock3 size={14} /> {formatDistanceToNow(new Date(page.updated_at), { addSuffix: true })}</span>
                    <span>{page.author?.full_name ?? "Unknown author"}</span>
                  </div>
                </Link>
                {page.status === "draft" && page.review_note && (page.author_id === user?.id || isApprover) && (
                  <p className="mt-4 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-textDefault">
                    <span className="font-semibold">Returned for changes: </span>
                    {page.review_note}
                  </p>
                )}
                {page.status === "pending_approval" && isApprover && (
                  <div className="mt-4 border-t border-soft pt-4">
                    <Link href="/dashboard/approvals" className="btn btn-outline btn-sm">
                      Review in approvals →
                    </Link>
                  </div>
                )}
                {page.status === "pending_approval" && !isApprover && page.author_id === user?.id && (
                  <p className="mt-4 text-xs text-text3">Waiting for an owner or admin to review this page.</p>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
