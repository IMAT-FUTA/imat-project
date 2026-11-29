"use client";

import { motion, Variants } from "framer-motion";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Building2,
  Camera,
  CheckCircle,
  Clock,
  FileText,
  Gauge,
  Megaphone,
  ShieldCheck,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { useSiteStats } from "@/hooks/useSiteStats";
import { createSupabaseClient } from "@/lib/supabase/client";
import { markdownToPlainText } from "@/lib/markdown";
import {
  ANNOUNCEMENT_CARD_SELECT,
  ANNOUNCEMENT_CARD_SELECT_WITH_PIN,
  isMissingPinnedColumn,
  normalizeAnnouncementAuthor,
} from "@/lib/announcements";
import BoardGrid, { evidenceTicketLabel, type BoardItem } from "@/components/home/BoardGrid";
import YourReportStrip from "@/components/home/YourReportStrip";
import NotificationsHistoryPanel from "@/app/newsroom/NotificationsHistoryPanel";
import FilterChips from "@/components/list/FilterChips";
import { BOARD_CHIPS, boardCategory, type BoardChip } from "@/lib/defects";
import { getAnnouncementHref } from "@/lib/news";

type HomeAnnouncement = {
  id: string;
  slug: string | null;
  title: string;
  body: string;
  visibility: "public" | "members_only";
  published_at: string | null;
  image_url: string | null;
  topic: string | null;
  excerpt: string | null;
  is_pinned?: boolean | null;
  author: { full_name: string | null } | null;
};

const sectionReveal: Variants = {
  hidden: { opacity: 0, y: 22 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.5, ease: "easeOut" },
  },
};

function StatusStep({
  icon: Icon,
  index,
  label,
  text,
  tone,
}: {
  icon: LucideIcon;
  index: number;
  label: string;
  text: string;
  tone: string;
}) {
  return (
    <div className="card relative p-5">
      <div className="mb-4 flex items-start justify-between gap-3">
        <span className="font-mono text-2xl font-black tabular-nums" style={{ color: tone }}>
          {String(index).padStart(2, "0")}
        </span>
        <span
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg"
          style={{ color: tone, background: `color-mix(in oklab, ${tone} 12%, transparent)` }}
        >
          <Icon size={18} />
        </span>
      </div>
      <h3 className="text-sm font-black uppercase tracking-[0.14em] text-textDefault">{label}</h3>
      <p className="mt-2 text-sm leading-relaxed text-text2">{text}</p>
    </div>
  );
}

type HomeEvidenceItem = {
  id: string;
  title: string;
  description: string;
  category: string;
  before_image_url: string;
  after_image_url: string | null;
  before_caption?: string | null;
  after_caption?: string | null;
  sort_order?: number;
  is_active?: boolean;
  created_at: string;
  defect_id?: string | null;
};

