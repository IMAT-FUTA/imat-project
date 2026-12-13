"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseClient } from "@/lib/supabase/client";
import { canApproveContent, canEditEvidenceGallery, isMemberAuthor } from "@/lib/access";
import { logActivityEvent } from "@/lib/activity/logEvent";
import { toast } from "react-hot-toast";
import { Check, Edit3, Plus, Trash2, Upload } from "lucide-react";
import Link from "next/link";
import Image from "next/image";
import type { EvidenceGalleryItem } from "@/components/evidence/EvidenceGalleryGrid";
import EvidenceFilterBar from "@/components/evidence/EvidenceFilterBar";
import {
  DEFAULT_EVIDENCE_FILTERS,
  filterEvidenceItems,
  isDefaultEvidenceFilters,
  sortEvidenceItems,
  type EvidenceFilterState,
  type EvidenceSort,
} from "@/lib/evidenceFilters";
import { useListUrlState } from "@/lib/useListUrlState";
import EmptyState from "@/components/ui/EmptyState";
import optimizeCloudinaryUrl from "@/lib/cloudinary";
import { platformPublicId, validateImageFile } from "@/lib/validateImageFile";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { sanitizeMarkdown, sanitizePlainText, sanitizeUrl } from "@/lib/inputSanitizer";
import DraftResumeBanner from "@/components/ui/DraftResumeBanner";
import { useFormDraft } from "@/lib/drafts";
import ReturnedBadge from "@/components/lastVisit/ReturnedBadge";
import { DashboardListSkeleton } from "@/components/ui/skeleton";
import { approveEvidence, rejectEvidence, submitEvidenceForApproval } from "./actions";
import {
  EVIDENCE_UNLINKED_MESSAGE,
  EVIDENCE_UNRESOLVED_MESSAGE,
  canPublishEvidence,
} from "@/lib/evidence/publishGate";

// Manager rows carry the approval fields the public grid does not need.
type ManagerEvidenceItem = EvidenceGalleryItem & {
  status?: "draft" | "pending_approval" | "published" | null;
  review_note?: string | null;
  created_by?: string | null;
  before_caption?: string | null;
  after_caption?: string | null;
};

const MANAGER_SELECT = "id, title, description, category, before_image_url, after_image_url, before_caption, after_caption, sort_order, created_at, is_active, status, review_note, created_by, defect_id";

// Autosave draft (retention audit TOP 5 #2): the add form is saved to
// localStorage as typed and offered back with a Resume banner when the form
// is opened again — never applied silently, cleared only when the item is
// successfully added. Uploaded image URLs restore as-is (no re-upload).
type EvidenceDraft = {
  title: string;
  description: string;
  category: string;
  before_image_url: string;
  after_image_url: string | null;
  before_caption: string | null;
  after_caption: string | null;
  defect_id: string | null;
  sort_order: number | undefined;
};

const EVIDENCE_NEW_DRAFT_KEY = "imat_draft_evidence_new";

const isEvidenceDraftNonEmpty = (d: EvidenceDraft) =>
  [d.title, d.description, d.before_image_url, d.after_image_url ?? "", d.before_caption ?? "", d.after_caption ?? ""].some(
    (v) => v.trim().length > 0,
  ) || d.defect_id !== null;

const emptyItem: ManagerEvidenceItem = {
  id: "new-item",
  title: "",
  description: "",
  category: "Drainage",
  before_image_url: "",
  after_image_url: null,
  before_caption: null,
  after_caption: null,
  sort_order: undefined,
  is_active: true,
  status: "published",
  defect_id: null,
};

export default function DashboardEvidencePage() {
  return (
    <Suspense fallback={<DashboardListSkeleton />}>
      <DashboardEvidenceContent />
    </Suspense>
  );
}

