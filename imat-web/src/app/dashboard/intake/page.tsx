"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createSupabaseClient } from "@/lib/supabase/client";
import { toast } from "react-hot-toast";
import { formatDistanceToNow } from "date-fns";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import { CalendarDays, Plus, Pencil, Power } from "lucide-react";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import EmptyState from "@/components/ui/EmptyState";

type Cycle = {
  id: string;
  name: string;
  open_date: string;
  close_date: string;
  max_slots: number;
  is_active: boolean;
  created_at: string;
  applications_count: number;
};

const toInputValue = (iso: string) => {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

export default function IntakeCyclesPage() {
  const [cycles, setCycles] = useState<Cycle[]>([]);
  const [loading, setLoading] = useState(true);
  const [callerRole, setCallerRole] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [saving, setSaving] = useState(false);

  // Create form.
  const [name, setName] = useState("");
  const [openDate, setOpenDate] = useState("");
  const [closeDate, setCloseDate] = useState("");
  const [maxSlots, setMaxSlots] = useState(25);

  // Edit form (one cycle at a time).
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editOpen, setEditOpen] = useState("");
  const [editClose, setEditClose] = useState("");
  const [editSlots, setEditSlots] = useState(25);

  const [confirmToggle, setConfirmToggle] = useState<Cycle | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const supabase = useMemo(() => createSupabaseClient(), []);
  const canManage = callerRole === "owner" || callerRole === "admin";

  useEffect(() => {
    const fetchData = async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (session) {
        const { data } = await supabase
          .from("users")
          .select("role")
          .eq("id", session.user.id)
          .single();
        if (data) setCallerRole(data.role);
      }
      const res = await fetch("/api/intake-cycles");
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(payload.error || "Could not load intake cycles.");
      } else if (payload.cycles) {
        setCycles(payload.cycles as Cycle[]);
      }
      setLoading(false);
    };
    void fetchData();
  }, [supabase]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !openDate || !closeDate) {
      toast.error("Fill in the name, open date and close date.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/intake-cycles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          open_date: new Date(openDate).toISOString(),
          close_date: new Date(closeDate).toISOString(),
          max_slots: maxSlots,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || "Could not create the intake cycle.");
      toast.success(`Intake cycle "${name.trim()}" created and open.`);
      setCycles((current) => [payload.cycle as Cycle, ...current]);
      setName("");
      setOpenDate("");
      setCloseDate("");
      setMaxSlots(25);
      setShowCreate(false);
    } catch (error) {
      toast.error((error as Error).message || "Something went wrong. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (cycle: Cycle) => {
    setEditingId(cycle.id);
    setEditName(cycle.name);
    setEditOpen(toInputValue(cycle.open_date));
    setEditClose(toInputValue(cycle.close_date));
    setEditSlots(cycle.max_slots);
  };

  const handleEdit = async (e: React.FormEvent, cycle: Cycle) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch(`/api/intake-cycles/${cycle.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editName.trim(),
          open_date: new Date(editOpen).toISOString(),
          close_date: new Date(editClose).toISOString(),
          max_slots: editSlots,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || "Could not update the intake cycle.");
      toast.success(`"${editName.trim()}" updated.`);
      setCycles((current) =>
        current.map((item) =>
          item.id === cycle.id ? { ...item, ...payload.cycle, applications_count: item.applications_count } : item
        )
      );
      setEditingId(null);
    } catch (error) {
      toast.error((error as Error).message || "Something went wrong. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (cycle: Cycle) => {
    setTogglingId(cycle.id);
    try {
      const res = await fetch(`/api/intake-cycles/${cycle.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_active: !cycle.is_active }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || "Could not change the intake cycle.");
      toast.success(
        cycle.is_active
          ? `"${cycle.name}" is now closed. New applications are no longer tied to it.`
          : `"${cycle.name}" is now open.`
      );
      setCycles((current) =>
        current.map((item) => (item.id === cycle.id ? { ...item, is_active: !cycle.is_active } : item))
      );
    } catch (error) {
      toast.error((error as Error).message || "Something went wrong. Please try again.");
    } finally {
      setTogglingId(null);
      setConfirmToggle(null);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl animate-in fade-in duration-500 px-4 py-6 sm:px-6">
        <Breadcrumbs className="mb-8" />
        <div className="p-12 text-center text-text3 font-mono">Loading intake cycles...</div>
      </div>
    );
  }

  if (!canManage) {
    return (
      <div className="mx-auto max-w-6xl animate-in fade-in duration-500 px-4 py-6 sm:px-6">
        <Breadcrumbs className="mb-8" />
        <EmptyState
          title="Owners and admins only"
          body="Intake cycles are managed by the owner and admins."
          action={
            <Link href="/dashboard/applications" className="text-sm font-semibold text-primary hover:underline">
              View applications →
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl animate-in fade-in duration-500 px-4 py-6 sm:px-6">
      <Breadcrumbs className="mb-8" />

      <div className="mb-8 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-textDefault mb-2">Intake Cycles</h1>
          <p className="text-text2">
            Open and close application windows, set the slot cap, and track how
            many applications each cycle holds.
          </p>
          <p className="mt-1 text-sm text-text3">
            {cycles.length} cycle{cycles.length === 1 ? "" : "s"}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((current) => !current)}
          className="btn btn-primary btn-sm"
        >
          <Plus size={15} /> {showCreate ? "Hide form" : "New cycle"}
        </button>
      </div>

      {showCreate && (
        <form onSubmit={handleCreate} className="glass-panel mb-8 rounded-xl p-5">
          <h2 className="mb-4 text-sm font-bold uppercase tracking-wider text-textDefault">
            New intake cycle
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm font-bold text-textDefault">
              Cycle name
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. 2026/2027 Intake"
                maxLength={120}
                className="mt-1 w-full rounded-lg border border-borderDark bg-surfaceStrong p-3 text-sm font-normal text-textDefault focus:border-primary focus:outline-none"
              />
            </label>
            <label className="block text-sm font-bold text-textDefault">
              Max slots
              <input
                type="number"
                min={1}
                max={1000}
                value={maxSlots}
                onChange={(e) => setMaxSlots(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-borderDark bg-surfaceStrong p-3 text-sm font-normal text-textDefault focus:border-primary focus:outline-none"
              />
            </label>
            <label className="block text-sm font-bold text-textDefault">
              Opens
              <input
                type="datetime-local"
                value={openDate}
                onChange={(e) => setOpenDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-borderDark bg-surfaceStrong p-3 text-sm font-normal text-textDefault focus:border-primary focus:outline-none"
              />
            </label>
            <label className="block text-sm font-bold text-textDefault">
              Closes
              <input
                type="datetime-local"
                value={closeDate}
                onChange={(e) => setCloseDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-borderDark bg-surfaceStrong p-3 text-sm font-normal text-textDefault focus:border-primary focus:outline-none"
              />
            </label>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="mt-4 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white transition-colors hover:brightness-110 disabled:opacity-50"
          >
            {saving ? "Creating..." : "Create cycle"}
          </button>
        </form>
      )}

      {cycles.length === 0 ? (
        <EmptyState
          title="No intake cycles yet"
          body="Create the first cycle to open an application window. Until a cycle exists, applications are recorded without one."
        />
      ) : (
        <div className="space-y-4">
          {cycles.map((cycle) => {
            const isEditing = editingId === cycle.id;
            const filled = cycle.applications_count;
            const full = filled >= cycle.max_slots;
            const fillPct = cycle.max_slots > 0 ? Math.min(100, Math.round((filled / cycle.max_slots) * 100)) : 0;
            const now = new Date();
            const opensAt = new Date(cycle.open_date);
            const closesAt = new Date(cycle.close_date);
            const countdown = cycle.is_active
              ? closesAt > now
                ? `Closes ${formatDistanceToNow(closesAt, { addSuffix: true })}`
                : `Closed ${formatDistanceToNow(closesAt, { addSuffix: true })}`
              : opensAt > now
                ? `Opens ${formatDistanceToNow(opensAt, { addSuffix: true })}`
                : `Closed ${formatDistanceToNow(closesAt, { addSuffix: true })}`;
            return (
              <article key={cycle.id} className="glass-panel rounded-xl p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="flex flex-wrap items-center gap-2 font-bold text-textDefault">
                      <CalendarDays size={16} className="text-primary" />
                      <span className="break-words">{cycle.name}</span>
                      <span
                        className={`inline-flex items-center rounded border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                          cycle.is_active
                            ? "border-success/20 bg-success/10 text-success"
                            : "border-soft bg-bg3 text-text2"
                        }`}
                      >
                        {cycle.is_active ? "Open" : "Closed"}
                      </span>
                      <span className="inline-flex items-center rounded border border-primary/30 bg-primary/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-primary">
                        {countdown}
                      </span>
                    </h2>
                    <p className="mt-1 text-sm text-text2">
                      {formatDateTime(cycle.open_date)} — {formatDateTime(cycle.close_date)}
                    </p>
                    <p className="mt-1 text-sm text-text2">
                      Slots filled:{" "}
                      <Link
                        href={`/dashboard/applications?cycle=${cycle.id}`}
                        className={full ? "font-bold text-warning hover:underline" : "font-bold text-primary hover:underline"}
                      >
                        {filled} / {cycle.max_slots}
                      </Link>
                      {full ? " — full" : ""}
                    </p>
                    <div className="mt-2 h-2 w-full max-w-xs overflow-hidden rounded-full bg-bg3" role="progressbar" aria-valuenow={fillPct} aria-valuemin={0} aria-valuemax={100} aria-label={`${cycle.name} slots filled`}>
                      <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${fillPct}%` }} />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={saving || togglingId === cycle.id}
                      onClick={() => (isEditing ? setEditingId(null) : startEdit(cycle))}
                      className="btn btn-outline btn-sm"
                    >
                      <Pencil size={14} /> {isEditing ? "Cancel edit" : "Edit"}
                    </button>
                    <button
                      type="button"
                      disabled={togglingId === cycle.id}
                      onClick={() => setConfirmToggle(cycle)}
                      className="btn btn-outline btn-sm"
                    >
                      <Power size={14} />
                      {cycle.is_active ? "Close cycle" : "Reopen cycle"}
                    </button>
                  </div>
                </div>

                {isEditing && (
                  <form onSubmit={(e) => void handleEdit(e, cycle)} className="mt-4 space-y-4 border-t border-soft pt-4">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="block text-sm font-bold text-textDefault">
                        Cycle name
                        <input
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          maxLength={120}
                          className="mt-1 w-full rounded-lg border border-borderDark bg-surfaceStrong p-3 text-sm font-normal text-textDefault focus:border-primary focus:outline-none"
                        />
                      </label>
                      <label className="block text-sm font-bold text-textDefault">
                        Max slots
                        <input
                          type="number"
                          min={1}
                          max={1000}
                          value={editSlots}
                          onChange={(e) => setEditSlots(Number(e.target.value))}
                          className="mt-1 w-full rounded-lg border border-borderDark bg-surfaceStrong p-3 text-sm font-normal text-textDefault focus:border-primary focus:outline-none"
                        />
                      </label>
                      <label className="block text-sm font-bold text-textDefault">
                        Opens
                        <input
                          type="datetime-local"
                          value={editOpen}
                          onChange={(e) => setEditOpen(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-borderDark bg-surfaceStrong p-3 text-sm font-normal text-textDefault focus:border-primary focus:outline-none"
                        />
                      </label>
                      <label className="block text-sm font-bold text-textDefault">
                        Closes
                        <input
                          type="datetime-local"
                          value={editClose}
                          onChange={(e) => setEditClose(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-borderDark bg-surfaceStrong p-3 text-sm font-normal text-textDefault focus:border-primary focus:outline-none"
                        />
                      </label>
                    </div>
                    <button
                      type="submit"
                      disabled={saving}
                      className="rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white transition-colors hover:brightness-110 disabled:opacity-50"
                    >
                      {saving ? "Saving..." : "Save changes"}
                    </button>
                  </form>
                )}
              </article>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={confirmToggle !== null}
        title={confirmToggle ? (confirmToggle.is_active ? `Close "${confirmToggle.name}"?` : `Reopen "${confirmToggle.name}"?`) : "Change cycle status?"}
        description={
          confirmToggle
            ? confirmToggle.is_active
              ? "Closing stops the cycle from being the open application window. Applications already linked to it stay linked."
              : "Reopening makes this the open application window again."
            : ""
        }
        confirmLabel={confirmToggle?.is_active ? "Yes, close cycle" : "Yes, reopen cycle"}
        busy={confirmToggle !== null && togglingId === confirmToggle.id}
        onConfirm={() => {
          const cycle = confirmToggle;
          setConfirmToggle(null);
          if (cycle) void handleToggle(cycle);
        }}
        onClose={() => setConfirmToggle(null)}
      />
    </div>
  );
}
