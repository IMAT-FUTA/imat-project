"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createSupabaseClient } from "@/lib/supabase/client";
import { Mail, GraduationCap, Copy, CalendarDays, Phone, Check, User, UserCheck, UserX } from "lucide-react";
import Image from "next/image";
import optimizeCloudinaryUrl from "@/lib/cloudinary";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import { GooeyInput } from "@/components/ui/gooey-input";
import { toast } from "react-hot-toast";
import { toRoleLabel, canAssignRole, ROLE_PRIORITY, sortByRoleHierarchy } from "@/lib/roleHierarchy";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import RoleBadge from "@/components/RoleBadge";
import FilterChips from "@/components/list/FilterChips";
import MobileFilterPanel from "@/components/ui/MobileFilterPanel";
import { useListUrlState } from "@/lib/useListUrlState";
import { DashboardListSkeleton } from "@/components/ui/skeleton";

type Member = {
  id: string;
  full_name: string;
  email: string;
  role: string;
  status: string;
  level: number;
  phone: string | null;
  joined_at: string;
  avatar_url: string | null;
  zone_id: string | null;
};

const STATUS_STYLES: Record<string, string> = {
  active: "bg-success/10 text-success border-success/20",
  inactive: "bg-bg3 text-text2 border-soft",
  graduated: "bg-primary/10 text-primary border-primary/20",
  pending: "bg-warning/10 text-warning border-warning/20",
};

const STATUS_LABELS: Record<string, string> = {
  active: "Active",
  inactive: "Deactivated",
  graduated: "Graduated",
  pending: "Pending",
};

type DeletionRequest = {
  id: string;
  user_id: string;
  requested_at: string;
  users: { full_name: string | null; email: string | null } | null;
};

// Display order for the role-change picker.
const ROLE_OPTIONS = [
  "owner",
  "admin",
  "president",
  "vice_president",
  "technical_officer",
  "documentation_officer",
  "field_officer",
  "advocacy_officer",
  "faculty_advisor",
  "works_dept",
  "secretary",
  "financial_secretary",
  "hse_officer",
  "member",
];

export default function MemberDirectoryPage() {
  return (
    <Suspense fallback={<DashboardListSkeleton />}>
      <MemberDirectoryContent />
    </Suspense>
  );
}