export default function Home() {
  // The Evidence Board filter is remembered on this device instead of
  // resetting to "All" on every visit (retention audit batch 7).
  const [filter, setFilter] = useState<BoardChip>(() => {
    if (typeof window === "undefined") return "All";
    try {
      const saved = window.localStorage.getItem("imat_home_evidence_filter");
      return saved && (BOARD_CHIPS as readonly string[]).includes(saved) ? (saved as BoardChip) : "All";
    } catch {
      return "All";
    }
  });
  // "Show more" grows the board past the first 3 instead of forcing a
  // trip to /evidence for anything beyond them.
  const [visibleCount, setVisibleCount] = useState(3);
  const [evidenceItems, setEvidenceItems] = useState<HomeEvidenceItem[]>([]);
  const [linkedDefects, setLinkedDefects] = useState<Map<string, { id: string; title: string }>>(new Map());
  const [boardLoading, setBoardLoading] = useState(true);
  const [announcements, setAnnouncements] = useState<HomeAnnouncement[]>([]);
  const [newsLoading, setNewsLoading] = useState(true);
  const { stats, loading } = useSiteStats(60000);

  useEffect(() => {
    try {
      window.localStorage.setItem("imat_home_evidence_filter", filter);
    } catch {
      // Storage unavailable — the filter still works, it just is not remembered.
    }
  }, [filter]);

  useEffect(() => {
    const loadBoard = async () => {
      const supabase = createSupabaseClient();
      const { data } = await supabase
        .from("evidence_gallery")
        .select("id, title, description, category, before_image_url, after_image_url, before_caption, after_caption, sort_order, is_active, created_at, defect_id, defects!inner(status)")
        .eq("is_active", true)
        .eq("status", "published")
        // Backstop for the resolved-only publish rule: only evidence whose
        // linked issue is resolved reaches the board, so evidence for an
        // issue that is later reopened drops off (unlinked items are
        // excluded by the inner join).
        .eq("defects.status", "resolved")
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: false })
        // The board shows 3 at a time with "Show more" — fetch enough
        // for a few taps instead of only the first page.
        .limit(12);

      const evidence = (data ?? []) as HomeEvidenceItem[];
      setEvidenceItems(evidence);

      // Resolve the linked issue title for each evidence item, for the
      // "Linked issue" line on its card.
      const ids = Array.from(
        new Set(evidence.map((item) => item.defect_id).filter((id): id is string => Boolean(id)))
      );
      if (ids.length > 0) {
        const { data: linked } = await supabase.from("defects").select("id, title").in("id", ids);
        setLinkedDefects(
          new Map(((linked ?? []) as Array<{ id: string; title: string }>).map((d) => [d.id, d]))
        );
      } else {
        setLinkedDefects(new Map());
      }
      setBoardLoading(false);
    };

    const loadAnnouncements = async () => {
      const supabase = createSupabaseClient();
      const pinnedResult = await supabase
        .from("announcements")
        .select(ANNOUNCEMENT_CARD_SELECT_WITH_PIN)
        .eq("visibility", "public")
        .eq("status", "published")
        .order("is_pinned", { ascending: false })
        .order("published_at", { ascending: false })
        .limit(2);
      let data: unknown[] | null = pinnedResult.data;
      let error = pinnedResult.error;

      if (isMissingPinnedColumn(error)) {
        const fallback = await supabase
          .from("announcements")
          .select(ANNOUNCEMENT_CARD_SELECT)
          .eq("visibility", "public")
          .eq("status", "published")
          .order("published_at", { ascending: false })
          .limit(2);

        data = fallback.data as unknown[] | null;
        error = fallback.error;
      }

      if (error) {
        setNewsLoading(false);
        return;
      }

      setAnnouncements(
        ((data ?? []) as unknown as Array<Omit<HomeAnnouncement, "author"> & { author: { full_name: string | null } | { full_name: string | null }[] | null }>).map(
          normalizeAnnouncementAuthor
        )
      );
      setNewsLoading(false);
    };

    void loadBoard();
    void loadAnnouncements();
  }, []);

  // Evidence only: the board is the published before/after record. Issues
  // live on the tracker (/issues) and are reached from the buttons in the
  // section header; each evidence card still links to its own issue.
  const boardItems = useMemo<BoardItem[]>(() => {
    return evidenceItems
      .map((item) => ({
        key: `evidence-${item.id}`,
        title: item.title,
        description: item.description,
        chip: boardCategory(item.category),
        date: item.created_at,
        beforeImage: item.before_image_url,
        afterImage: item.after_image_url,
        beforeCaption: item.before_caption ?? null,
        afterCaption: item.after_caption ?? null,
        href: item.defect_id ? `/issues/${item.defect_id}` : "/evidence",
        status: item.after_image_url ? "resolved" : "assessed",
        ticketLabel: evidenceTicketLabel(item.category, item.id),
        linkedDefect: item.defect_id ? linkedDefects.get(item.defect_id) ?? null : null,
      }))
      .sort((a, b) => +new Date(b.date) - +new Date(a.date));
  }, [evidenceItems, linkedDefects]);

  const chipCounts = useMemo(() => {
    const counts: Record<string, number> = { All: boardItems.length };
    for (const chip of BOARD_CHIPS) {
      if (chip !== "All") counts[chip] = boardItems.filter((item) => item.chip === chip).length;
    }
    return counts;
  }, [boardItems]);

  const filteredBoard = useMemo(
    () => (filter === "All" ? boardItems : boardItems.filter((item) => item.chip === filter)),
    [boardItems, filter]
  );
  const visibleBoard = useMemo(() => filteredBoard.slice(0, visibleCount), [filteredBoard, visibleCount]);

  // The four Operations Board stat tiles are links: each one opens the
  // list it counts, so a tile is a way in, not a dead number.
  const cards = useMemo(
    () => [
      { label: "Defects Reported", value: stats.reported, icon: AlertTriangle, tone: "var(--danger)" as const, href: "/issues" },
      { label: "Under Assessment", value: stats.underAssessment, icon: Clock, tone: "var(--warning)" as const, href: "/issues?status=under_assessment" },
      { label: "Issues Resolved", value: stats.resolved, icon: ShieldCheck, tone: "var(--success)" as const, href: "/issues?status=resolved" },
      { label: "Active Members", value: stats.activeMembers, icon: Users, tone: "var(--primary)" as const, href: "/members" },
    ],
    [stats]
  );

  return (
    <div className="flex w-full flex-col">
      <section className="relative overflow-hidden bg-bg2 text-textDefault">
        <div className="blueprint-grid absolute inset-0 opacity-20" />
        <div className="relative mx-auto grid max-w-7xl items-center gap-10 px-4 py-14 sm:px-6 lg:min-h-[640px] lg:grid-cols-[1.05fr_0.95fr]">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55 }}
          >
            <h1 className="max-w-4xl text-balance text-4xl font-black leading-[0.96] tracking-tight text-textDefault sm:text-5xl lg:text-7xl">
              IMAT Infrastructure Command Center
            </h1>

            <p className="mt-6 max-w-2xl text-base leading-relaxed text-text2 sm:text-lg">
              A structured reporting and evidence platform for campus defects, technical review, and verified maintenance follow-through.
            </p>

            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link
                href="/report"
                className="btn-accent btn-lg"
              >
                Report Issue
                <ArrowRight size={16} />
              </Link>
              <Link
                href="/issues"
                className="btn-outline btn-lg"
              >
                View Tracker
                <Gauge size={16} />
              </Link>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.12 }}
            className="rounded-lg border border-borderDark bg-surface p-4 shadow-lg shadow-black/20 sm:p-5"
          >
            <div className="mb-4 flex items-center justify-between border-b border-borderDark pb-4">
              <div>
                <p className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-text3">Operations Board</p>
                <h2 className="mt-1 text-2xl font-black tracking-tight text-textDefault">Live Infrastructure Metrics</h2>
              </div>
              <span
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg"
                style={{ color: "var(--accent)", background: "color-mix(in oklab, var(--accent) 12%, transparent)" }}
              >
                <Activity size={20} />
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {cards.map((stat) => (
                <Link
                  key={stat.label}
                  href={stat.href}
                  className="rounded-md border border-borderDark bg-bg2 p-4 transition-colors hover:border-primary/50"
                  style={{ borderColor: `color-mix(in oklab, ${stat.tone} 28%, transparent)` }}
                >
                  <div className="mb-4 flex items-center justify-between">
                    <span
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
                      style={{ color: stat.tone, background: `color-mix(in oklab, ${stat.tone} 12%, transparent)` }}
                    >
                      <stat.icon size={17} />
                    </span>
                  </div>
                  <p className="font-mono text-4xl font-black tabular-nums text-textDefault">{loading ? <span className="skeleton-shimmer inline-block h-9 w-14 rounded" /> : stat.value}</p>
                  {/* Counts are all-time totals. */}
                  <p className="mt-2 text-[11px] font-bold uppercase tracking-[0.15em] text-text3">{stat.label} · all time</p>
                </Link>
              ))}
            </div>

            <div className="mt-4 grid gap-2 text-xs text-text2 sm:grid-cols-3">
              <div className="rounded border border-borderDark bg-surface p-3">
                <span className="block font-mono text-[11px] uppercase tracking-[0.16em]" style={{ color: "var(--primary)" }}>Input</span>
                Public reports
              </div>
              <div className="rounded border border-borderDark bg-surface p-3">
                <span className="block font-mono text-[11px] uppercase tracking-[0.16em]" style={{ color: "var(--warning)" }}>Review</span>
                Technical assessment
              </div>
              <div className="rounded border border-borderDark bg-surface p-3">
                <span className="block font-mono text-[11px] uppercase tracking-[0.16em]" style={{ color: "var(--success)" }}>Output</span>
                Verified closure
              </div>
            </div>

            <Link
              href="/portal/analytics"
              className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-text2 transition-colors hover:text-accent"
            >
              View campus analytics <ArrowRight size={13} />
            </Link>
          </motion.div>
        </div>
      </section>

      {/* "Your report DEF-X is now …" — only for the visitor's own remembered report. */}
      <YourReportStrip />

      {/* The newsroom History button lives here too, so a visitor on the
          homepage can see what's new or unread without going to /newsroom. */}
      <NotificationsHistoryPanel />

      <motion.section
        variants={sectionReveal}
        initial="hidden"
        whileInView="visible"
        viewport={{ once: true, amount: 0.18 }}
        className="pt-12 lg:pt-16 pb-8 lg:pb-10"
      >
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="mb-8 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
            <div>
              <p className="eyebrow">Field Intelligence</p>
              <h2 className="page-title">Evidence Ticket Board</h2>
              <p className="page-lede">
                Published before-and-after proof that reported defects turn into verified repairs.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link href="/evidence" className="btn-outline btn-sm">
                View all evidence <ArrowRight size={15} />
              </Link>
              <Link href="/issues" className="btn-outline btn-sm">
                View issue tracker <ArrowRight size={15} />
              </Link>
              <Link href="/map" className="btn-outline btn-sm">
                View campus map <ArrowRight size={15} />
              </Link>
              <Link href="/report" className="btn btn-accent btn-sm">
                Record an issue <ArrowRight size={15} />
              </Link>
            </div>
          </div>

          <div className="mb-7">
            <FilterChips
              chips={BOARD_CHIPS.map((chip) => ({ id: chip, label: chip, count: chipCounts[chip] ?? 0 }))}
              activeId={filter}
              onChange={(id) => setFilter(id as BoardChip)}
              ariaLabel="Filter board by category"
            />
          </div>

          {boardLoading ? (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 3 }).map((_, index) => (
                <div key={index} className="h-[420px] animate-pulse rounded-lg border border-borderDark bg-bg2" />
              ))}
            </div>
          ) : boardItems.length === 0 ? (
            <div className="empty-state">
              <Camera size={28} className="mx-auto mb-3 text-text3" />
              <p className="font-bold text-textDefault">No evidence items are published yet.</p>
              <p className="mt-1">Evidence appears here once a repair is verified — report a defect to start one.</p>
              <Link href="/report" className="btn btn-accent btn-sm mt-4">
                Report a defect
              </Link>
            </div>
          ) : filteredBoard.length === 0 ? (
            <div className="empty-state">
              Nothing in this category yet — try another filter.
            </div>
          ) : (
            <>
              <BoardGrid items={visibleBoard} />
              <div className="mt-7 flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
                <p className="text-xs font-mono uppercase tracking-wider text-text3">
                  Showing {visibleBoard.length} of {filteredBoard.length} record{filteredBoard.length === 1 ? "" : "s"}
                  {filter !== "All" ? ` in ${filter}` : ""}
                </p>
                {visibleBoard.length < filteredBoard.length && (
                  <button
                    type="button"
                    onClick={() => setVisibleCount((count) => count + 3)}
                    className="btn-outline btn-sm"
                  >
                    Show more
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </motion.section>

      <motion.section
        variants={sectionReveal}
        initial="hidden"
        whileInView="visible"
        viewport={{ once: true, amount: 0.18 }}
        className="border-y border-borderDark bg-bg2/70 pt-8 lg:pt-10 pb-12 lg:pb-16"
      >
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="mb-8 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
            <div>
              <p className="eyebrow">Newsroom</p>
              <h2 className="page-title">Latest Broadcasts</h2>
            </div>
            <Link href="/newsroom" className="btn-outline btn-sm">
              Open Newsroom <ArrowRight size={15} />
            </Link>
          </div>

          {newsLoading ? (
            <div className="grid gap-4 md:grid-cols-2">
              {Array.from({ length: 2 }).map((_, index) => (
                <div key={index} className="h-40 animate-pulse rounded-lg border border-borderDark bg-bg3" />
              ))}
            </div>
          ) : announcements.length === 0 ? (
            <div className="empty-state">
              <Megaphone size={28} className="mx-auto mb-3 text-text3" />
              <p className="font-bold text-textDefault">No public broadcasts are published yet.</p>
              <p className="mt-1">Check back soon — new broadcasts appear here first.</p>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {announcements.map((item) => (
                <Link
                  key={item.id}
                  href={getAnnouncementHref(item.slug ?? item.id)}
                  className="card card-hover group overflow-hidden p-0"
                >
                  {item.image_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={item.image_url} alt="" className="aspect-video w-full object-cover" />
                  ) : null}
                  <div className="p-5">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[10px] font-black uppercase tracking-[0.18em] text-accent">
                          {item.is_pinned ? "Pinned Broadcast" : item.visibility === "public" ? "Public Broadcast" : "Internal Broadcast"}
                        </span>
                        {item.topic ? (
                          <span className="rounded-full border border-soft bg-bg2 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-text2">
                            {item.topic}
                          </span>
                        ) : null}
                      </span>
                      <span className="text-[11px] text-text3">
                        {item.published_at ? formatDistanceToNow(new Date(item.published_at), { addSuffix: true }) : ""}
                      </span>
                    </div>
                    <h3 className="line-clamp-2 text-lg font-black text-textDefault group-hover:text-accent">{item.title}</h3>
                    <p className="mt-3 line-clamp-3 text-sm leading-relaxed text-text2">
                      {item.excerpt?.trim() || markdownToPlainText(item.body).slice(0, 180)}
                    </p>
                    {item.author?.full_name ? (
                      <p className="mt-3 text-xs font-semibold text-text3">By {item.author.full_name}</p>
                    ) : null}
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </motion.section>

      <motion.section
        variants={sectionReveal}
        initial="hidden"
        whileInView="visible"
        viewport={{ once: true, amount: 0.18 }}
        className="pt-12 lg:pt-16 pb-8 lg:pb-10"
      >
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="mb-8 max-w-3xl">
            <p className="eyebrow">Complaint To Closure</p>
            <h2 className="page-title">Traceable Maintenance Workflow</h2>
          </div>
          <div className="relative">
            {/* Connector: a dashed line across the step numbers on desktop,
                visible only in the gaps between cards. On phones the steps
                stack, so a vertical dashed line runs down the number
                column instead. */}
            <div aria-hidden="true" className="absolute left-[12.5%] right-[12.5%] top-9 hidden border-t-2 border-dashed border-borderDark md:block" />
            <div aria-hidden="true" className="absolute bottom-6 left-[2.6rem] top-6 border-l-2 border-dashed border-borderDark md:hidden" />
            <div className="relative grid gap-4 md:grid-cols-4">
              <StatusStep index={1} icon={Camera} label="Report" text="Students submit structured defect data, photos, GPS, category, and severity." tone="var(--danger)" />
              <StatusStep index={2} icon={FileText} label="Verify" text="Field and technical officers assess the defect and validate the record." tone="var(--warning)" />
              <StatusStep index={3} icon={Building2} label="Route" text="Works Department liaison receives clean, actionable infrastructure context." tone="var(--primary)" />
              <StatusStep index={4} icon={CheckCircle} label="Resolve" text="Before / after evidence and status updates close the public accountability loop." tone="var(--success)" />
            </div>
          </div>
        </div>
      </motion.section>

      <section className="mx-auto max-w-7xl px-4 pb-4 sm:px-6">
        <div className="flex flex-col items-start justify-between gap-3 rounded-xl border border-soft bg-bg2 px-5 py-4 sm:flex-row sm:items-center">
          <p className="text-sm text-text2">
            <span className="font-semibold text-textDefault">Questions?</span> How to report, track a
            report, or join IMAT — answered in one place.
          </p>
          <Link
            href="/faq"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/10 px-4 py-2 text-sm font-semibold text-primary transition-colors hover:bg-primary/15"
          >
            Read the FAQ <ArrowRight size={15} />
          </Link>
        </div>
      </section>

    </div>
  );
}
