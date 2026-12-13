"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createSupabaseClient } from "@/lib/supabase/client";
import { toast } from "react-hot-toast";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import { MapPin, Plus, Pencil, Trash2, Search, Check } from "lucide-react";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import EmptyState from "@/components/ui/EmptyState";

type Zone = {
  id: string;
  name: string;
  description: string | null;
  zone_area_factor: number;
  defects_count: number;
  members_count: number;
};

export default function CampusZonesPage() {
  const [zones, setZones] = useState<Zone[]>([]);
  const [loading, setLoading] = useState(true);
  const [callerRole, setCallerRole] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [saving, setSaving] = useState(false);
  // Local search over zone names and descriptions — the list is small,
  // so no URL state is needed.
  const [zoneQuery, setZoneQuery] = useState("");
  const visibleZones = useMemo(() => {
    const q = zoneQuery.trim().toLowerCase();
    if (!q) return zones;
    return zones.filter(
      (zone) =>
        zone.name.toLowerCase().includes(q) ||
        (zone.description ?? "").toLowerCase().includes(q),
    );
  }, [zones, zoneQuery]);

  // Create form.
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [factor, setFactor] = useState(1);

  // Edit form (one zone at a time).
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editFactor, setEditFactor] = useState(1);

  const [confirmDelete, setConfirmDelete] = useState<Zone | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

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
      const res = await fetch("/api/zones");
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(payload.error || "Could not load campus zones.");
      } else if (payload.zones) {
        setZones(payload.zones as Zone[]);
      }
      setLoading(false);
    };
    void fetchData();
  }, [supabase]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error("Give the zone a name.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/zones", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim() || undefined,
          zone_area_factor: factor,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || "Could not create the zone.");
      toast.success(`Zone "${name.trim()}" added.`);
      setZones((current) =>
        [...current, payload.zone as Zone].sort((a, b) => a.name.localeCompare(b.name))
      );
      setName("");
      setDescription("");
      setFactor(1);
      setShowCreate(false);
    } catch (error) {
      toast.error((error as Error).message || "Something went wrong. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (zone: Zone) => {
    setEditingId(zone.id);
    setEditName(zone.name);
    setEditDescription(zone.description ?? "");
    setEditFactor(zone.zone_area_factor);
  };

  const handleEdit = async (e: React.FormEvent, zone: Zone) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch(`/api/zones/${zone.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editName.trim(),
          description: editDescription.trim() || null,
          zone_area_factor: editFactor,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || "Could not update the zone.");
      toast.success(`"${editName.trim()}" updated.`);
      setZones((current) =>
        current.map((item) =>
          item.id === zone.id
            ? { ...item, name: payload.zone.name, description: payload.zone.description, zone_area_factor: payload.zone.zone_area_factor }
            : item
        )
      );
      setEditingId(null);
    } catch (error) {
      toast.error((error as Error).message || "Something went wrong. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (zone: Zone) => {
    setDeletingId(zone.id);
    try {
      const res = await fetch(`/api/zones/${zone.id}`, { method: "DELETE" });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || "Could not delete the zone.");
      toast.success(`Zone "${zone.name}" deleted.`);
      setZones((current) => current.filter((item) => item.id !== zone.id));
    } catch (error) {
      toast.error((error as Error).message || "Something went wrong. Please try again.");
    } finally {
      setDeletingId(null);
      setConfirmDelete(null);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl animate-in fade-in duration-500 px-4 py-6 sm:px-6">
        <Breadcrumbs className="mb-8" />
        <div className="p-12 text-center text-text3 font-mono">Loading campus zones...</div>
      </div>
    );
  }

  if (!canManage) {
    return (
      <div className="mx-auto max-w-6xl animate-in fade-in duration-500 px-4 py-6 sm:px-6">
        <Breadcrumbs className="mb-8" />
        <EmptyState
          title="Owners and admins only"
          body="Campus zones are managed by the owner and admins."
          action={
            <span className="flex flex-wrap justify-center gap-4">
              <Link href="/map" className="text-sm font-semibold text-primary hover:underline">
                View campus map →
              </Link>
              <Link href="/issues" className="text-sm font-semibold text-primary hover:underline">
                View issues →
              </Link>
            </span>
          }
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl animate-in fade-in duration-500 px-4 py-4 sm:px-6 sm:py-6">
      <Breadcrumbs className="mb-3 sm:mb-8" />

      <div className="mb-3 sm:mb-8 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-textDefault mb-2">Campus Zones</h1>
          <p className="hidden text-text2 sm:block">
            Add, rename and remove the zones defects are filed under. A zone
            linked to defects or members cannot be deleted until those
            records move elsewhere.
          </p>
          <p className="mt-1 text-sm text-text3">
            {zones.length} zone{zones.length === 1 ? "" : "s"}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((current) => !current)}
          aria-label={showCreate ? "Hide new zone form" : "New zone"}
          title={showCreate ? "Hide form" : "New zone"}
          className="btn btn-primary btn-sm"
        >
          <Plus size={15} /> <span className="hidden sm:inline">{showCreate ? "Hide form" : "New zone"}</span>
        </button>
      </div>

      {showCreate && (
        <form onSubmit={handleCreate} className="glass-panel mb-8 rounded-xl p-5">
          <h2 className="mb-4 text-sm font-bold uppercase tracking-wider text-textDefault">
            New campus zone
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm font-bold text-textDefault">
              Zone name
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. North Gate & Obanla Entrance"
                maxLength={120}
                className="mt-1 w-full rounded-lg border border-borderDark bg-surfaceStrong p-3 text-sm font-normal text-textDefault focus:border-primary focus:outline-none"
              />
            </label>
            <label className="block text-sm font-bold text-textDefault">
              Area factor
              <input
                type="number"
                min={0}
                max={100}
                step={0.5}
                value={factor}
                onChange={(e) => setFactor(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-borderDark bg-surfaceStrong p-3 text-sm font-normal text-textDefault focus:border-primary focus:outline-none"
              />
            </label>
            <label className="block text-sm font-bold text-textDefault sm:col-span-2">
              Description
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="What this zone covers"
                maxLength={500}
                className="mt-1 w-full rounded-lg border border-borderDark bg-surfaceStrong p-3 text-sm font-normal text-textDefault focus:border-primary focus:outline-none"
              />
            </label>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="mt-4 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white transition-colors hover:brightness-110 disabled:opacity-50"
          >
            {saving ? "Adding..." : "Add zone"}
          </button>
        </form>
      )}

      {zones.length === 0 ? (
        <EmptyState
          title="No campus zones yet"
          body="Add the first zone so defects can be filed under it."
        />
      ) : (
        <>
          <div className="relative mb-4">
            <Search
              size={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text3"
            />
            <input
              type="search"
              value={zoneQuery}
              onChange={(event) => setZoneQuery(event.target.value)}
              placeholder="Search zones by name or description…"
              aria-label="Search zones by name or description"
              className="w-full rounded-lg border border-soft bg-bg p-3 pl-9 text-textDefault placeholder-text3 focus:border-primary focus:outline-none"
            />
          </div>
          {visibleZones.length === 0 ? (
            <EmptyState
              title="No zones match"
              body="Try a different search."
              action={
                <button
                  type="button"
                  onClick={() => setZoneQuery("")}
                  className="text-sm font-semibold text-primary hover:underline"
                >
                  Clear search
                </button>
              }
            />
          ) : (
        <div className="space-y-4">
          {visibleZones.map((zone) => {
            const isEditing = editingId === zone.id;
            return (
              <article key={zone.id} className="glass-panel rounded-xl p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="flex items-center gap-2 font-bold text-textDefault">
                      <MapPin size={16} className="shrink-0 text-primary" />
                      <span className="break-words">{zone.name}</span>
                    </h2>
                    {zone.description && (
                      <p className="mt-1 text-sm text-text2">{zone.description}</p>
                    )}
                    <p className="mt-1 text-sm text-text2">
                      Area factor {zone.zone_area_factor} ·{" "}
                      <Link href={`/dashboard/defects?zone=${zone.id}`} className="font-semibold text-primary hover:underline">
                        {zone.defects_count} defect{zone.defects_count === 1 ? "" : "s"}
                      </Link>
                      {" · "}
                      <Link href={`/dashboard/directory?zone=${zone.id}`} className="font-semibold text-primary hover:underline">
                        {zone.members_count} member{zone.members_count === 1 ? "" : "s"}
                      </Link>
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={saving || deletingId === zone.id}
                      onClick={() => (isEditing ? setEditingId(null) : startEdit(zone))}
                      aria-label={isEditing ? "Cancel edit" : `Edit zone ${zone.name}`}
                      title={isEditing ? "Cancel edit" : "Edit"}
                      className="btn btn-outline btn-sm"
                    >
                      <Pencil size={14} /> <span className="hidden sm:inline">{isEditing ? "Cancel edit" : "Edit"}</span>
                    </button>
                    <button
                      type="button"
                      disabled={deletingId === zone.id}
                      onClick={() => setConfirmDelete(zone)}
                      aria-label={`Delete zone ${zone.name}`}
                      title="Delete"
                      className="btn btn-outline btn-sm !border-danger/40 !text-danger hover:!bg-danger/10"
                    >
                      <Trash2 size={14} /> <span className="hidden sm:inline">Delete</span>
                    </button>
                  </div>
                </div>

                {isEditing && (
                  <form onSubmit={(e) => void handleEdit(e, zone)} className="mt-4 space-y-4 border-t border-soft pt-4">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="block text-sm font-bold text-textDefault">
                        Zone name
                        <input
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          maxLength={120}
                          className="mt-1 w-full rounded-lg border border-borderDark bg-surfaceStrong p-3 text-sm font-normal text-textDefault focus:border-primary focus:outline-none"
                        />
                      </label>
                      <label className="block text-sm font-bold text-textDefault">
                        Area factor
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step={0.5}
                          value={editFactor}
                          onChange={(e) => setEditFactor(Number(e.target.value))}
                          className="mt-1 w-full rounded-lg border border-borderDark bg-surfaceStrong p-3 text-sm font-normal text-textDefault focus:border-primary focus:outline-none"
                        />
                      </label>
                      <label className="block text-sm font-bold text-textDefault sm:col-span-2">
                        Description
                        <input
                          type="text"
                          value={editDescription}
                          onChange={(e) => setEditDescription(e.target.value)}
                          maxLength={500}
                          className="mt-1 w-full rounded-lg border border-borderDark bg-surfaceStrong p-3 text-sm font-normal text-textDefault focus:border-primary focus:outline-none"
                        />
                      </label>
                    </div>
                    <button
                      type="submit"
                      disabled={saving}
                      aria-label="Save changes"
                      title="Save changes"
                      className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white transition-colors hover:brightness-110 disabled:opacity-50"
                    >
                      <Check size={15} /> <span className="hidden sm:inline">{saving ? "Saving..." : "Save changes"}</span>
                    </button>
                  </form>
                )}
              </article>
            );
          })}
        </div>
          )}
        </>
      )}

      <ConfirmDialog
        open={confirmDelete !== null}
        title={confirmDelete ? `Delete "${confirmDelete.name}"?` : "Delete this zone?"}
        description={
          confirmDelete
            ? confirmDelete.defects_count > 0 || confirmDelete.members_count > 0
              ? `This zone is still linked to ${confirmDelete.defects_count} defect${confirmDelete.defects_count === 1 ? "" : "s"} and ${confirmDelete.members_count} member${confirmDelete.members_count === 1 ? "" : "s"}. Deleting will be refused until those records move to another zone.`
              : "This zone is not linked to any defects or members. Deleting cannot be undone."
            : ""
        }
        confirmLabel="Yes, delete zone"
        busy={confirmDelete !== null && deletingId === confirmDelete.id}
        onConfirm={() => {
          const zone = confirmDelete;
          setConfirmDelete(null);
          if (zone) void handleDelete(zone);
        }}
        onClose={() => setConfirmDelete(null)}
      />
    </div>
  );
}