function MemberDirectoryContent() {
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  // Search + status + zone live in the URL (?q=&status=&zone=) so Back,
  // refresh, and a shared link restore the list. ?zone= is a deep link
  // from the zones page ("members in this zone").
  const [urlFilters, updateUrlFilters, resetUrlFilters] = useListUrlState(
    { q: "", status: "all", zone: "all" },
    { allowed: { status: ["all", "active", "pending", "inactive", "graduated"] } },
  );
  const search = urlFilters.q;
  const setSearch = (value: string) => updateUrlFilters({ q: value });
  const activeZone = urlFilters.zone;
  const [zones, setZones] = useState<Array<{ id: string; name: string }>>([]);
  const activeZoneName = zones.find((zone) => zone.id === activeZone)?.name ?? null;
  const [callerRole, setCallerRole] = useState<string | null>(null);
  const [callerId, setCallerId] = useState<string | null>(null);
  const [roleDrafts, setRoleDrafts] = useState<Record<string, string>>({});
  const [savingRoleId, setSavingRoleId] = useState<string | null>(null);
  const [confirmRoleMember, setConfirmRoleMember] = useState<Member | null>(null);
  // Owners/admins see every status; everyone else only ever sees active.
  const activeStatus = urlFilters.status;
  const setActiveStatus = (value: string) => updateUrlFilters({ status: value });
  const [confirmStatusChange, setConfirmStatusChange] = useState<{ member: Member; next: string } | null>(null);
  const [savingStatusId, setSavingStatusId] = useState<string | null>(null);
  const [deletionRequests, setDeletionRequests] = useState<DeletionRequest[]>([]);
  const [resolvingRequestId, setResolvingRequestId] = useState<string | null>(null);

  useEffect(() => {
    const fetchMembers = async () => {
      const supabase = createSupabaseClient();

      const {
        data: { session },
      } = await supabase.auth.getSession();
      let role: string | null = null;
      if (session) {
        setCallerId(session.user.id);
        const { data: profile } = await supabase
          .from("users")
          .select("role")
          .eq("id", session.user.id)
          .single();
        if (profile) {
          role = profile.role;
          setCallerRole(profile.role);
        }
      }

      // Zone names for the ?zone= chip (the zones page links here).
      const { data: zoneRows } = await supabase
        .from("campus_zones")
        .select("id, name")
        .order("name", { ascending: true });
      if (zoneRows) setZones(zoneRows as Array<{ id: string; name: string }>);

      // Owners/admins list every member in every status through the API
      // (the users RLS policy only ever exposes active rows to the
      // browser client). Everyone else keeps the active-only query.
      if (role === "owner" || role === "admin") {
        const res = await fetch("/api/members");
        const payload = await res.json().catch(() => ({}));
        if (res.ok && payload.members) {
          setMembers(sortByRoleHierarchy(payload.members as Member[]));
        } else {
          toast.error(payload.error || "Could not load members.");
        }
        const reqRes = await fetch("/api/data-deletion-requests");
        const reqPayload = await reqRes.json().catch(() => ({}));
        if (reqRes.ok && reqPayload.requests) {
          setDeletionRequests(reqPayload.requests as DeletionRequest[]);
        }
        setLoading(false);
        return;
      }

      // Because we are logged in, RLS allows us to fetch active 'users'
      const { data, error } = await supabase
        .from("users")
        .select("*")
        .eq("status", "active")
        .limit(100);

      if (data && !error) {
        setMembers(sortByRoleHierarchy(data as Member[]));
      }
      setLoading(false);
    };

    fetchMembers();
  }, []);

  const filteredMembers = members.filter(m => {
    const q = search.toLowerCase();
    const matchesSearch =
      m.full_name.toLowerCase().includes(q) ||
      m.email.toLowerCase().includes(q) ||
      m.role.toLowerCase().includes(q) ||
      toRoleLabel(m.role).toLowerCase().includes(q);
    const matchesStatus = activeStatus === "all" || m.status === activeStatus;
    const matchesZone = activeZone === "all" || m.zone_id === activeZone;
    return matchesSearch && matchesStatus && matchesZone;
  });

  const hasActiveFilters = search !== "" || activeStatus !== "all" || activeZone !== "all";
  const myCard = callerId ? members.find((member) => member.id === callerId) ?? null : null;

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {
      all: members.length,
      active: 0,
      inactive: 0,
      graduated: 0,
      pending: 0,
    };
    for (const m of members) {
      if (counts[m.status] !== undefined) counts[m.status] += 1;
    }
    return counts;
  }, [members]);

  // Grouped by role (owners first), so the ordering is explained.
  const groupedMembers = useMemo(() => {
    const groups = new Map<string, Member[]>();
    for (const member of filteredMembers) {
      const list = groups.get(member.role) ?? [];
      list.push(member);
      groups.set(member.role, list);
    }
    return [...groups.entries()];
  }, [filteredMembers]);

  const canManageRoles = callerRole === "owner" || callerRole === "admin";
  const ownerCount = members.filter((m) => m.role === "owner").length;

  const isDemotion = (member: Member, nextRole: string) =>
    (ROLE_PRIORITY[nextRole] ?? 99) > (ROLE_PRIORITY[member.role] ?? 99);

  const requestRoleSave = (member: Member) => {
    const nextRole = roleDrafts[member.id] ?? member.role;
    if (nextRole === member.role) return;
    // A demotion takes away access — confirm it instead of applying it
    // the moment Save is tapped.
    if (isDemotion(member, nextRole)) {
      setConfirmRoleMember(member);
      return;
    }
    void handleRoleSave(member);
  };

  const handleRoleSave = async (member: Member) => {
    const nextRole = roleDrafts[member.id] ?? member.role;
    if (nextRole === member.role) return;

    setSavingRoleId(member.id);
    try {
      const res = await fetch(`/api/members/${member.id}/role`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: nextRole }),
      });
      const payload = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(payload.error || "Could not update this member's role.");
      }

      toast.success(`${member.full_name} is now ${toRoleLabel(nextRole)}.`);
      setMembers((current) =>
        current.map((item) => (item.id === member.id ? { ...item, role: nextRole } : item))
      );
      setRoleDrafts((current) => {
        const next = { ...current };
        delete next[member.id];
        return next;
      });
    } catch (error) {
      toast.error((error as Error).message || "Something went wrong. Please try again.");
    } finally {
      setSavingRoleId(null);
    }
  };

  const handleStatusChange = async (member: Member, nextStatus: string) => {
    setSavingStatusId(member.id);
    try {
      const res = await fetch(`/api/members/${member.id}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      const payload = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(payload.error || "Could not update this member's status.");
      }

      const label = STATUS_LABELS[nextStatus] ?? nextStatus;
      toast.success(
        nextStatus === "active"
          ? `${member.full_name} is active again.`
          : `${member.full_name} is now ${label.toLowerCase()}.`
      );
      setMembers((current) =>
        current.map((item) => (item.id === member.id ? { ...item, status: nextStatus } : item))
      );
    } catch (error) {
      toast.error((error as Error).message || "Something went wrong. Please try again.");
    } finally {
      setSavingStatusId(null);
    }
  };

  const handleResolveDeletionRequest = async (request: DeletionRequest) => {
    setResolvingRequestId(request.id);
    try {
      const res = await fetch(`/api/data-deletion-requests/${request.id}/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "completed" }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || "Could not resolve this request.");
      }
      toast.success("Deletion request marked handled.");
      setDeletionRequests((current) => current.filter((item) => item.id !== request.id));
    } catch (error) {
      toast.error((error as Error).message || "Something went wrong. Please try again.");
    } finally {
      setResolvingRequestId(null);
    }
  };

  return (
     <div className="mx-auto max-w-6xl animate-in fade-in duration-500 px-4 py-4 sm:px-6 sm:py-6">

       <Breadcrumbs className="mb-3 sm:mb-8" />

       <div className="mb-3 sm:mb-8">
        <h1 className="text-2xl md:text-3xl font-bold text-textDefault mb-2">Member Directory</h1>
        <p className="hidden text-text2 sm:block">Connect with active IMAT personnel and officers.</p>
        <p className="mt-1 text-sm text-text3">
          {loading ? "Loading…" : search || activeStatus !== "all" ? `${filteredMembers.length} of ${members.length} members` : `${members.length} member${members.length === 1 ? "" : "s"}`}
        </p>
      </div>

      {canManageRoles && deletionRequests.length > 0 && (
        <div className="mb-8 rounded-xl border border-warning/40 bg-warning/10 p-5">
          <h2 className="text-sm font-bold uppercase tracking-wider text-warning">
            Data deletion requests ({deletionRequests.length})
          </h2>
          <p className="mt-1 text-xs text-text2">
            A member asked for their personal data to be deleted under the NDPA. Remove their personal
            details by hand, then mark the request handled here.
          </p>
          <ul className="mt-3 space-y-3">
            {deletionRequests.map((request) => (
              <li key={request.id} className="flex flex-col gap-2 rounded-lg border border-soft bg-bg p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-textDefault">{request.users?.full_name ?? "Member"}</p>
                  <p className="truncate text-xs text-text2">{request.users?.email ?? ""}</p>
                  <p className="mt-0.5 text-xs text-text3">
                    Requested {new Date(request.requested_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={resolvingRequestId === request.id}
                  onClick={() => void handleResolveDeletionRequest(request)}
                  className="shrink-0 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white transition-colors hover:brightness-110 disabled:opacity-50"
                >
                  {resolvingRequestId === request.id ? "Saving..." : "Mark handled"}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <MobileFilterPanel
        badge={
          (activeStatus !== "all" ? 1 : 0) +
          (search.trim() ? 1 : 0) +
          (activeZone !== "all" ? 1 : 0)
        }
        summary={
          <span className="text-xs font-normal text-text3">
            {loading ? "Loading…" : `${filteredMembers.length} of ${members.length}`}
          </span>
        }
      >
      {canManageRoles && (
        <div className="mb-4">
          <FilterChips
            chips={[
              { id: "all", label: "All", count: statusCounts.all },
              { id: "active", label: "Active", count: statusCounts.active },
              { id: "pending", label: "Pending", count: statusCounts.pending },
              { id: "inactive", label: "Deactivated", count: statusCounts.inactive },
              { id: "graduated", label: "Graduated", count: statusCounts.graduated },
            ]}
            activeId={activeStatus}
            onChange={setActiveStatus}
            ariaLabel="Filter members by status"
          />
        </div>
      )}

      <div className="mb-4 sm:mb-8">
         <GooeyInput
           placeholder="Search by name, email, or role..."
           value={search}
           onChange={setSearch}
           onSearch={setSearch}
         />
         <div className="mt-3 flex flex-wrap items-center gap-2">
           {myCard && (
             <button
               type="button"
               onClick={() => updateUrlFilters({ q: myCard.full_name, status: "all", zone: "all" })}
               aria-label="Show my card"
               title="Show my card"
               className="inline-flex items-center gap-1.5 rounded-lg border border-soft bg-bg px-3 py-1.5 text-xs font-semibold text-textDefault transition-colors hover:border-primary hover:text-primary"
             >
               <User size={13} /> <span className="hidden sm:inline">Show my card</span>
             </button>
           )}
           {activeZone !== "all" && (
             <span className="flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
               Zone: {activeZoneName ?? activeZone}
               <button type="button" onClick={() => updateUrlFilters({ zone: "all" })} className="font-bold hover:underline">
                 Clear
               </button>
             </span>
           )}
         </div>
      </div>
      </MobileFilterPanel>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {loading ? (
          <div className="col-span-full p-12 text-center text-text3 font-mono">Loading active personnel...</div>
        ) : filteredMembers.length === 0 ? (
          <div className="col-span-full empty-state">
            <p>
              {activeStatus === "all"
                ? "No members matched your search."
                : `No ${(STATUS_LABELS[activeStatus] ?? activeStatus).toLowerCase()} members matched your search.`}
            </p>
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={() => resetUrlFilters()}
                className="mt-3 rounded-lg border border-primary bg-primary/10 px-4 py-2 text-sm font-semibold text-primary hover:bg-primary/15"
              >
                Clear filters
              </button>
            ) : null}
          </div>
        ) : (
          groupedMembers.map(([role, groupMembers]) => (
            <div key={role} className="col-span-full">
              <h2 className="mb-3 border-b border-soft pb-2 text-sm font-bold uppercase tracking-wider text-textDefault">
                {toRoleLabel(role)} ({groupMembers.length})
              </h2>
              <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
                {groupMembers.map(member => {
            const isLastOwner = member.role === "owner" && ownerCount <= 1;
            const draftRole = roleDrafts[member.id] ?? member.role;
            const roleChanged = draftRole !== member.role;
            // Keep a legacy role visible (not assignable) if it is not in the picker.
            // Only offer roles the caller may assign: an admin used to see
            // Owner and Admin in this list, then got an API error on save.
            // "applicant" is not assignable at all (the API rejects it).
            const assignableOptions = ROLE_OPTIONS.filter((r) => canAssignRole(callerRole, r));
            const rolePickerOptions = assignableOptions.includes(member.role)
              ? assignableOptions
              : [member.role, ...assignableOptions];

            return (
            <div key={member.id} className="glass-panel flex flex-col justify-between rounded-xl p-5 transition-colors hover:border-primary/50">

               <div className="flex justify-between items-start gap-3 mb-4">
                  <div className="min-w-0 flex-1">
                    <h3 className="font-bold text-textDefault text-lg break-words leading-snug">
                      {member.full_name}
                      {callerId === member.id ? (
                        <span className="ml-2 rounded bg-primary/10 px-2 py-0.5 align-middle text-[10px] font-bold uppercase tracking-wider text-primary">You</span>
                      ) : null}
                    </h3>
                    <div className="flex flex-wrap items-center gap-2 mt-1">
                      <RoleBadge role={member.role} />
                      {member.status !== "active" && (
                        <span className={`inline-flex items-center px-2.5 py-1 rounded text-xs font-bold uppercase tracking-wider border ${STATUS_STYLES[member.status] ?? "bg-bg3 text-text2 border-soft"}`}>
                          {STATUS_LABELS[member.status] ?? member.status}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="w-10 h-10 shrink-0 rounded-full text-primary flex items-center justify-center font-bold text-lg font-mono uppercase border border-primary/20 overflow-hidden bg-primary/10">
                     {member.avatar_url ? (
                       <Image
                         src={member.avatar_url && member.avatar_url.includes('res.cloudinary.com') ? optimizeCloudinaryUrl(member.avatar_url) : member.avatar_url}
                         alt={member.full_name}
                         width={40}
                         height={40}
                         unoptimized
                         className="w-full h-full object-cover"
                       />
                     ) : (
                       member.full_name.charAt(0)
                     )}
                  </div>
               </div>

               <div className="space-y-3 mt-4 pt-4 border-t border-soft">
                  <div className="flex items-center gap-3 text-sm text-text2">
                    <Mail size={14} className="text-text3" />
                    <a href={`mailto:${member.email}`} title={member.email} className="hover:text-primary transition-colors truncate">{member.email}</a>
                    <button
                      type="button"
                      aria-label={`Copy ${member.full_name}'s email address`}
                      title="Copy email address"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(member.email);
                          toast.success("Email address copied.");
                        } catch {
                          toast.error("Could not copy the email address.");
                        }
                      }}
                      className="shrink-0 rounded p-1 text-text3 transition-colors hover:bg-bg3 hover:text-primary"
                    >
                      <Copy size={14} />
                    </button>
                  </div>
                  {member.phone ? (
                    <div className="flex items-center gap-3 text-sm text-text2">
                      <Phone size={14} className="text-text3" />
                      <a href={`tel:${member.phone}`} className="hover:text-primary transition-colors">{member.phone}</a>
                    </div>
                  ) : null}
                  <div className="flex items-center gap-3 text-sm text-text2">
                    <CalendarDays size={14} className="text-text3" />
                    <span>Joined {new Date(member.joined_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</span>
                  </div>
                  {member.level ? (
                    <div className="flex items-center gap-3 text-sm text-text2">
                      <GraduationCap size={14} className="text-text3" />
                      <span>Level&nbsp;{member.level}</span>
                    </div>
                  ) : null}
               </div>

               <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 border-t border-soft pt-4">
                 <Link href={`/dashboard/defects?reporter=${member.id}`} className="text-sm font-semibold text-primary hover:underline">
                   Defects reported →
                 </Link>
                 {canManageRoles && (
                   <Link href={`/dashboard/volunteer?review_q=${encodeURIComponent(member.full_name)}`} className="text-sm font-semibold text-primary hover:underline">
                     Volunteer hours →
                   </Link>
                 )}
               </div>

               {canManageRoles && (
                 <div className="mt-4 pt-4 border-t border-soft">
                   <label htmlFor={`role-${member.id}`} className="block text-xs font-bold uppercase tracking-wider text-text3 mb-2">
                     Change role
                   </label>
                   <div className="flex flex-col gap-2 sm:flex-row">
                     <select
                       id={`role-${member.id}`}
                       value={draftRole}
                       disabled={isLastOwner || savingRoleId === member.id}
                       onChange={(e) =>
                         setRoleDrafts((current) => ({ ...current, [member.id]: e.target.value }))
                       }
                       className="min-w-0 flex-1 rounded-lg border border-borderDark bg-surfaceStrong px-3 py-2 text-sm text-textDefault transition-colors focus:border-primary focus:outline-none disabled:opacity-50"
                     >
                       {rolePickerOptions.map((role) => (
                         <option key={role} value={role}>
                           {toRoleLabel(role)}
                         </option>
                       ))}
                     </select>
                     <button
                       type="button"
                       disabled={!roleChanged || isLastOwner || savingRoleId === member.id}
                       onClick={() => requestRoleSave(member)}
                       aria-label="Save role"
                       title="Save role"
                       className="inline-flex items-center justify-center gap-1.5 w-full rounded-lg bg-primary px-3 py-2 text-sm font-bold text-white transition-colors hover:brightness-110 disabled:opacity-50 sm:w-auto sm:shrink-0"
                     >
                       <Check size={15} /> <span className="hidden sm:inline">{savingRoleId === member.id ? "Saving..." : "Save"}</span>
                     </button>
                   </div>
                   {isLastOwner && (
                     <p className="mt-2 text-xs text-warning">
                       Last owner — assign another owner before changing this role.
                     </p>
                   )}
                   {callerId !== member.id && (
                     <div className="mt-3">
                       <p className="mb-2 text-xs font-bold uppercase tracking-wider text-text3">
                         Member status
                       </p>
                       <div className="flex flex-wrap gap-2">
                         {member.status === "active" && (
                           <>
                             <button
                               type="button"
                               disabled={savingStatusId === member.id}
                               onClick={() => setConfirmStatusChange({ member, next: "inactive" })}
                               aria-label="Deactivate member"
                               title="Deactivate"
                               className="inline-flex items-center gap-1.5 rounded-lg border border-warning/40 bg-warning/10 px-3 py-1.5 text-xs font-bold text-warning transition-colors hover:bg-warning/15 disabled:opacity-50"
                             >
                               <UserX size={13} /> <span className="hidden sm:inline">Deactivate</span>
                             </button>
                             <button
                               type="button"
                               disabled={savingStatusId === member.id}
                               onClick={() => setConfirmStatusChange({ member, next: "graduated" })}
                               aria-label="Mark member graduated"
                               title="Mark graduated"
                               className="inline-flex items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs font-bold text-primary transition-colors hover:bg-primary/15 disabled:opacity-50"
                             >
                               <GraduationCap size={13} /> <span className="hidden sm:inline">Mark graduated</span>
                             </button>
                           </>
                         )}
                         {(member.status === "inactive" || member.status === "graduated") && (
                           <button
                             type="button"
                             disabled={savingStatusId === member.id}
                             onClick={() => setConfirmStatusChange({ member, next: "active" })}
                             aria-label="Reactivate member"
                             title="Reactivate"
                             className="inline-flex items-center gap-1.5 rounded-lg border border-success/40 bg-success/10 px-3 py-1.5 text-xs font-bold text-success transition-colors hover:bg-success/15 disabled:opacity-50"
                           >
                             <UserCheck size={13} /> <span className="hidden sm:inline">{savingStatusId === member.id ? "Saving..." : "Reactivate"}</span>
                           </button>
                         )}
                       </div>
                       {member.status !== "active" && (
                         <p className="mt-2 text-xs text-text3">
                           {member.status === "inactive"
                             ? "Deactivated members cannot sign in and are not counted as active members."
                             : member.status === "pending"
                               ? "Waiting for this member to set their password. They become an active member once they do."
                               : "Graduated members keep their record but cannot sign in."}
                         </p>
                       )}
                     </div>
                   )}
                 </div>
               )}
            </div>
            );
          })}
              </div>
            </div>
          ))
        )}
      </div>
      {members.length >= 100 && (
        <p className="mt-6 text-xs text-text3">Showing the first 100 members.</p>
      )}

      <ConfirmDialog
        open={confirmRoleMember !== null}
        title={confirmRoleMember ? `Demote ${confirmRoleMember.full_name} to ${toRoleLabel(roleDrafts[confirmRoleMember.id] ?? confirmRoleMember.role)}?` : "Demote this member?"}
        description={confirmRoleMember ? `${confirmRoleMember.full_name} is currently ${toRoleLabel(confirmRoleMember.role)}. Demoting takes away the access that role carries.` : ""}
        confirmLabel="Yes, demote"
        busy={confirmRoleMember !== null && savingRoleId === confirmRoleMember.id}
        onConfirm={() => {
          const member = confirmRoleMember;
          setConfirmRoleMember(null);
          if (member) void handleRoleSave(member);
        }}
        onClose={() => setConfirmRoleMember(null)}
      />

      <ConfirmDialog
        open={confirmStatusChange !== null}
        title={
          confirmStatusChange
            ? confirmStatusChange.next === "active"
              ? `Reactivate ${confirmStatusChange.member.full_name}?`
              : confirmStatusChange.next === "graduated"
                ? `Mark ${confirmStatusChange.member.full_name} as graduated?`
                : `Deactivate ${confirmStatusChange.member.full_name}?`
            : "Change member status?"
        }
        description={
          confirmStatusChange
            ? confirmStatusChange.next === "active"
              ? `${confirmStatusChange.member.full_name} will be able to sign in again and will count as an active member.`
              : confirmStatusChange.next === "graduated"
                ? `${confirmStatusChange.member.full_name} will no longer be able to sign in. Their record is kept for the school's history, and you can reactivate them later if needed.`
                : `${confirmStatusChange.member.full_name} will no longer be able to sign in and will drop out of the active member count. You can reactivate them later if needed.`
            : ""
        }
        confirmLabel={
          confirmStatusChange?.next === "active"
            ? "Yes, reactivate"
            : confirmStatusChange?.next === "graduated"
              ? "Yes, mark graduated"
              : "Yes, deactivate"
        }
        busy={confirmStatusChange !== null && savingStatusId === confirmStatusChange.member.id}
        onConfirm={() => {
          const change = confirmStatusChange;
          setConfirmStatusChange(null);
          if (change) void handleStatusChange(change.member, change.next);
        }}
        onClose={() => setConfirmStatusChange(null)}
      />

    </div>
  );
}
