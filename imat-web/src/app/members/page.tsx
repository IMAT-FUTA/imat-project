"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import optimizeCloudinaryUrl from "@/lib/cloudinary";
import { createSupabaseClient } from "@/lib/supabase/client";
import { sortByRoleHierarchy, toRoleLabel } from "@/lib/roleHierarchy";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import RoleBadge from "@/components/RoleBadge";
import { GooeyInput } from "@/components/ui/gooey-input";
import FilterChips from "@/components/list/FilterChips";
import { useListUrlState } from "@/lib/useListUrlState";

type Member = {
  id: string;
  full_name: string;
  role: string;
  level: number | null;
  avatar_url: string | null;
  joined_at: string | null;
};

export default function MembersPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto min-h-screen max-w-7xl px-4 py-14 sm:px-6 md:py-20">
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, index) => (
              <div key={index} className="h-44 animate-pulse rounded-xl border border-borderDark bg-surface" />
            ))}
          </div>
        </div>
      }
    >
      <MembersContent />
    </Suspense>
  );
}

function MembersContent() {
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  // Main-content grid: 9 cards at a time with "Show more", so the page
  // never grows unboundedly as members join.
  const [visibleCount, setVisibleCount] = useState(9);
  // Search + role live in the URL (?q=&role=) so Back, refresh, and a
  // shared link restore the list — and so the About org chart can link
  // straight to a role's members.
  const [urlFilters, updateUrlFilters] = useListUrlState({ q: "", role: "all" });
  const search = urlFilters.q;
  const setSearch = (value: string) => updateUrlFilters({ q: value });
  const activeRole = urlFilters.role;
  const setActiveRole = (value: string) => updateUrlFilters({ role: value });
  // "New this intake" is judged against the latest intake cycle's open
  // date; with no cycle on record, the last 90 days stand in. The
  // fallback cutoff is captured when the data loads (an effect), not
  // during render — Date.now() is impure.
  const [intakeOpenDate, setIntakeOpenDate] = useState<string | null>(null);
  const [fallbackCutoff, setFallbackCutoff] = useState<number | null>(null);

  useEffect(() => {
    const loadMembers = async () => {
      const supabase = createSupabaseClient();
      // NOTE: email is deliberately NOT selected — this is a public page
      // and the Privacy page promises contact details are never shown
      // publicly.
      const [{ data }, { data: cycles }] = await Promise.all([
        supabase
          .from("users")
          .select("id, full_name, role, level, avatar_url, joined_at")
          .eq("status", "active")
          .limit(500),
        supabase
          .from("intake_cycles")
          .select("open_date")
          .order("open_date", { ascending: false })
          .limit(1),
      ]);

      setMembers(sortByRoleHierarchy((data ?? []) as Member[]));
      setIntakeOpenDate((cycles ?? [])[0]?.open_date ?? null);
      setFallbackCutoff(Date.now() - 90 * 24 * 60 * 60 * 1000);
      setLoading(false);
    };

    void loadMembers();
  }, []);

  const roles = useMemo(() => {
    const counts = new Map<string, number>();
    for (const member of members) counts.set(member.role, (counts.get(member.role) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [members]);

  const isNewThisIntake = (joinedAt: string | null) => {
    if (!joinedAt) return false;
    const joined = new Date(joinedAt).getTime();
    if (intakeOpenDate) return joined >= new Date(intakeOpenDate).getTime();
    return fallbackCutoff !== null && joined >= fallbackCutoff;
  };

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return sortByRoleHierarchy(
      members.filter((member) => {
        if (activeRole !== "all" && member.role !== activeRole) return false;
        if (!query) return true;
        // Typing "field officer" (with a space) used to match nothing,
        // because roles are stored as field_officer slugs — match the
        // display label too.
        return (
          member.full_name.toLowerCase().includes(query) ||
          member.role.toLowerCase().includes(query) ||
          toRoleLabel(member.role).toLowerCase().includes(query)
        );
      }),
    );
  }, [members, search, activeRole]);

  // "Show more" resets when the search or role filter changes.
  useEffect(() => {
    setVisibleCount(9);
  }, [search, activeRole]);

  return (
    <div className="mx-auto min-h-screen max-w-7xl px-4 py-14 sm:px-6 md:py-20">
      <Breadcrumbs className="mb-8" />

      <h1 className="page-title mb-3">IMAT Members</h1>
      <p className="text-text2 mb-2 max-w-2xl">
        Meet the active officers and members currently running infrastructure monitoring and advocacy across campus.
      </p>
      {!loading && (
        <p className="mb-8 text-sm font-semibold text-text3">
          {members.length} member{members.length === 1 ? "" : "s"}
          {search.trim() || activeRole !== "all" ? ` · ${filtered.length} matching your filters` : ""}
        </p>
      )}

      <div className="mb-6">
        <GooeyInput
          placeholder="Search by name or role..."
          ariaLabel="Search members by name or role"
          value={search}
          onChange={setSearch}
          onSearch={setSearch}
        />
      </div>

      {!loading && roles.length > 0 && (
        <div className="mb-8">
          <FilterChips
            chips={[
              { id: "all", label: "All roles", count: members.length },
              ...roles.map(([role, count]) => ({ id: role, label: toRoleLabel(role), count })),
            ]}
            activeId={roles.some(([role]) => role === activeRole) ? activeRole : "all"}
            onChange={setActiveRole}
            ariaLabel="Filter members by role"
          />
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="h-44 rounded-xl border border-borderDark bg-surface animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-borderDark border-dashed bg-surface p-8 text-center text-text3">
          {members.length === 0 ? (
            <>
              <p>No members are listed yet.</p>
              <Link href="/apply" className="mt-4 inline-block text-sm font-semibold text-primary hover:underline">
                Apply to join →
              </Link>
            </>
          ) : (
            <>
              <p>No members matched your search — try a different name or role.</p>
              <button
                type="button"
                onClick={() => updateUrlFilters({ q: "", role: "all" })}
                className="mt-4 text-sm font-semibold text-primary hover:underline"
              >
                Clear search
              </button>
            </>
          )}
        </div>
      ) : (
        <>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {filtered.slice(0, visibleCount).map((member) => {
            const initials = (member.full_name || "M").slice(0, 1).toUpperCase();
            const isNew = isNewThisIntake(member.joined_at);
            const joinedLabel = member.joined_at
              ? new Date(member.joined_at).toLocaleDateString(undefined, { month: "long", year: "numeric" })
              : null;
            return (
              <Link
                key={member.id}
                href={`/search?q=${encodeURIComponent(member.full_name)}`}
                className="glass-panel block rounded-xl p-5 transition-all hover:-translate-y-0.5 hover:border-primary/40"
                title={`See ${member.full_name} across the site`}
              >
                <div className="flex items-center gap-4">
                  <div className="h-16 w-16 rounded-xl border border-borderDark overflow-hidden bg-primary/10 flex items-center justify-center text-xl font-bold text-textDefault">
                    {member.avatar_url ? (
                      <Image
                        src={member.avatar_url && member.avatar_url.includes('res.cloudinary.com') ? optimizeCloudinaryUrl(member.avatar_url) : member.avatar_url}
                        alt={member.full_name}
                        width={64}
                        height={64}
                        unoptimized
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      initials
                    )}
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-lg font-black text-textDefault truncate" title={member.full_name}>{member.full_name}</h2>
                    <RoleBadge role={member.role} className="mt-1" />
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-borderDark pt-3 text-xs text-text3">
                  {member.level != null ? <span>Level {member.level}</span> : null}
                  {joinedLabel ? <span>Joined {joinedLabel}</span> : null}
                  {isNew ? (
                    <span className="rounded-full border border-success/40 bg-success/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-success">
                      New this intake
                    </span>
                  ) : null}
                </div>
              </Link>
            );
          })}
        </div>
        {filtered.length > visibleCount && (
          <div className="mt-8 text-center">
            <button
              type="button"
              onClick={() => setVisibleCount((count) => count + 9)}
              className="btn-outline btn-sm"
            >
              Show more members ({filtered.length - visibleCount} remaining)
            </button>
          </div>
        )}
        </>
      )}
    </div>
  );
}
