"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createSupabaseClient } from "@/lib/supabase/client";
import { toast } from "react-hot-toast";
import { Clock, Loader2, Pencil, Trash2, Search, Check, X } from "lucide-react";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import EmptyState from "@/components/ui/EmptyState";
import { sanitizeMultilineText, sanitizePlainText, sanitizeNumericText } from "@/lib/inputSanitizer";

type VolunteerLog = {
  id: string;
  activity_date: string;
  activity_type: string;
  hours: number;
  description: string | null;
  verified_by: string | null;
  created_at: string;
};

function todayLocal(): string {
  return new Date().toLocaleDateString("en-CA");
}

function formatLogDate(value: string): string {
  const parsed = new Date(`${value}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

const ACTIVITY_PRESETS = [
  "Site inspection",
  "Defect assessment",
  "Drainage clearing",
  "Documentation",
  "Advocacy / awareness",
  "Report writing",
  "Meeting",
  "Other",
];

export default function VolunteerHoursPage() {
  const supabase = useMemo(() => createSupabaseClient(), []);
  const [userId, setUserId] = useState<string | null>(null);
  const [logs, setLogs] = useState<VolunteerLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(true);
  const [saving, setSaving] = useState(false);

  const [activityDate, setActivityDate] = useState(todayLocal());
  const [activityType, setActivityType] = useState("");
  const [hours, setHours] = useState("");
  const [description, setDescription] = useState("");
  const [query, setQuery] = useState("");
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDate, setEditDate] = useState("");
  const [editType, setEditType] = useState("");
  const [editHours, setEditHours] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editSaving, setEditSaving] = useState(false);

  const loadLogs = useCallback(async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) {
      setLoadingLogs(false);
      return;
    }
    setUserId(session.user.id);

    const { data, error } = await supabase
      .from("volunteer_logs")
      .select("id, activity_date, activity_type, hours, description, verified_by, created_at")
      .eq("member_id", session.user.id)
      .order("activity_date", { ascending: false })
      .order("created_at", { ascending: false });

    if (error) {
      toast.error("Could not load your volunteer hours.");
    } else {
      setLogs((data ?? []) as VolunteerLog[]);
    }
    setLoadingLogs(false);
  }, [supabase]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const totalHours = logs.reduce((sum, log) => sum + Number(log.hours || 0), 0);
  const verifiedHours = logs
    .filter((log) => log.verified_by)
    .reduce((sum, log) => sum + Number(log.hours || 0), 0);
  const pendingHours = totalHours - verifiedHours;

  const searchedLogs = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      (log) =>
        log.activity_type.toLowerCase().includes(q) ||
        (log.description ?? "").toLowerCase().includes(q),
    );
  }, [logs, query]);

  // Month groups, newest first, each with its own subtotal.
  const monthGroups = useMemo(() => {
    const groups = new Map<string, { label: string; logs: VolunteerLog[]; hours: number }>();
    for (const log of searchedLogs) {
      const key = log.activity_date.slice(0, 7);
      const label = new Date(`${log.activity_date}T00:00:00`).toLocaleDateString(undefined, {
        month: "long",
        year: "numeric",
      });
      const group = groups.get(key) ?? { label, logs: [], hours: 0 };
      group.logs.push(log);
      group.hours += Number(log.hours || 0);
      groups.set(key, group);
    }
    return [...groups.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([, group]) => group);
  }, [searchedLogs]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId) {
      toast.error("Authentication required.");
      return;
    }

    const safeType = sanitizePlainText(activityType, 120);
    const safeDescription = sanitizeMultilineText(description, 1000);
    const parsedHours = Number(sanitizeNumericText(hours, 4));

    if (!safeType) {
      toast.error("Enter what the activity was.");
      return;
    }
    if (!activityDate) {
      toast.error("Pick the date of the activity.");
      return;
    }
    if (!Number.isFinite(parsedHours) || parsedHours < 0.5 || parsedHours > 12) {
      toast.error("Enter hours between 0.5 and 12.");
      return;
    }
    // One decimal place, matching the NUMERIC(4,1) column.
    const roundedHours = Math.round(parsedHours * 10) / 10;

    setSaving(true);
    const { error } = await supabase.from("volunteer_logs").insert({
      member_id: userId,
      activity_date: activityDate,
      activity_type: safeType,
      hours: roundedHours,
      description: safeDescription || null,
    });

    if (error) {
      console.error("Volunteer log insert failed.");
      toast.error("Could not save your volunteer hours.");
      setSaving(false);
      return;
    }

    toast.success("Volunteer hours logged.");
    setActivityType("");
    setHours("");
    setDescription("");
    setActivityDate(todayLocal());
    setSaving(false);
    await loadLogs();
  };

  const startEditing = (log: VolunteerLog) => {
    setEditingId(log.id);
    setEditDate(log.activity_date);
    setEditType(log.activity_type);
    setEditHours(String(log.hours));
    setEditDescription(log.description ?? "");
  };

  const handleEditSave = async (log: VolunteerLog) => {
    const safeType = sanitizePlainText(editType, 120);
    const safeDescription = sanitizeMultilineText(editDescription, 1000);
    const parsedHours = Number(sanitizeNumericText(editHours, 4));
    if (!safeType) {
      toast.error("Enter what the activity was.");
      return;
    }
    if (!editDate) {
      toast.error("Pick the date of the activity.");
      return;
    }
    if (!Number.isFinite(parsedHours) || parsedHours < 0.5 || parsedHours > 12) {
      toast.error("Enter hours between 0.5 and 12.");
      return;
    }
    setEditSaving(true);
    // An edited entry goes back to pending verification — a verified stamp
    // must never survive a change to the hours.
    const { error } = await supabase
      .from("volunteer_logs")
      .update({
        activity_date: editDate,
        activity_type: safeType,
        hours: Math.round(parsedHours * 10) / 10,
        description: safeDescription || null,
        verified_by: null,
      })
      .eq("id", log.id)
      .eq("member_id", userId);
    if (error) {
      toast.error("Could not save your changes.");
    } else {
      toast.success(log.verified_by ? "Entry updated — it is pending verification again." : "Entry updated.");
      setEditingId(null);
      await loadLogs();
    }
    setEditSaving(false);
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    const { error } = await supabase
      .from("volunteer_logs")
      .delete()
      .eq("id", deleteId)
      .eq("member_id", userId);
    if (error) {
      toast.error("Could not delete that entry.");
    } else {
      toast.success("Entry deleted.");
      await loadLogs();
    }
    setDeleteId(null);
  };

  return (
    <div className="mx-auto max-w-4xl animate-in fade-in duration-500 pb-20">
      <Breadcrumbs className="mb-8" />

      <div className="mb-8">
        <h1 className="text-3xl font-bold text-textDefault flex items-center gap-3">
          <Clock className="text-primary" /> Volunteer Hours
        </h1>
        <p className="text-text2 mt-2">
          Log the hours you put into IMAT work — site visits, assessments, advocacy, documentation and more.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6 bg-bg2 border border-soft rounded-xl p-6 md:p-10">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div>
            <label htmlFor="vol-date" className="block font-bold text-textDefault mb-2 uppercase tracking-wide font-mono text-xs">Date *</label>
            <input
              id="vol-date"
              required
              type="date"
              max={todayLocal()}
              className="w-full p-4 bg-bg border border-soft rounded-lg focus:border-primary focus:outline-none text-textDefault transition-colors"
              value={activityDate}
              onChange={(e) => setActivityDate(e.target.value)}
            />
          </div>

          <div>
            <label htmlFor="vol-activity" className="block font-bold text-textDefault mb-2 uppercase tracking-wide font-mono text-xs">Activity *</label>
            <input
              id="vol-activity"
              list="vol-activity-presets"
              required
              type="text"
              maxLength={100}
              placeholder="e.g. Drainage clearing, site inspection"
              className="w-full p-4 bg-bg border border-soft rounded-lg focus:border-primary focus:outline-none text-textDefault placeholder-text3 transition-colors"
              value={activityType}
              onChange={(e) => setActivityType(e.target.value)}
            />
          </div>

          <div>
            <datalist id="vol-activity-presets">
              {ACTIVITY_PRESETS.map((preset) => (
                <option key={preset} value={preset} />
              ))}
            </datalist>
            <label htmlFor="vol-hours" className="block font-bold text-textDefault mb-2 uppercase tracking-wide font-mono text-xs">Hours (0.5 – 12) *</label>
            <input
              id="vol-hours"
              required
              type="number"
              step="0.5"
              min="0.5"
              max="12"
              placeholder="e.g. 2.5"
              className="w-full p-4 bg-bg border border-soft rounded-lg focus:border-primary focus:outline-none text-textDefault placeholder-text3 transition-colors"
              value={hours}
              onChange={(e) => setHours(e.target.value)}
            />
          </div>
        </div>

        <div>
          <label htmlFor="vol-description" className="block font-bold text-textDefault mb-2 uppercase tracking-wide font-mono text-xs">Description (optional)</label>
          <textarea
            id="vol-description"
            rows={3}
            maxLength={1000}
            placeholder="What did you do, and where?"
            className="w-full p-4 bg-bg border border-soft rounded-lg focus:border-primary focus:outline-none text-textDefault placeholder-text3 transition-colors resize-none"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>

        <button
          type="submit"
          disabled={saving}
          className="w-full py-4 bg-primary hover:brightness-110 text-white font-bold rounded-lg transition-all flex items-center justify-center gap-2 transform active:scale-[0.99] disabled:opacity-70 disabled:cursor-not-allowed"
        >
          {saving ? <span className="animate-pulse">Saving hours...</span> : "Log Volunteer Hours"}
        </button>
      </form>

      <div className="mt-10">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <h2 className="text-xl font-bold text-textDefault">My logged hours</h2>
          <p className="text-sm text-text2">
            Total: <span className="font-bold text-textDefault">{totalHours.toFixed(1)} hours</span>
            {logs.length > 0 ? ` across ${logs.length} ${logs.length === 1 ? "entry" : "entries"}` : ""}
            {logs.length > 0 && (
              <span className="block text-xs text-text3">
                {verifiedHours.toFixed(1)}h verified · {pendingHours.toFixed(1)}h pending verification
              </span>
            )}
          </p>
        </div>

        {logs.length > 0 && (
          <div className="relative mb-4">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text3" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search your entries by activity or description…"
              aria-label="Search your volunteer entries"
              className="w-full rounded-lg border border-soft bg-bg p-3 pl-9 text-textDefault placeholder-text3 focus:border-primary focus:outline-none"
            />
          </div>
        )}

        {loadingLogs ? (
          <div className="glass-panel rounded-xl p-8 text-center text-text3">
            <Loader2 size={20} className="mx-auto mb-3 animate-spin" />
            Loading your hours...
          </div>
        ) : logs.length === 0 ? (
          <EmptyState
            title="No hours logged yet"
            body="Your first entry will show up here once you log it above."
          />
        ) : searchedLogs.length === 0 ? (
          <EmptyState title="No entries match that search" body="Try a different word." />
        ) : (
          <div className="space-y-8">
            {monthGroups.map((group) => (
              <section key={group.label}>
                <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2 border-b border-soft pb-2">
                  <h3 className="text-base font-bold text-textDefault">{group.label}</h3>
                  <span className="text-sm text-text3">{group.hours.toFixed(1)}h · {group.logs.length} {group.logs.length === 1 ? "entry" : "entries"}</span>
                </div>
                <ul className="space-y-3">
                  {group.logs.map((log) => (
                    <li key={log.id} className="glass-panel rounded-xl p-4">
                      {editingId === log.id ? (
                        <div className="space-y-3">
                          <div className="grid gap-3 sm:grid-cols-3">
                            <div>
                              <label htmlFor={`edit-date-${log.id}`} className="mb-1 block text-xs font-bold uppercase tracking-wider text-text3">Date</label>
                              <input id={`edit-date-${log.id}`} type="date" max={todayLocal()} value={editDate} onChange={(e) => setEditDate(e.target.value)} className="w-full rounded-lg border border-soft bg-bg px-3 py-2 text-sm text-textDefault focus:border-primary focus:outline-none" />
                            </div>
                            <div>
                              <label htmlFor={`edit-activity-${log.id}`} className="mb-1 block text-xs font-bold uppercase tracking-wider text-text3">Activity</label>
                              <input id={`edit-activity-${log.id}`} list="vol-activity-presets" type="text" maxLength={100} value={editType} onChange={(e) => setEditType(e.target.value)} className="w-full rounded-lg border border-soft bg-bg px-3 py-2 text-sm text-textDefault focus:border-primary focus:outline-none" />
                            </div>
                            <div>
                              <label htmlFor={`edit-hours-${log.id}`} className="mb-1 block text-xs font-bold uppercase tracking-wider text-text3">Hours (0.5 – 12)</label>
                              <input id={`edit-hours-${log.id}`} type="number" step="0.5" min="0.5" max="12" value={editHours} onChange={(e) => setEditHours(e.target.value)} className="w-full rounded-lg border border-soft bg-bg px-3 py-2 text-sm text-textDefault focus:border-primary focus:outline-none" />
                            </div>
                          </div>
                          <div>
                            <label htmlFor={`edit-description-${log.id}`} className="mb-1 block text-xs font-bold uppercase tracking-wider text-text3">Description (optional)</label>
                            <textarea id={`edit-description-${log.id}`} rows={2} maxLength={1000} value={editDescription} onChange={(e) => setEditDescription(e.target.value)} className="w-full resize-none rounded-lg border border-soft bg-bg px-3 py-2 text-sm text-textDefault focus:border-primary focus:outline-none" />
                          </div>
                          {log.verified_by && (
                            <p className="text-xs text-warning">Saving this sends the entry back for verification.</p>
                          )}
                          <div className="flex gap-2">
                            <button type="button" disabled={editSaving} onClick={() => void handleEditSave(log)} className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-2 text-sm font-bold text-white hover:brightness-110 disabled:opacity-50">
                              <Check size={14} /> Save
                            </button>
                            <button type="button" disabled={editSaving} onClick={() => setEditingId(null)} className="inline-flex items-center gap-1 rounded-lg border border-soft px-3 py-2 text-sm font-semibold text-text2 hover:text-textDefault disabled:opacity-50">
                              <X size={14} /> Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-bold text-textDefault break-words">{log.activity_type}</p>
                              <p className="text-sm text-text2 mt-1">{formatLogDate(log.activity_date)}</p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="rounded-full border border-soft bg-bg px-2.5 py-1 text-xs font-bold text-textDefault">
                                {Number(log.hours).toFixed(1)}h
                              </span>
                              <span
                                className={`rounded-full border px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider ${
                                  log.verified_by
                                    ? "border-success/40 bg-success/10 text-success"
                                    : "border-soft bg-bg text-text3"
                                }`}
                              >
                                {log.verified_by ? "Verified" : "Pending verification"}
                              </span>
                            </div>
                          </div>
                          {log.description ? (
                            <p className="mt-2 text-sm text-text2 break-words whitespace-pre-wrap">{log.description}</p>
                          ) : null}
                          <div className="mt-3 flex gap-2 border-t border-soft pt-3">
                            <button type="button" onClick={() => startEditing(log)} className="inline-flex items-center gap-1 rounded-lg border border-soft px-3 py-1.5 text-xs font-semibold text-text2 hover:border-primary hover:text-primary">
                              <Pencil size={12} /> Edit
                            </button>
                            <button type="button" onClick={() => setDeleteId(log.id)} className="inline-flex items-center gap-1 rounded-lg border border-danger/30 bg-danger/10 px-3 py-1.5 text-xs font-semibold text-danger hover:bg-danger/20">
                              <Trash2 size={12} /> Delete
                            </button>
                          </div>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={deleteId !== null}
        title="Delete this entry?"
        description="The logged hours will be removed. This cannot be undone."
        confirmLabel="Yes, delete"
        onConfirm={() => void handleDelete()}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}