function DashboardEvidenceContent() {
  const router = useRouter();
  const supabase = useMemo(() => createSupabaseClient(), []);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [uploading, setUploading] = useState<string | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [items, setItems] = useState<ManagerEvidenceItem[]>([]);
  const [newItem, setNewItem] = useState<ManagerEvidenceItem>(emptyItem);
  const [pendingDeleteItem, setPendingDeleteItem] = useState<ManagerEvidenceItem | null>(null);
  const [defectOptions, setDefectOptions] = useState<Array<{ id: string; title: string; status: string; campus_zone_id: string | null; campus_zones: { name: string } | null }>>([]);
  const [defectSearch, setDefectSearch] = useState("");
  const [showAddForm, setShowAddForm] = useState(false);
  // Search + category + defect + zone + sort live in the URL
  // (?q=&category=&defect=&zone=&sort=) so Back, refresh, and a shared
  // link restore the manager list. The add-form defect picker search stays local.
  const [urlFilters, updateUrlFilters] = useListUrlState(
    { q: "", category: "All", defect: "all", zone: "all", sort: "gallery", mine: "" },
    { allowed: { sort: ["gallery", "newest", "oldest", "defect"], mine: ["1"] } },
  );
  const filters: EvidenceFilterState = useMemo(
    () => ({
      query: urlFilters.q,
      category: urlFilters.category,
      defectId: urlFilters.defect,
      zoneId: urlFilters.zone,
      sort: urlFilters.sort as EvidenceSort,
    }),
    [urlFilters],
  );
  const setFilters = (next: EvidenceFilterState) =>
    updateUrlFilters({
      q: next.query,
      category: next.category,
      defect: next.defectId,
      zone: next.zoneId,
      sort: next.sort,
      // Resetting to the defaults also clears Mine only, so the list goes
      // back to the full view rather than a still-filtered one.
      ...(isDefaultEvidenceFilters(next) ? { mine: "" } : {}),
    });
  const mineOnly = urlFilters.mine === "1";
  const setMineOnly = (value: boolean) => updateUrlFilters({ mine: value ? "1" : "" });
  const [newItemError, setNewItemError] = useState<string | null>(null);
  const [saveErrors, setSaveErrors] = useState<Record<string, string>>({});

  const newItemDraftValue = useMemo<EvidenceDraft>(
    () => ({
      title: newItem.title,
      description: newItem.description,
      category: newItem.category,
      before_image_url: newItem.before_image_url,
      after_image_url: newItem.after_image_url ?? null,
      before_caption: newItem.before_caption ?? null,
      after_caption: newItem.after_caption ?? null,
      defect_id: newItem.defect_id ?? null,
      sort_order: newItem.sort_order,
    }),
    [newItem],
  );
  const {
    pendingDraft: pendingEvidenceDraft,
    resumeDraft: resumeEvidenceDraft,
    discardDraft: discardEvidenceDraft,
    clearDraft: clearEvidenceDraft,
  } = useFormDraft(EVIDENCE_NEW_DRAFT_KEY, newItemDraftValue, isEvidenceDraftNonEmpty);

  const resumeSavedEvidenceDraft = () => {
    const data = resumeEvidenceDraft();
    if (!data) return;
    setNewItem({ ...emptyItem, ...data, id: "new-item" });
    toast.success("Draft restored.");
  };

  const isEditor = canEditEvidenceGallery(role);
  const isApprover = canApproveContent(role);
  const pendingCount = items.filter((item) => item.status === "pending_approval").length;

  // The defect id IS the DEF- reference (defects.id is text). Filter the
  // dropdown options by the search box so a long list stays usable.
  const filteredDefects = useMemo(() => {
    const q = defectSearch.trim().toLowerCase();
    if (!q) return defectOptions;
    return defectOptions.filter((d) => `${d.id} ${d.title}`.toLowerCase().includes(q));
  }, [defectOptions, defectSearch]);
  const defectTitle = (defectId: string | null) =>
    defectId ? defectOptions.find((d) => d.id === defectId)?.title ?? null : null;

  // Attach the linked defect (with its zone) to each item so the shared
  // search/filter/sort helpers — the same ones the public gallery uses —
  // can run on the manager list too.
  const defectById = useMemo(() => {
    const map = new Map<string, { id: string; title: string; status: string; campus_zone_id: string | null; zone_name: string | null }>();
    for (const d of defectOptions) {
      map.set(d.id, { id: d.id, title: d.title, status: d.status, campus_zone_id: d.campus_zone_id, zone_name: d.campus_zones?.name ?? null });
    }
    return map;
  }, [defectOptions]);
  const itemsWithDefect = useMemo(
    () =>
      items.map((item) => ({
        ...item,
        defect: item.defect_id ? defectById.get(item.defect_id) ?? null : null,
      })),
    [items, defectById],
  );
  const filteredItems = useMemo(
    () =>
      sortEvidenceItems(
        filterEvidenceItems(
          mineOnly ? itemsWithDefect.filter((item) => item.created_by === userId) : itemsWithDefect,
          filters,
        ),
        filters.sort,
      ),
    [itemsWithDefect, filters, mineOnly, userId],
  );
  const filterCategories = useMemo(
    () => ["All", ...Array.from(new Set(items.map((item) => item.category)))],
    [items],
  );
  const filterDefects = useMemo(() => {
    const byId = new Map<string, { id: string; title: string }>();
    for (const item of itemsWithDefect) {
      if (item.defect) byId.set(item.defect.id, { id: item.defect.id, title: item.defect.title });
    }
    return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
  }, [itemsWithDefect]);
  const filterZones = useMemo(() => {
    const byId = new Map<string, { id: string; name: string }>();
    for (const item of itemsWithDefect) {
      const zoneId = item.defect?.campus_zone_id;
      const zoneName = item.defect?.zone_name;
      if (zoneId && zoneName) byId.set(zoneId, { id: zoneId, name: zoneName });
    }
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [itemsWithDefect]);

  // Editors and approvers can edit any item; other members can only edit
  // their own drafts and pending submissions — never a published item.
  const canEditItem = (item: ManagerEvidenceItem) =>
    isEditor || isApprover || (item.created_by === userId && item.status !== "published");
  const canDeleteItem = (item: ManagerEvidenceItem) =>
    isEditor || isApprover || (item.created_by === userId && item.status !== "published");

  useEffect(() => {
    const init = async () => {
      const { data: { session } } = await supabase.auth.getSession();

      if (!session) {
        router.push("/login");
        return;
      }

      const { data: profile } = await supabase.from("users").select("role").eq("id", session.user.id).single();
      const currentRole = profile?.role ?? null;
      setRole(currentRole);
      setUserId(session.user.id);

      // Any member (except applicants, who are not members yet) can submit
      // evidence. Editors publish directly; everyone else goes through approval.
      if (!isMemberAuthor(currentRole)) {
        router.push("/dashboard");
        return;
      }

      const { data } = await supabase
        .from("evidence_gallery")
        .select(MANAGER_SELECT)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: false });

      setItems((data ?? []) as ManagerEvidenceItem[]);

      const { data: defects } = await supabase
        .from("defects")
        .select("id, title, status, campus_zone_id, campus_zones(name)")
        .order("created_at", { ascending: false })
        .limit(200);
      setDefectOptions((defects ?? []) as unknown as Array<{ id: string; title: string; status: string; campus_zone_id: string | null; campus_zones: { name: string } | null }>);
      setLoading(false);
    };

    void init();
  }, [router, supabase]);

  const uploadToCloudinary = async (file: File) => {
    // Real image check by magic bytes, before anything leaves the device.
    const checked = await validateImageFile(file);
    if (!checked.ok) {
      throw new Error(checked.reason);
    }

    const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
    const uploadPreset =
      process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET_PHOTOS ||
      process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET_ANNOUNCEMENTS;

    if (!cloudName || !uploadPreset) {
      throw new Error("Cloudinary upload settings are missing.");
    }

    const formData = new FormData();
    formData.append("file", file);
    formData.append("upload_preset", uploadPreset);
    // Stored under a platform-generated name, never the uploader's filename.
    formData.append("public_id", platformPublicId("imat/evidence"));

    const response = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, {
      method: "POST",
      body: formData,
    });

    if (!response.ok) {
      throw new Error("Image upload failed.");
    }

    const data = (await response.json()) as { secure_url?: string };
    if (!data.secure_url) {
      throw new Error("Upload succeeded but image URL is missing.");
    }

    return data.secure_url;
  };

  const onUpload = async (kind: "new-before" | "new-after" | `item-before-${string}` | `item-after-${string}`, file?: File) => {
    if (!file) return;

    setUploading(kind);
    try {
      const url = await uploadToCloudinary(file);
      if (kind === "new-before") {
        setNewItem((current) => ({ ...current, before_image_url: url }));
      } else if (kind === "new-after") {
        setNewItem((current) => ({ ...current, after_image_url: url }));
      } else if (kind.startsWith("item-before-")) {
        const id = kind.replace("item-before-", "");
        setItems((current) => current.map((item) => (item.id === id ? { ...item, before_image_url: url } : item)));
      } else {
        const id = kind.replace("item-after-", "");
        setItems((current) => current.map((item) => (item.id === id ? { ...item, after_image_url: url } : item)));
      }
      toast.success("Image uploaded.");
    } catch (err) {
      console.error("Evidence upload failed.");
      toast.error(
        err instanceof Error && (err.message.startsWith("That file") || err.message.startsWith("That image"))
          ? err.message
          : "Could not upload image.",
      );
    } finally {
      setUploading(null);
    }
  };

  const saveItem = async (item: ManagerEvidenceItem, isNew = false) => {
    const safeTitle = sanitizePlainText(item.title, 120);
    // Markdown keeps the line breaks (sanitizePlainText stripped \n and
    // flattened multi-line descriptions into one line).
    const safeDescription = sanitizeMarkdown(item.description, 4000);
    const safeBeforeImageUrl = sanitizeUrl(item.before_image_url.trim());
    const safeAfterImageUrl = item.after_image_url ? sanitizeUrl(item.after_image_url.trim()) : null;
    const safeBeforeCaption = sanitizePlainText(item.before_caption ?? "", 200);
    const safeAfterCaption = sanitizePlainText(item.after_caption ?? "", 200);

    if (!safeTitle || !safeDescription || !safeBeforeImageUrl) {
      const message = "Title, description, and a before photo are all required.";
      if (isNew) setNewItemError(message);
      else setSaveErrors((current) => ({ ...current, [item.id]: message }));
      toast.error(message);
      return;
    }
    if (isNew) setNewItemError(null);
    else setSaveErrors((current) => ({ ...current, [item.id]: "" }));

    setSaving(item.id);

    let resolvedSortOrder = Number.isFinite(Number(item.sort_order))
      ? Number(item.sort_order)
      : undefined;

    if (isNew && resolvedSortOrder === undefined) {
      const { data: highest } = await supabase
        .from("evidence_gallery")
        .select("sort_order")
        .order("sort_order", { ascending: false })
        .limit(1)
        .maybeSingle();

      resolvedSortOrder = (highest?.sort_order ?? 0) + 1;
    }

    const payload: {
      title: string;
      description: string;
      category: string;
      before_image_url: string;
      after_image_url: string | null;
      before_caption: string | null;
      after_caption: string | null;
      defect_id: string | null;
      sort_order?: number;
      is_active: boolean;
      updated_at: string;
      created_by?: string | null;
      status?: "draft" | "pending_approval" | "published";
      submitted_by?: string | null;
    } = {
      title: safeTitle,
      description: safeDescription,
      category: item.category.trim() || "Other",
      before_image_url: safeBeforeImageUrl,
      after_image_url: safeAfterImageUrl,
      before_caption: safeBeforeCaption || null,
      after_caption: safeAfterCaption || null,
      defect_id: item.defect_id ?? null,
      is_active: Boolean(item.is_active),
      updated_at: new Date().toISOString(),
    };

    if (resolvedSortOrder !== undefined) {
      payload.sort_order = resolvedSortOrder;
    }

    // Editors publish directly; every other member submits for approval.
    // created_by is what makes the author policies work — older rows were
    // inserted without it, so set it on every new item.
    const submittingForApproval = isNew && !isEditor && !isApprover;

    // Resolved-only publish rule: an editor's direct publish needs a linked
    // issue that is already resolved. The approval path enforces the same
    // rule server-side (lib/approvals/decide) for pending items.
    if (isNew && !submittingForApproval) {
      const linkedDefect = item.defect_id
        ? defectOptions.find((d) => d.id === item.defect_id) ?? null
        : null;
      if (!linkedDefect) {
        setNewItemError(EVIDENCE_UNLINKED_MESSAGE);
        toast.error(EVIDENCE_UNLINKED_MESSAGE);
        setSaving(null);
        return;
      }
      if (!canPublishEvidence(linkedDefect.status)) {
        setNewItemError(EVIDENCE_UNRESOLVED_MESSAGE);
        toast.error(EVIDENCE_UNRESOLVED_MESSAGE);
        setSaving(null);
        return;
      }
    }

    if (isNew) {
      payload.created_by = userId;
      payload.status = submittingForApproval ? "pending_approval" : "published";
      if (submittingForApproval) payload.submitted_by = userId;
    }

    const request = isNew
      ? supabase.from("evidence_gallery").insert({ ...payload, created_at: new Date().toISOString() }).select("id")
      : supabase.from("evidence_gallery").update(payload).eq("id", item.id);

    const { data: saved, error } = await request;

    if (error) {
      toast.error(isNew ? "Could not add evidence item." : "Could not save evidence item.");
    } else {
      if (submittingForApproval) {
        const newId = (saved as unknown as Array<{ id: string }> | null)?.[0]?.id;
        if (newId) {
          try {
            await fetch("/api/approvals/notify", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ kind: "evidence", id: newId, mode: "submitted" }),
            });
          } catch (error) {
            console.warn("Approval notification failed.", error);
          }
        }
        if (newId && userId) {
          await logActivityEvent(supabase, {
            eventType: "evidence_submitted",
            entityType: "evidence",
            entityId: newId,
            title: `Submitted evidence for approval: ${safeTitle}`,
            actorId: userId,
            details: {},
            isRelevant: true,
          });
        }
        toast.success("Submitted for approval. An owner or admin will review it before it appears on the public board.");
      } else {
        toast.success(isNew ? "Evidence item added." : "Evidence item saved.");
      }
      const { data } = await supabase
        .from("evidence_gallery")
        .select(MANAGER_SELECT)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: false });
      setItems((data ?? []) as ManagerEvidenceItem[]);
      if (isNew) {
        setNewItem(emptyItem);
        clearEvidenceDraft();
      }
    }

    setSaving(null);
  };

  const deleteItem = (itemId: string) => {
    const targetItem = items.find((item) => item.id === itemId) ?? null;
    setPendingDeleteItem(targetItem);
  };

  const confirmDeleteItem = async () => {
    if (!pendingDeleteItem) return;

    setSaving(pendingDeleteItem.id);
    const { error } = await supabase.from("evidence_gallery").delete().eq("id", pendingDeleteItem.id);
    if (error) {
      toast.error("Could not delete evidence item.");
    } else {
      toast.success("Evidence item deleted.");
      setItems((current) => current.filter((item) => item.id !== pendingDeleteItem.id));
    }
    setPendingDeleteItem(null);
    setSaving(null);
  };

  const updateItem = (itemId: string, patch: Partial<ManagerEvidenceItem>) => {
    setItems((current) => current.map((item) => (item.id === itemId ? { ...item, ...patch } : item)));
  };

  if (loading) {
    return <DashboardListSkeleton />;
  }

  if (!role || !isMemberAuthor(role)) {
    return null;
  }

  const categoryOptions = ["Drainage", "Roads", "Walkways", "Structures", "Other"];

   return (
     <div className="mx-auto max-w-6xl space-y-4 px-4 pb-16 pt-4 animate-in fade-in duration-500 sm:px-6 sm:pt-6 sm:space-y-8">
       <Breadcrumbs className="mb-3 sm:mb-8" />
       <div className="glass-panel space-y-3 rounded-xl p-4 sm:p-6 md:p-8">
        <div className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/10 px-3 py-1 text-xs font-mono uppercase tracking-wider text-primary">
          <Edit3 size={14} /> Evidence Gallery Manager
        </div>
        <h1 className="text-2xl md:text-3xl font-bold text-textDefault">Edit the before-and-after gallery</h1>
        <p className="hidden text-text2 max-w-3xl sm:block">
          {isEditor || isApprover
            ? "Admin and documentation officers can update titles, descriptions, categories, images, and ordering. The public gallery will reflect these changes immediately."
            : "Submit before-and-after evidence for the public board. Your item only appears publicly once an owner or admin approves it."}
        </p>
        {isApprover && pendingCount > 0 && (
          <p className="w-fit rounded-full border border-warning/40 bg-warning/10 px-3 py-1 text-xs font-semibold text-warning">
            {pendingCount} item{pendingCount === 1 ? "" : "s"} awaiting review
          </p>
        )}
        {isApprover && (
          <Link href="/dashboard/approvals" className="block w-fit text-sm font-semibold text-primary hover:underline">
            View all approvals →
          </Link>
        )}
        <Link href="/evidence" className="block w-fit text-sm font-semibold text-accent hover:text-accent2 transition-colors">
          View public gallery →
        </Link>
      </div>

      <div className="glass-panel space-y-4 rounded-xl p-6 shadow-lg shadow-black/5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-textDefault">Add new evidence item</h2>
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            aria-expanded={showAddForm}
            aria-label={showAddForm ? "Hide add item form" : "Add an item"}
            title={showAddForm ? "Hide form" : "Add an item"}
            className="inline-flex items-center gap-2 rounded-lg border border-primary/40 bg-primary/10 px-4 py-2 text-sm font-semibold text-primary hover:bg-primary/20 transition-colors"
          >
            <Plus size={16} /> <span className="hidden sm:inline">{showAddForm ? "Hide form" : "Add an item"}</span>
          </button>
        </div>
        {showAddForm && (
        <>
        {pendingEvidenceDraft && (
          <DraftResumeBanner
            savedAt={pendingEvidenceDraft.savedAt}
            onResume={resumeSavedEvidenceDraft}
            onDiscard={discardEvidenceDraft}
          />
        )}
        <p className="text-sm text-text2">Fields marked * are required. A before photo is required; the after photo can be added later, once the repair is done.</p>
        <div className="grid gap-4 md:grid-cols-2">
          <label className="space-y-2">
            <span className="text-xs font-mono uppercase tracking-wider text-text3">Title *</span>
            <input
              value={newItem.title}
              onChange={(event) => setNewItem((current) => ({ ...current, title: event.target.value }))}
              maxLength={120}
              className="w-full rounded-lg border border-soft bg-bg px-3 py-2 text-sm text-textDefault focus:border-primary focus:outline-none"
              placeholder="Blocked Drain Grate"
            />
          </label>
          <label className="space-y-2">
            <span className="text-xs font-mono uppercase tracking-wider text-text3">Category</span>
            <select
              value={newItem.category}
              onChange={(event) => setNewItem((current) => ({ ...current, category: event.target.value }))}
              className="w-full rounded-lg border border-soft bg-bg px-3 py-2 text-sm text-textDefault focus:border-primary focus:outline-none"
            >
              {categoryOptions.map((option) => (
                <option key={option} value={option}>{option}</option>
              ))}
            </select>
          </label>
          <div className="space-y-2">
            <label htmlFor="new-defect-search" className="text-xs font-mono uppercase tracking-wider text-text3">Related defect (optional)</label>
            <input
              id="new-defect-search"
              type="search"
              value={defectSearch}
              onChange={(event) => setDefectSearch(event.target.value)}
              placeholder="Search defects by ID or title…"
              aria-label="Search defects"
              className="w-full rounded-lg border border-soft bg-bg px-3 py-2 text-sm text-textDefault placeholder:text-text3 focus:border-primary focus:outline-none"
            />
            <select
              value={newItem.defect_id ?? ""}
              onChange={(event) => setNewItem((current) => ({ ...current, defect_id: event.target.value || null }))}
              aria-label="Related defect"
              className="w-full rounded-lg border border-soft bg-bg px-3 py-2 text-sm text-textDefault focus:border-primary focus:outline-none"
            >
              <option value="">None — standalone evidence</option>
              {filteredDefects.map((defect) => (
                <option key={defect.id} value={defect.id}>{defect.id} — {defect.title}</option>
              ))}
            </select>
            {defectSearch.trim() && (
              <p className="text-xs text-text3">{filteredDefects.length} of {defectOptions.length} defects match</p>
            )}
          </div>
          <label className="space-y-2 md:col-span-2">
            <span className="text-xs font-mono uppercase tracking-wider text-text3">Description *</span>
            <textarea
              value={newItem.description}
              onChange={(event) => setNewItem((current) => ({ ...current, description: event.target.value }))}
              rows={3}
              maxLength={4000}
              className="w-full rounded-lg border border-soft bg-bg px-3 py-2 text-sm text-textDefault focus:border-primary focus:outline-none"
              placeholder="Short context for the evidence item"
            />
            <span className="block text-right text-xs text-text3">{newItem.description.length.toLocaleString()}/4,000</span>
          </label>
          <div className="space-y-2">
            <span className="text-xs font-mono uppercase tracking-wider text-text3">Before image URL *</span>
            <input
              value={newItem.before_image_url}
              onChange={(event) => setNewItem((current) => ({ ...current, before_image_url: event.target.value }))}
              className="w-full rounded-lg border border-soft bg-bg px-3 py-2 text-sm text-textDefault focus:border-primary focus:outline-none"
              placeholder="https://..."
            />
            {newItem.before_image_url.trim() && (
              <div className="relative h-28 w-40 overflow-hidden rounded-lg border border-soft">
                <Image src={optimizeCloudinaryUrl(newItem.before_image_url.trim(), { width: 320 })} alt="Before photo preview" fill unoptimized className="object-cover" />
              </div>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 text-xs font-semibold text-primary hover:bg-primary/20 transition-colors">
                <Upload size={14} /> Upload before
                <input type="file" accept="image/*" className="hidden" onChange={(event) => void onUpload("new-before", event.target.files?.[0])} />
              </label>
              {uploading === "new-before" && <span className="text-xs text-text3">Uploading...</span>}
            </div>
          </div>
          <label className="space-y-2">
            <span className="text-xs font-mono uppercase tracking-wider text-text3">Before photo caption</span>
            <input
              value={newItem.before_caption ?? ""}
              onChange={(event) => setNewItem((current) => ({ ...current, before_caption: event.target.value || null }))}
              className="w-full rounded-lg border border-soft bg-bg px-3 py-2 text-sm text-textDefault focus:border-primary focus:outline-none"
              placeholder="e.g. Cracked slabs before the repair"
              maxLength={200}
            />
          </label>
          <div className="space-y-2">
            <span className="text-xs font-mono uppercase tracking-wider text-text3">After image URL</span>
            <input
              value={newItem.after_image_url ?? ""}
              onChange={(event) => setNewItem((current) => ({ ...current, after_image_url: event.target.value || null }))}
              className="w-full rounded-lg border border-soft bg-bg px-3 py-2 text-sm text-textDefault focus:border-primary focus:outline-none"
              placeholder="Optional — add it once the repair is done"
            />
            {newItem.after_image_url?.trim() && (
              <div className="relative h-28 w-40 overflow-hidden rounded-lg border border-soft">
                <Image src={optimizeCloudinaryUrl(newItem.after_image_url.trim(), { width: 320 })} alt="After photo preview" fill unoptimized className="object-cover" />
              </div>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 text-xs font-semibold text-primary hover:bg-primary/20 transition-colors">
                <Upload size={14} /> Upload after
                <input type="file" accept="image/*" className="hidden" onChange={(event) => void onUpload("new-after", event.target.files?.[0])} />
              </label>
              {uploading === "new-after" && <span className="text-xs text-text3">Uploading...</span>}
            </div>
          </div>
          <label className="space-y-2">
            <span className="text-xs font-mono uppercase tracking-wider text-text3">After photo caption</span>
            <input
              value={newItem.after_caption ?? ""}
              onChange={(event) => setNewItem((current) => ({ ...current, after_caption: event.target.value || null }))}
              className="w-full rounded-lg border border-soft bg-bg px-3 py-2 text-sm text-textDefault focus:border-primary focus:outline-none"
              placeholder="e.g. Slabs replaced and levelled"
              maxLength={200}
            />
          </label>
          <label className="space-y-2">
            <span className="text-xs font-mono uppercase tracking-wider text-text3">Sort order — lower numbers show first</span>
            <input
              type="number"
              value={newItem.sort_order ?? ""}
              onChange={(event) =>
                setNewItem((current) => ({
                  ...current,
                  sort_order: event.target.value === "" ? undefined : Number(event.target.value),
                }))
              }
              className="w-full rounded-lg border border-soft bg-bg px-3 py-2 text-sm text-textDefault focus:border-primary focus:outline-none"
              placeholder="Auto (next position)"
            />
            <span className="block text-xs text-text3">Lower numbers show first in the gallery.</span>
          </label>
          <label className="space-y-2 flex items-end">
            <span className="sr-only">Create new item</span>
            <button
              type="button"
              onClick={() => void saveItem(newItem, true)}
              disabled={saving === newItem.id}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-primary/40 bg-primary/10 px-4 py-2 text-sm font-semibold text-primary hover:bg-primary/20 transition-colors disabled:opacity-50"
            >
              <Plus size={16} /> {isEditor || isApprover ? "Add item" : "Submit for approval"}
            </button>
          </label>
        </div>
        {!isEditor && !isApprover && (
          <p className="text-xs text-text3">Submitting sends your item to an owner or admin for approval — it only appears on the public board once they approve it.</p>
        )}
        {newItemError && (
          <p role="alert" className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
            {newItemError}
          </p>
        )}
        </>
        )}
      </div>

      {items.length === 0 ? (
        <EmptyState
          icon={Edit3}
          title="No evidence items yet"
          body="Add the first before-and-after item — or wait for a member to submit one for approval."
        />
      ) : filteredItems.length === 0 ? (
        <div className="space-y-6">
          <div className="glass-panel rounded-xl p-5 shadow-lg shadow-black/5">
            <EvidenceFilterBar
              filters={filters}
              onChange={setFilters}
              options={{ categories: filterCategories, defects: filterDefects, zones: filterZones }}
              resultCount={0}
              totalCount={items.length}
              mineOnly={mineOnly}
              onMineOnlyChange={setMineOnly}
            />
          </div>
          <EmptyState
            icon={Edit3}
            title="No evidence matches these filters"
            body="Try a different search or clear the filters to see the full list."
          />
          <div>
            <button
              type="button"
              onClick={() => setFilters(DEFAULT_EVIDENCE_FILTERS)}
              className="rounded-lg border border-primary/40 bg-primary/10 px-4 py-2 text-sm font-semibold text-primary hover:bg-primary/20 transition-colors"
            >
              Clear filters
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-10">
          <div className="glass-panel rounded-xl p-5 shadow-lg shadow-black/5">
            <EvidenceFilterBar
              filters={filters}
              onChange={setFilters}
              options={{ categories: filterCategories, defects: filterDefects, zones: filterZones }}
              resultCount={filteredItems.length}
              totalCount={items.length}
              mineOnly={mineOnly}
              onMineOnlyChange={setMineOnly}
            />
          </div>
          {([
            ["pending_approval", "Awaiting review"],
            ["draft", "Drafts"],
            ["published", "Published on the public board"],
          ] as const).map(([status, heading]) => {
            const group = filteredItems.filter((item) => item.status === status);
            if (group.length === 0) return null;
            return (
              <section key={status} aria-label={heading}>
                <h2 className="mb-4 text-lg font-bold text-textDefault">
                  {heading} <span className="text-sm font-semibold text-text3">({group.length})</span>
                </h2>
                <div className="grid gap-6">
                  {group.map((item) => (
              <div key={item.id} id={`evidence-${item.id}`} className="scroll-mt-24 rounded-xl border border-soft bg-bg2 p-5 space-y-4 shadow-lg shadow-black/5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-mono uppercase tracking-wider text-text3">{item.category}</span>
                  {item.defect_id && (
                    <Link href={`/dashboard/defects/${item.defect_id}`} className="text-xs font-semibold text-primary hover:underline">
                      {item.defect_id}{defectTitle(item.defect_id) ? ` — ${defectTitle(item.defect_id)}` : ""}
                    </Link>
                  )}
                  {item.status === "pending_approval" && (
                    <span className="rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 text-[10px] font-semibold text-warning">Pending approval</span>
                  )}
                  {item.status === "draft" && (
                    <span className="rounded-full border border-soft bg-bg px-2 py-0.5 text-[10px] font-semibold text-text3">Draft</span>
                  )}
                  {item.status === "published" && (
                    <span className="rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">Published</span>
                  )}
                  {item.status === "draft" && item.review_note && (
                    <ReturnedBadge />
                  )}
                </div>
                {item.status === "draft" && item.review_note && item.created_by === userId && (
                  <p className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-textDefault">
                    <span className="font-semibold">Returned for changes: </span>
                    {item.review_note}
                  </p>
                )}
                {item.status === "pending_approval" && isApprover && (
                  <div className="space-y-3 rounded-xl border border-warning/40 bg-warning/5 p-4">
                    <p className="text-sm font-semibold text-textDefault">Waiting for your approval — publishing shows this on the public board.</p>
                    {item.defect?.status !== "resolved" && (
                      <p role="alert" className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
                        {item.defect
                          ? "The linked issue is not resolved yet — this evidence cannot be published until the issue is resolved."
                          : "This evidence is not linked to an issue yet — link it to a resolved issue before publishing."}
                      </p>
                    )}
                    <form action={approveEvidence}>
                      <input type="hidden" name="evidence_id" value={item.id} />
                      <button
                        type="submit"
                        disabled={item.defect?.status !== "resolved"}
                        title={item.defect?.status === "resolved" ? "Approve and publish this item" : "The linked issue must be resolved before this evidence can be published"}
                        className="w-full rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:brightness-110 transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Approve & publish
                      </button>
                    </form>
                    <form action={rejectEvidence} className="space-y-2">
                      <input type="hidden" name="evidence_id" value={item.id} />
                      <textarea
                        name="review_note"
                        required
                        maxLength={500}
                        rows={2}
                        placeholder="Short note for the author (required)"
                        className="w-full rounded-lg border border-soft bg-bg px-3 py-2 text-sm text-textDefault focus:outline-none focus:border-primary"
                      />
                      <button type="submit" className="w-full rounded-lg border border-danger/40 bg-danger/10 px-4 py-2 text-sm font-semibold text-danger hover:bg-danger/20 transition-colors">
                        Reject — back to draft
                      </button>
                    </form>
                  </div>
                )}
                {item.status === "pending_approval" && !isApprover && item.created_by === userId && (
                  <p className="text-xs text-text3">Waiting for an owner or admin to review this item.</p>
                )}
                {item.status === "draft" && item.created_by === userId && !isEditor && !isApprover && (
                  <form action={submitEvidenceForApproval}>
                    <input type="hidden" name="evidence_id" value={item.id} />
                    <button type="submit" className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:brightness-110 transition-colors">
                      Submit for approval
                    </button>
                  </form>
                )}
                {canEditItem(item) ? (
                <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
                  <div className="space-y-3">
                    <label className="space-y-2">
                      <span className="text-xs font-mono uppercase tracking-wider text-text3">Title</span>
                      <input
                        value={item.title}
                        onChange={(event) => updateItem(item.id, { title: event.target.value })}
                        className="w-full rounded-lg border border-soft bg-bg px-3 py-2 text-sm text-textDefault focus:border-primary focus:outline-none"
                      />
                    </label>
                    <label className="space-y-2">
                      <span className="text-xs font-mono uppercase tracking-wider text-text3">Description</span>
                      <textarea
                        value={item.description}
                        onChange={(event) => updateItem(item.id, { description: event.target.value })}
                        rows={3}
                        className="w-full rounded-lg border border-soft bg-bg px-3 py-2 text-sm text-textDefault focus:border-primary focus:outline-none"
                      />
                    </label>
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      <label className="space-y-2">
                        <span className="text-xs font-mono uppercase tracking-wider text-text3">Category</span>
                        <select
                          value={item.category}
                          onChange={(event) => updateItem(item.id, { category: event.target.value })}
                          className="w-full rounded-lg border border-soft bg-bg px-3 py-2 text-sm text-textDefault focus:border-primary focus:outline-none"
                        >
                          {categoryOptions.map((option) => (
                            <option key={option} value={option}>{option}</option>
                          ))}
                        </select>
                      </label>
                      <label className="space-y-2">
                        <span className="text-xs font-mono uppercase tracking-wider text-text3">Sort order — lower numbers show first</span>
                        <input
                          type="number"
                          value={item.sort_order ?? ""}
                          onChange={(event) =>
                            updateItem(item.id, {
                              sort_order: event.target.value === "" ? undefined : Number(event.target.value),
                            })
                          }
                          className="w-full rounded-lg border border-soft bg-bg px-3 py-2 text-sm text-textDefault focus:border-primary focus:outline-none"
                          placeholder="Keep existing"
                        />
                        <span className="block text-xs text-text3">Lower numbers show first.</span>
                      </label>
                      <label className="flex items-end gap-2 rounded-lg border border-soft bg-bg px-3 py-2 text-sm text-textDefault">
                        <input
                          type="checkbox"
                          checked={Boolean(item.is_active)}
                          onChange={(event) => updateItem(item.id, { is_active: event.target.checked })}
                          className="h-4 w-4 accent-primary"
                        />
                        Active in public gallery
                      </label>
                    </div>
                    <label className="space-y-2">
                      <span className="text-xs font-mono uppercase tracking-wider text-text3">Related defect (optional)</span>
                      <select
                        value={item.defect_id ?? ""}
                        onChange={(event) => updateItem(item.id, { defect_id: event.target.value || null })}
                        aria-label={`Related defect for ${item.title || "this item"}`}
                        className="w-full rounded-lg border border-soft bg-bg px-3 py-2 text-sm text-textDefault focus:border-primary focus:outline-none"
                      >
                        <option value="">None — standalone evidence</option>
                        {filteredDefects.map((defect) => (
                          <option key={defect.id} value={defect.id}>{defect.id} — {defect.title}</option>
                        ))}
                      </select>
                      {defectSearch.trim() && (
                        <p className="text-xs text-text3">{filteredDefects.length} of {defectOptions.length} defects match your search</p>
                      )}
                    </label>
                  </div>

                  <div className="space-y-4">
                    <div className="space-y-2">
                      <span className="text-xs font-mono uppercase tracking-wider text-text3">Before image URL *</span>
                      <input
                        value={item.before_image_url}
                        onChange={(event) => updateItem(item.id, { before_image_url: event.target.value })}
                        className="w-full rounded-lg border border-soft bg-bg px-3 py-2 text-sm text-textDefault focus:border-primary focus:outline-none"
                      />
                      {item.before_image_url.trim() && (
                        <div className="relative h-28 w-40 overflow-hidden rounded-lg border border-soft">
                          <Image src={optimizeCloudinaryUrl(item.before_image_url.trim(), { width: 320 })} alt={`Before photo for ${item.title || "this item"}`} fill unoptimized className="object-cover" />
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-3">
                        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 text-xs font-semibold text-primary hover:bg-primary/20 transition-colors">
                          <Upload size={14} /> Upload before
                          <input type="file" accept="image/*" className="hidden" onChange={(event) => void onUpload(`item-before-${item.id}`, event.target.files?.[0])} />
                        </label>
                        {uploading === `item-before-${item.id}` && <span className="text-xs text-text3">Uploading...</span>}
                      </div>
                    </div>
                    <label className="space-y-2 block">
                      <span className="text-xs font-mono uppercase tracking-wider text-text3">Before photo caption</span>
                      <input
                        value={item.before_caption ?? ""}
                        onChange={(event) => updateItem(item.id, { before_caption: event.target.value || null })}
                        className="w-full rounded-lg border border-soft bg-bg px-3 py-2 text-sm text-textDefault focus:border-primary focus:outline-none"
                        placeholder="e.g. Cracked slabs before the repair"
                        maxLength={200}
                      />
                    </label>
                    <div className="space-y-2">
                      <span className="text-xs font-mono uppercase tracking-wider text-text3">After image URL</span>
                      <input
                        value={item.after_image_url ?? ""}
                        onChange={(event) => updateItem(item.id, { after_image_url: event.target.value || null })}
                        className="w-full rounded-lg border border-soft bg-bg px-3 py-2 text-sm text-textDefault focus:border-primary focus:outline-none"
                      />
                      {item.after_image_url?.trim() && (
                        <div className="relative h-28 w-40 overflow-hidden rounded-lg border border-soft">
                          <Image src={optimizeCloudinaryUrl(item.after_image_url.trim(), { width: 320 })} alt={`After photo for ${item.title || "this item"}`} fill unoptimized className="object-cover" />
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-3">
                        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 text-xs font-semibold text-primary hover:bg-primary/20 transition-colors">
                          <Upload size={14} /> Upload after
                          <input type="file" accept="image/*" className="hidden" onChange={(event) => void onUpload(`item-after-${item.id}`, event.target.files?.[0])} />
                        </label>
                        {uploading === `item-after-${item.id}` && <span className="text-xs text-text3">Uploading...</span>}
                      </div>
                    </div>
                    <label className="space-y-2 block">
                      <span className="text-xs font-mono uppercase tracking-wider text-text3">After photo caption</span>
                      <input
                        value={item.after_caption ?? ""}
                        onChange={(event) => updateItem(item.id, { after_caption: event.target.value || null })}
                        className="w-full rounded-lg border border-soft bg-bg px-3 py-2 text-sm text-textDefault focus:border-primary focus:outline-none"
                        placeholder="e.g. Slabs replaced and levelled"
                        maxLength={200}
                      />
                    </label>
                    {saveErrors[item.id] && (
                      <p role="alert" className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
                        {saveErrors[item.id]}
                      </p>
                    )}
                    <div className="flex flex-wrap gap-3 pt-2">
                      <button
                        type="button"
                        onClick={() => void saveItem(item)}
                        disabled={saving === item.id}
                        aria-label="Save changes"
                        title="Save changes"
                        className="inline-flex items-center gap-2 rounded-lg border border-primary/40 bg-primary/10 px-4 py-2 text-sm font-semibold text-primary hover:bg-primary/20 transition-colors disabled:opacity-50"
                      >
                        <Check size={16} /> <span className="hidden sm:inline">Save changes</span>
                      </button>
                      {canDeleteItem(item) && (
                        <button
                          type="button"
                          onClick={() => void deleteItem(item.id)}
                          disabled={saving === item.id}
                          aria-label="Delete evidence item"
                          title="Delete"
                          className="inline-flex items-center gap-2 rounded-lg border border-danger/40 bg-danger/10 px-4 py-2 text-sm font-semibold text-danger hover:bg-danger/20 transition-colors disabled:opacity-50"
                        >
                          <Trash2 size={16} /> <span className="hidden sm:inline">Delete</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
                ) : (
                <div className="space-y-3">
                  <h3 className="text-lg font-bold text-textDefault">{item.title}</h3>
                  <div className="grid grid-cols-2 gap-3">
                    <figure>
                      <div className="relative aspect-[4/3] overflow-hidden rounded-lg border border-soft">
                        {item.before_image_url ? (
                          <Image src={optimizeCloudinaryUrl(item.before_image_url, { width: 480 })} alt={item.before_caption ?? `Before photo for ${item.title}`} fill unoptimized className="object-cover" />
                        ) : (
                          <span className="flex h-full items-center justify-center text-xs text-text3">No before photo</span>
                        )}
                      </div>
                      <figcaption className="mt-1 text-xs text-text3">{item.before_caption ?? "Before"}</figcaption>
                    </figure>
                    <figure>
                      <div className="relative aspect-[4/3] overflow-hidden rounded-lg border border-soft">
                        {item.after_image_url ? (
                          <Image src={optimizeCloudinaryUrl(item.after_image_url, { width: 480 })} alt={item.after_caption ?? `After photo for ${item.title}`} fill unoptimized className="object-cover" />
                        ) : (
                          <span className="flex h-full items-center justify-center text-xs text-text3">No after photo yet</span>
                        )}
                      </div>
                      <figcaption className="mt-1 text-xs text-text3">{item.after_caption ?? "After — pending"}</figcaption>
                    </figure>
                  </div>
                  <p className="text-sm leading-relaxed text-text2">{item.description}</p>
                  <p className="text-xs text-text3">
                    {item.status === "published"
                      ? "Published — only documentation officers and approvers can change it."
                      : "Submitted by another member — waiting for an owner or admin to review it."}
                  </p>
                  {canDeleteItem(item) && (
                    <button
                      type="button"
                      onClick={() => void deleteItem(item.id)}
                      disabled={saving === item.id}
                      aria-label="Delete evidence item"
                      title="Delete"
                      className="inline-flex items-center gap-2 rounded-lg border border-danger/40 bg-danger/10 px-4 py-2 text-sm font-semibold text-danger hover:bg-danger/20 transition-colors disabled:opacity-50"
                    >
                      <Trash2 size={16} /> <span className="hidden sm:inline">Delete</span>
                    </button>
                  )}
                </div>
                )}
              </div>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingDeleteItem)}
        title="Delete evidence item?"
        description={`This will permanently remove ${pendingDeleteItem?.title ?? "this item"} from the gallery.`}
        confirmLabel={saving === pendingDeleteItem?.id ? "Deleting..." : "Yes, delete"}
        busy={saving === pendingDeleteItem?.id}
        onClose={() => {
          if (saving === pendingDeleteItem?.id) return;
          setPendingDeleteItem(null);
        }}
        onConfirm={() => {
          void confirmDeleteItem();
        }}
      />
    </div>
  );
}

