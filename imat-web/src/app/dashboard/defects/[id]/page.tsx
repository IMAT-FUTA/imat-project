"use client";

import { useEffect, useState } from "react";
import { createSupabaseClient } from "@/lib/supabase/client";
import { Clock, MapPin, AlertTriangle, FileText, CheckCircle, Camera, Activity, ArrowUpCircle, Wrench, History, Pencil, UserCog, ClipboardList, Plus, X, UploadCloud, MessageSquare, Bell, BellOff, ChevronDown, ChevronUp, Send, Trash2, EyeOff, EllipsisVertical } from "lucide-react";
import Image from "next/image";
import optimizeCloudinaryUrl from "@/lib/cloudinary";
import { platformPublicId, validateImageFile } from "@/lib/validateImageFile";
import { formatDistanceToNow } from "date-fns";
import { toast } from "react-hot-toast";
import { useParams, useRouter } from "next/navigation";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import BackLink from "@/components/layout/BackLink";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import RoleBadge from "@/components/RoleBadge";
import Link from "next/link";
import { sanitizeMultilineText } from "@/lib/inputSanitizer";
import { chunkCommentBody } from "@/lib/commentChunks";
import { severityBadgeText, severityLabel } from "@/lib/severity";
import DirectionsButton from "@/components/directions/DirectionsButton";
import { locationSourceLabel } from "@/lib/landmarks";
import { STATUS_LABEL } from "@/lib/defects";
import { DEFECT_TYPES, DEFECT_CATEGORIES } from "@/lib/defectOptions";
import { boardCategory } from "@/lib/defects";
import { canAssessDefect, canEditDefect, canReassignDefect, canUpdateDefectStatus, isAdminOrOwner, isMemberAuthor } from "@/lib/access";
import DefectTimeline, { type TimelineEntry } from "@/components/defects/DefectTimeline";
import { DetailSkeleton } from "@/components/ui/skeleton";
import {
  addAssessment,
  addDefectPhotos,
  reassignDefect,
  updateDefectDetails,
  updateDefectStatus,
} from "./actions";

type DetailedDefect = {
  id: string;
  title: string;
  description: string;
  category: string;
  defect_type: string;
  severity: number;
  affected_area_sqm: number | null;
  status: string;
  created_at: string;
  photos: string[];
  location_lat: number | null;
  location_lng: number | null;
  location_source: "gps" | "map_pick" | null;
  campus_zone_id: string | null;
  reported_by: string | null;
  // Optional contact details from a public report — owner/admin only,
  // never shown on any public page.
  reporter_name: string | null;
  reporter_email: string | null;
  reporter_phone: string | null;
  assigned_to: string | null;
  campus_zones: { name: string } | null;
  assignee: { full_name: string, role: string } | null;
  reporter: { full_name: string } | null;
};

type AssessmentRow = {
  id: string;
  field_notes: string;
  recommendations: string | null;
  measurement_data: { affected_area?: string } | null;
  photos: string[] | null;
  created_at: string;
  assessment_date: string;
  officer_id: string;
  officerName: string | null;
};

type OfficerRow = { id: string; full_name: string; role: string };
type ZoneRow = { id: string; name: string };

type CommentRow = {
  id: string;
  body: string;
  created_at: string;
  updated_at: string;
  author_id: string | null;
  authorName: string | null;
  authorRole: string | null;
  isHidden: boolean;
  isPublic: boolean;
  parentCommentId: string | null;
};

const OFFICER_ROLES = ["field_officer", "technical_officer", "works_dept", "admin", "owner"];

export default function DefectDetailsPage() {
  const params = useParams<{ id: string }>();
  const defectId = params.id;
  const router = useRouter();
  // Comment + status-note drafts autosave per defect id (retention audit
  // TOP 5 #2): typing survives a navigation away and is offered back on
  // return; posting/confirming clears the stored draft.
  const readStoredDraft = (kind: "comment" | "status-note") => {
    if (typeof window === "undefined") return "";
    try {
      return window.localStorage.getItem(`imat_draft_defect_${kind}_${defectId}`) ?? "";
    } catch {
      return "";
    }
  };
  const [defect, setDefect] = useState<DetailedDefect | null>(null);
  const [linkedEvidence, setLinkedEvidence] = useState<Array<{ id: string; title: string; description: string; before_image_url: string; after_image_url: string | null; before_caption?: string | null; after_caption?: string | null }>>([]);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);

  // Current viewer (for role gates).
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [viewerRole, setViewerRole] = useState<string | null>(null);

  // Lifecycle data.
  const [history, setHistory] = useState<TimelineEntry[]>([]);
  const [assessments, setAssessments] = useState<AssessmentRow[]>([]);
  const [officers, setOfficers] = useState<OfficerRow[]>([]);
  const [zones, setZones] = useState<ZoneRow[]>([]);

  // Status change with a required note.
  const [pendingStatus, setPendingStatus] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState(() => readStoredDraft("status-note"));

  // Previous / Next in the list's order (newest first): the defect ids in
  // created_at order, so the reader can walk the queue without going back.
  const [neighborIds, setNeighborIds] = useState<string[]>([]);
  const neighborIndex = neighborIds.indexOf(defectId);
  const prevDefectId = neighborIndex > 0 ? neighborIds[neighborIndex - 1] : null;
  const nextDefectId =
    neighborIndex >= 0 && neighborIndex < neighborIds.length - 1
      ? neighborIds[neighborIndex + 1]
      : null;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        if (statusNote.trim()) {
          window.localStorage.setItem(`imat_draft_defect_status_note_${defectId}`, statusNote);
        } else {
          window.localStorage.removeItem(`imat_draft_defect_status_note_${defectId}`);
        }
      } catch {
        // Storage unavailable — the form still works.
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [statusNote, defectId]);

  useEffect(() => {
    let cancelled = false;
    const supabase = createSupabaseClient();
    supabase
      .from("defects")
      .select("id")
      .order("created_at", { ascending: false })
      .then(({ data }) => {
        if (!cancelled) setNeighborIds(((data ?? []) as { id: string }[]).map((row) => row.id));
      });
    return () => {
      cancelled = true;
    };
  }, [defectId]);

  // Edit details.
  const [editOpen, setEditOpen] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editCategory, setEditCategory] = useState("drainage");
  const [editType, setEditType] = useState("");
  const [editZone, setEditZone] = useState("");
  const [editArea, setEditArea] = useState("");
  const [editSeverity, setEditSeverity] = useState(3);

  // Reassign.
  const [reassignTo, setReassignTo] = useState("");

  // Add photos.
  const [newPhotos, setNewPhotos] = useState<File[]>([]);
  const [newPhotoPreviews, setNewPhotoPreviews] = useState<string[]>([]);
  const [uploadingPhotos, setUploadingPhotos] = useState(false);

  // Follow-up assessment.
  const [asmtOpen, setAsmtOpen] = useState(false);
  const [asmtNotes, setAsmtNotes] = useState("");
  const [asmtRecommendations, setAsmtRecommendations] = useState("");
  const [asmtArea, setAsmtArea] = useState("");
  const [asmtPhotos, setAsmtPhotos] = useState<File[]>([]);
  const [asmtPhotoPreviews, setAsmtPhotoPreviews] = useState<string[]>([]);

  // Discussion (member-only comments) + follow/subscribe.
  const [comments, setComments] = useState<CommentRow[]>([]);
  const [commentsOpen, setCommentsOpen] = useState(true);
  const [commentDraft, setCommentDraft] = useState(() => readStoredDraft("comment"));
  const [postingComment, setPostingComment] = useState(false);

  // Autosave the comment draft as typed (per defect id).
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        if (commentDraft.trim()) {
          window.localStorage.setItem(`imat_draft_defect_comment_${defectId}`, commentDraft);
        } else {
          window.localStorage.removeItem(`imat_draft_defect_comment_${defectId}`);
        }
      } catch {
        // Storage unavailable — the form still works.
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [commentDraft, defectId]);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editCommentBody, setEditCommentBody] = useState("");
  const [savingComment, setSavingComment] = useState(false);
  const [commentToDelete, setCommentToDelete] = useState<string | null>(null);
  const [deletingComment, setDeletingComment] = useState(false);
  // Owner/admin defect delete (no time limit — for wrong or test reports).
  // The route re-checks the role server-side.
  const [confirmDeleteDefectOpen, setConfirmDeleteDefectOpen] = useState(false);
  const [deletingDefect, setDeletingDefect] = useState(false);
  const [hideBusyId, setHideBusyId] = useState<string | null>(null);
  // The kebab menu (⋮) open on one discussion comment at a time.
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  // Long bodies collapse to the first chunk; "Read more" reveals the
  // next chunk, "Show less" collapses back. Per-comment, component
  // state only.
  const [visibleChunks, setVisibleChunks] = useState<Record<string, number>>({});
  // Escape closes the open kebab menu; outside clicks close it via the
  // transparent backdrop rendered under the menu.
  useEffect(() => {
    if (!openMenuId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenMenuId(null);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [openMenuId]);
  const [following, setFollowing] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);

  const loadHistory = async (supabase: ReturnType<typeof createSupabaseClient>) => {
    const { data } = await supabase
      .from("defect_history")
      .select("id, old_status, new_status, notes, changed_at, changed_by")
      .eq("defect_id", defectId)
      .order("changed_at", { ascending: false });
    const rows = (data ?? []) as Array<{ id: string; old_status: string | null; new_status: string; notes: string | null; changed_at: string; changed_by: string | null }>;
    const changerIds = [...new Set(rows.map((r) => r.changed_by).filter(Boolean))] as string[];
    const names: Record<string, string> = {};
    if (changerIds.length > 0) {
      const { data: users } = await supabase.from("users").select("id, full_name").in("id", changerIds);
      for (const u of (users ?? []) as Array<{ id: string; full_name: string }>) names[u.id] = u.full_name;
    }
    setHistory(
      rows.map((r) => ({
        id: r.id,
        oldStatus: r.old_status,
        newStatus: r.new_status,
        note: r.notes,
        changedAt: r.changed_at,
        changerName: r.changed_by ? (names[r.changed_by] ?? null) : null,
      })),
    );
  };

  const loadAssessments = async (supabase: ReturnType<typeof createSupabaseClient>) => {
    const { data } = await supabase
      .from("assessments")
      .select("id, field_notes, recommendations, measurement_data, photos, created_at, assessment_date, officer_id")
      .eq("defect_id", defectId)
      .order("created_at", { ascending: false });
    const rows = (data ?? []) as Array<Omit<AssessmentRow, "officerName">>;
    const officerIds = [...new Set(rows.map((r) => r.officer_id))] as string[];
    const names: Record<string, string> = {};
    if (officerIds.length > 0) {
      const { data: users } = await supabase.from("users").select("id, full_name").in("id", officerIds);
      for (const u of (users ?? []) as Array<{ id: string; full_name: string }>) names[u.id] = u.full_name;
    }
    setAssessments(rows.map((r) => ({ ...r, officerName: names[r.officer_id] ?? null })));
  };

  const loadComments = async (supabase: ReturnType<typeof createSupabaseClient>) => {
    const { data } = await supabase
      .from("defect_comments")
      .select("id, body, created_at, updated_at, author_id, author_name, is_hidden, is_public, parent_comment_id")
      .eq("defect_id", defectId)
      .order("created_at", { ascending: true });
    const rows = (data ?? []) as Array<{
      id: string;
      body: string;
      created_at: string;
      updated_at: string;
      author_id: string | null;
      author_name: string | null;
      is_hidden: boolean;
      is_public: boolean;
      parent_comment_id: string | null;
    }>;
    // Visitor comments have author_id null, so only look up real members.
    const authorIds = [...new Set(rows.map((r) => r.author_id).filter(Boolean))] as string[];
    const authors: Record<string, { full_name: string; role: string }> = {};
    if (authorIds.length > 0) {
      const { data: users } = await supabase.from("users").select("id, full_name, role").in("id", authorIds);
      for (const u of (users ?? []) as Array<{ id: string; full_name: string; role: string }>) authors[u.id] = u;
    }
    setComments(
      rows.map((r) => ({
        id: r.id,
        body: r.body,
        created_at: r.created_at,
        updated_at: r.updated_at,
        author_id: r.author_id,
        // Public comments carry their display name on the row; member
        // discussion comments resolve through the users table.
        authorName: r.author_name ?? (r.author_id ? (authors[r.author_id]?.full_name ?? null) : null),
        authorRole: r.author_id ? (authors[r.author_id]?.role ?? null) : null,
        isHidden: r.is_hidden,
        isPublic: r.is_public,
        parentCommentId: r.parent_comment_id,
      })),
    );
  };

  const loadFollow = async (supabase: ReturnType<typeof createSupabaseClient>, userId: string) => {
    const { data } = await supabase
      .from("defect_follows")
      .select("defect_id")
      .eq("defect_id", defectId)
      .eq("user_id", userId)
      .maybeSingle();
    setFollowing(Boolean(data));
  };

  useEffect(() => {
    const fetchDefectDetails = async () => {
      if (!defectId) {
        setLoading(false);
        return;
      }

      const supabase = createSupabaseClient();
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user?.id) {
        setViewerId(session.user.id);
        const { data: profile } = await supabase
          .from("users")
          .select("role")
          .eq("id", session.user.id)
          .single();
        setViewerRole(profile?.role ?? null);
      }

      const { data, error } = await supabase
        .from("defects")
        .select(`
          *,
          campus_zones(name),
          assignee:users!defects_assigned_to_fkey(full_name, role),
          reporter:users!defects_reported_by_fkey(full_name)
        `)
        .eq("id", defectId)
        .single();

      if (data && !error) {
        setDefect(data as unknown as DetailedDefect);
        const { data: evidence } = await supabase
          .from("evidence_gallery")
          .select("id, title, description, before_image_url, after_image_url, before_caption, after_caption")
          .eq("defect_id", defectId)
          .order("sort_order", { ascending: true })
          .order("created_at", { ascending: false });
        setLinkedEvidence((evidence ?? []) as Array<{ id: string; title: string; description: string; before_image_url: string; after_image_url: string | null; before_caption?: string | null; after_caption?: string | null }>);
        await loadHistory(supabase);
        await loadAssessments(supabase);
        await loadComments(supabase);
        if (session?.user?.id) await loadFollow(supabase, session.user.id);
        const { data: officerRows } = await supabase
          .from("users")
          .select("id, full_name, role")
          .eq("status", "active")
          .in("role", OFFICER_ROLES)
          .order("full_name", { ascending: true });
        setOfficers((officerRows ?? []) as OfficerRow[]);
        const { data: zoneRows } = await supabase.from("campus_zones").select("id, name").order("name");
        setZones((zoneRows ?? []) as ZoneRow[]);
      } else {
        console.error("Defect details load failed.");
      }
      setLoading(false);
    };

    fetchDefectDetails();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defectId]);

  if (loading) {
    return <DetailSkeleton />;
  }

  const canChangeStatus = canUpdateDefectStatus(viewerRole);
  const canEdit = canEditDefect(viewerRole);
  const canReassign = canReassignDefect(viewerRole);
  const canAssess = canAssessDefect(viewerRole);
  const canAddPhotos = Boolean(viewerId && (defect?.reported_by === viewerId || canChangeStatus));

  const confirmStatusChange = async () => {
    if (!defect || !pendingStatus) return;
    if (!statusNote.trim()) {
      toast.error("Add a short note explaining the status change.");
      return;
    }
    setUpdating(true);
    const result = await updateDefectStatus(defect.id, pendingStatus, statusNote.trim());
    if (!result.ok) {
      toast.error(result.error ?? "Failed to update status.");
    } else {
      setDefect({ ...defect, status: pendingStatus });
      setPendingStatus(null);
      setStatusNote("");
      const supabase = createSupabaseClient();
      await loadHistory(supabase);
      toast.success(`Defect updated to ${pendingStatus.replace(/_/g, " ")}!`);
    }
    setUpdating(false);
  };

  const openEdit = () => {
    if (!defect) return;
    setEditTitle(defect.title);
    setEditDescription(defect.description);
    setEditCategory(defect.category);
    setEditType(defect.defect_type);
    setEditZone(defect.campus_zone_id ?? "");
    setEditArea(defect.affected_area_sqm != null ? String(defect.affected_area_sqm) : "");
    setEditSeverity(defect.severity);
    setEditOpen(true);
  };

  const saveEdit = async () => {
    if (!defect) return;
    setUpdating(true);
    const result = await updateDefectDetails(defect.id, {
      title: editTitle,
      description: editDescription,
      category: editCategory,
      defect_type: editType,
      campus_zone_id: editZone,
      affected_area_sqm: editArea,
      severity: editSeverity,
    });
    if (!result.ok) {
      toast.error(result.error ?? "Failed to save the defect.");
    } else {
      setDefect({
        ...defect,
        title: editTitle,
        description: editDescription,
        category: editCategory,
        defect_type: editType,
        campus_zone_id: editZone,
        affected_area_sqm: editArea ? parseFloat(editArea) : null,
        severity: editSeverity,
        campus_zones: zones.find((z) => z.id === editZone)
          ? { name: zones.find((z) => z.id === editZone)!.name }
          : defect.campus_zones,
      });
      setEditOpen(false);
      toast.success("Defect details saved.");
    }
    setUpdating(false);
  };

  const submitReassign = async () => {
    if (!defect || !reassignTo) return;
    setUpdating(true);
    const result = await reassignDefect(defect.id, reassignTo);
    if (!result.ok) {
      toast.error(result.error ?? "Failed to reassign defect.");
    } else {
      const officer = officers.find((o) => o.id === reassignTo);
      setDefect({
        ...defect,
        assigned_to: reassignTo,
        assignee: officer ? { full_name: officer.full_name, role: officer.role } : defect.assignee,
      });
      setReassignTo("");
      const supabase = createSupabaseClient();
      await loadHistory(supabase);
      toast.success(`Defect reassigned to ${officer?.full_name ?? "the officer"}.`);
    }
    setUpdating(false);
  };

  const uploadFilesToCloudinary = async (files: File[]): Promise<string[]> => {
    const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
    const uploadPreset = process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET_PHOTOS;
    if (!cloudName || !uploadPreset) {
      throw new Error("Photo upload is not configured (Cloudinary settings missing).");
    }
    const urls: string[] = [];
    for (const file of files) {
      // Real image check by magic bytes, before anything leaves the device.
      const checked = await validateImageFile(file, { allowed: ["jpg", "png", "webp"] });
      if (!checked.ok) {
        throw new Error(checked.reason);
      }
      const formData = new FormData();
      formData.append("file", file);
      formData.append("upload_preset", uploadPreset);
      // Stored under a platform-generated name, never the uploader's filename.
      formData.append("public_id", platformPublicId("imat/defects"));
      const res = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, {
        method: "POST",
        body: formData,
      });
      if (!res.ok) throw new Error("Upload failed");
      const data = await res.json();
      urls.push(data.secure_url);
    }
    return urls;
  };

  const submitAddPhotos = async () => {
    if (!defect || newPhotos.length === 0) return;
    setUploadingPhotos(true);
    try {
      const urls = await uploadFilesToCloudinary(newPhotos);
      const result = await addDefectPhotos(defect.id, urls);
      if (!result.ok) {
        toast.error(result.error ?? "Failed to add photos.");
      } else {
        setDefect({ ...defect, photos: [...(defect.photos ?? []), ...urls] });
        newPhotoPreviews.forEach((p) => URL.revokeObjectURL(p));
        setNewPhotos([]);
        setNewPhotoPreviews([]);
        toast.success(`${urls.length} photo(s) added.`);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to upload photos.");
    } finally {
      setUploadingPhotos(false);
    }
  };

  const submitAssessment = async () => {
    if (!defect) return;
    if (!asmtNotes.trim()) {
      toast.error("Field notes are required.");
      return;
    }
    setUpdating(true);
    try {
      const urls = asmtPhotos.length > 0 ? await uploadFilesToCloudinary(asmtPhotos) : [];
      const result = await addAssessment(defect.id, {
        fieldNotes: asmtNotes,
        recommendations: asmtRecommendations,
        affectedArea: asmtArea,
        photos: urls,
      });
      if (!result.ok) {
        toast.error(result.error ?? "Failed to save the assessment.");
      } else {
        if (asmtArea) setDefect({ ...defect, affected_area_sqm: parseFloat(asmtArea) });
        setAsmtNotes("");
        setAsmtRecommendations("");
        setAsmtArea("");
        asmtPhotoPreviews.forEach((p) => URL.revokeObjectURL(p));
        setAsmtPhotos([]);
        setAsmtPhotoPreviews([]);
        setAsmtOpen(false);
        const supabase = createSupabaseClient();
        await loadAssessments(supabase);
        toast.success("Follow-up assessment recorded.");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to upload photos.");
    } finally {
      setUpdating(false);
    }
  };

  const toggleFollow = async () => {
    if (!defect || !viewerId || followBusy) return;
    setFollowBusy(true);
    const supabase = createSupabaseClient();
    if (following) {
      const { error } = await supabase
        .from("defect_follows")
        .delete()
        .eq("defect_id", defect.id)
        .eq("user_id", viewerId);
      if (error) {
        toast.error("Could not unfollow this defect.");
      } else {
        setFollowing(false);
        toast.success("Unfollowed — you will no longer be notified about this defect.");
      }
    } else {
      const { error } = await supabase
        .from("defect_follows")
        .insert({ defect_id: defect.id, user_id: viewerId });
      if (error) {
        toast.error("Could not follow this defect.");
      } else {
        setFollowing(true);
        toast.success("Following — you will be notified when this defect changes.");
      }
    }
    setFollowBusy(false);
  };

  const submitComment = async () => {
    if (!defect || !viewerId) return;
    const cleanBody = sanitizeMultilineText(commentDraft, 2000).trim();
    if (!cleanBody) {
      toast.error("Write a comment first.");
      return;
    }
    setPostingComment(true);
    const supabase = createSupabaseClient();
    const { error } = await supabase
      .from("defect_comments")
      .insert({ defect_id: defect.id, author_id: viewerId, body: cleanBody });
    if (error) {
      toast.error("Failed to post the comment.");
    } else {
      setCommentDraft("");
      await loadComments(supabase);
      toast.success("Comment posted.");
    }
    setPostingComment(false);
  };

  const saveEditComment = async (commentId: string) => {
    const cleanBody = sanitizeMultilineText(editCommentBody, 2000).trim();
    if (!cleanBody) {
      toast.error("A comment cannot be empty.");
      return;
    }
    setSavingComment(true);
    const supabase = createSupabaseClient();
    const { error } = await supabase
      .from("defect_comments")
      .update({ body: cleanBody })
      .eq("id", commentId);
    if (error) {
      toast.error("Failed to save the comment.");
    } else {
      setEditingCommentId(null);
      setEditCommentBody("");
      await loadComments(supabase);
      toast.success("Comment updated.");
    }
    setSavingComment(false);
  };

  // Delete uses the in-app ConfirmDialog, NOT window.confirm: native
  // confirm() dialogs are suppressed in headless/cloud browsers and in
  // the Android in-app WebView, so confirm() returns false and the delete
  // silently never runs (bug found 2026-11-29 on DEF-7A3762). The delete
  // goes through the API route, which checks the signed-in author or
  // owner/admin (members only — the discussion is member-only).
  const deleteComment = async (commentId: string) => {
    setDeletingComment(true);
    try {
      const res = await fetch(
        `/api/defects/${encodeURIComponent(defectId)}/comments/${encodeURIComponent(commentId)}`,
        {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        },
      );
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Failed to delete the comment.");
      } else {
        setCommentToDelete(null);
        const supabase = createSupabaseClient();
        await loadComments(supabase);
        toast.success("Comment deleted.");
      }
    } catch {
      toast.error("Failed to delete the comment.");
    } finally {
      setDeletingComment(false);
    }
  };

  // Owner/admin delete of the whole defect: permanent, removes the
  // public comments too (the route cascades them). Same in-app
  // ConfirmDialog pattern as the comment delete above.
  const deleteDefect = async () => {
    if (!defect) return;
    setDeletingDefect(true);
    try {
      const res = await fetch(`/api/defects/${encodeURIComponent(defectId)}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Failed to delete the defect.");
        return;
      }
      setConfirmDeleteDefectOpen(false);
      toast.success("Defect deleted.");
      router.push("/dashboard/defects");
    } catch {
      toast.error("Failed to delete the defect.");
    } finally {
      setDeletingDefect(false);
    }
  };

  // Hide/unhide a public comment (same route as the public page). Member
  // discussion comments are never public, so the route refuses them.
  const toggleHideComment = async (comment: CommentRow) => {
    setHideBusyId(comment.id);
    try {
      const res = await fetch(
        `/api/defects/${encodeURIComponent(defectId)}/comments/${encodeURIComponent(comment.id)}/hide`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ hidden: !comment.isHidden }),
        },
      );
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Failed to update the comment.");
        return;
      }
      const supabase = createSupabaseClient();
      await loadComments(supabase);
      toast.success(comment.isHidden ? "Comment is visible again." : "Comment hidden.");
    } catch {
      toast.error("Failed to update the comment.");
    } finally {
      setHideBusyId(null);
    }
  };

  if (!defect) {
    return (
      <div className="mx-auto max-w-4xl px-4 pb-20 sm:px-6">
        <Breadcrumbs className="mb-8" />
        <div className="rounded-xl border border-danger/20 bg-danger/5 p-8 text-center">
          <p className="font-semibold text-textDefault">This defect could not be found.</p>
          <p className="mt-1 text-sm text-text2">It may have been deleted, or the link is wrong.</p>
          <div className="mt-4 flex flex-wrap justify-center gap-3">
            <Link href="/dashboard/defects" className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:brightness-110 transition-colors">
              Back to defects
            </Link>
            <button type="button" onClick={() => window.location.reload()} className="rounded-lg border border-soft px-4 py-2 text-sm font-semibold text-textDefault hover:border-text3 transition-colors">
              Try again
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto animate-in fade-in duration-500 pb-20">
      <BackLink href="/dashboard/defects" label="Defects" className="mb-4" />
      <Breadcrumbs className="mb-8" />
      
      <div className="bg-bg2 border border-soft rounded-xl overflow-hidden">
         
         {/* HEADER */}
         <div className="p-4 sm:p-8 border-b border-soft">
            <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-3 mb-2">
                   <span className="px-2 py-1 uppercase tracking-wider text-[10px] font-bold bg-bg3 text-text2 rounded border border-soft">
                      {defect.id}
                   </span>
                   <span className="px-2 py-1 uppercase tracking-wider text-[10px] font-bold bg-primary/10 text-primary rounded border border-primary/20">
                      {STATUS_LABEL[defect.status] ?? defect.status.replace(/_/g, ' ')}
                   </span>
                </div>
                <h1 className="text-2xl md:text-3xl font-bold text-textDefault">{defect.title}</h1>
                <p className="mt-2 text-sm font-semibold text-text2 capitalize">{defect.category} › {defect.defect_type}{defect.campus_zones?.name ? ` · ${defect.campus_zones.name}` : ""}</p>
                <div className="flex items-center gap-2 mt-2 text-text3 text-xs font-mono">
                  <Clock size={12} />
                  <span title={new Date(defect.created_at).toLocaleString()}>
                    Reported {formatDistanceToNow(new Date(defect.created_at), { addSuffix: true })} · {new Date(defect.created_at).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}
                  </span>
                </div>
              </div>

              <div className="flex flex-col items-start text-left md:items-end md:text-right shrink-0">
                 <div className="text-[10px] text-text3 font-mono uppercase tracking-wider mb-1">Structural Severity</div>
                 <span className={`px-3 py-1.5 rounded font-bold font-mono text-sm border ${defect.severity >= 5 ? "bg-danger/20 text-danger border-danger/30" : defect.severity === 4 ? "bg-warning/20 text-warning border-warning/30" : "bg-bg3 text-text2 border-soft"}`}>{severityBadgeText(defect.severity)}</span>
                 {canEdit && !editOpen && (
                   <button
                     type="button"
                     onClick={openEdit}
                     className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-soft px-3 py-1.5 text-xs font-bold text-textDefault hover:border-primary hover:text-primary transition-colors"
                   >
                     <Pencil size={13} /> Edit details
                   </button>
                 )}
                 {viewerId && (
                   <button
                     type="button"
                     onClick={toggleFollow}
                     disabled={followBusy}
                     title={following ? "Stop getting notified about this defect" : "Get notified when this defect changes"}
                     className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-soft px-3 py-1.5 text-xs font-bold text-textDefault hover:border-primary hover:text-primary transition-colors disabled:opacity-50"
                   >
                     {following ? <BellOff size={13} /> : <Bell size={13} />}
                     {following ? "Following" : "Follow this defect"}
                   </button>
                 )}
                 {isAdminOrOwner(viewerRole) && (
                   <button
                     type="button"
                     onClick={() => setConfirmDeleteDefectOpen(true)}
                     className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-danger/40 bg-danger/10 px-3 py-1.5 text-xs font-bold text-danger transition-colors hover:bg-danger/15"
                   >
                     <Trash2 size={13} /> Delete defect
                   </button>
                 )}
                 {following && (
                   <p className="mt-1.5 text-[11px] text-text3">You will be notified when this defect changes.</p>
                 )}
              </div>
            </div>

            {editOpen && (
              <div className="mt-6 rounded-lg border border-soft bg-bg p-4 space-y-4 sm:p-5">
                <h3 className="text-sm font-bold text-textDefault">Edit defect details</h3>
                <div>
                  <label htmlFor="edit-title" className="mb-1 block text-xs font-bold uppercase tracking-wider text-text3">Title</label>
                  <input id="edit-title" type="text" maxLength={120} value={editTitle} onChange={(e) => setEditTitle(e.target.value)} className="w-full rounded-lg border border-soft bg-bg2 p-3 text-sm text-textDefault focus:border-primary focus:outline-none" />
                </div>
                <div>
                  <label htmlFor="edit-description" className="mb-1 block text-xs font-bold uppercase tracking-wider text-text3">Description</label>
                  <textarea id="edit-description" rows={4} maxLength={4000} value={editDescription} onChange={(e) => setEditDescription(e.target.value)} className="w-full rounded-lg border border-soft bg-bg2 p-3 text-sm text-textDefault focus:border-primary focus:outline-none resize-none" />
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="edit-category" className="mb-1 block text-xs font-bold uppercase tracking-wider text-text3">Category</label>
                    <select id="edit-category" value={editCategory} onChange={(e) => { setEditCategory(e.target.value); setEditType(DEFECT_TYPES[e.target.value][0]); }} className="w-full rounded-lg border border-soft bg-bg2 p-3 text-sm text-textDefault focus:border-primary focus:outline-none">
                      {DEFECT_CATEGORIES.map((c) => <option key={c} value={c}>{boardCategory(c) ?? "Other"}</option>)}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="edit-type" className="mb-1 block text-xs font-bold uppercase tracking-wider text-text3">Defect type</label>
                    <select id="edit-type" value={editType} onChange={(e) => setEditType(e.target.value)} className="w-full rounded-lg border border-soft bg-bg2 p-3 text-sm text-textDefault focus:border-primary focus:outline-none">
                      {DEFECT_TYPES[editCategory].map((t) => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="edit-zone" className="mb-1 block text-xs font-bold uppercase tracking-wider text-text3">Campus zone</label>
                    <select id="edit-zone" value={editZone} onChange={(e) => setEditZone(e.target.value)} className="w-full rounded-lg border border-soft bg-bg2 p-3 text-sm text-textDefault focus:border-primary focus:outline-none">
                      {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="edit-severity" className="mb-1 block text-xs font-bold uppercase tracking-wider text-text3">Severity (1–5)</label>
                    <select id="edit-severity" value={editSeverity} onChange={(e) => setEditSeverity(Number(e.target.value))} className="w-full rounded-lg border border-soft bg-bg2 p-3 text-sm text-textDefault focus:border-primary focus:outline-none">
                      {[1, 2, 3, 4, 5].map((level) => <option key={level} value={level}>Level {level} — {severityLabel(level)}</option>)}
                    </select>
                  </div>
                </div>
                <div>
                  <label htmlFor="edit-area" className="mb-1 block text-xs font-bold uppercase tracking-wider text-text3">Affected area (m²)</label>
                  <input id="edit-area" type="number" step="0.1" min="0" value={editArea} onChange={(e) => setEditArea(e.target.value)} className="w-full rounded-lg border border-soft bg-bg2 p-3 text-sm text-textDefault focus:border-primary focus:outline-none" />
                </div>
                <div className="flex flex-wrap gap-3">
                  <button type="button" onClick={saveEdit} disabled={updating} className="rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white hover:brightness-110 transition-colors disabled:opacity-50">
                    {updating ? "Saving…" : "Save changes"}
                  </button>
                  <button type="button" onClick={() => setEditOpen(false)} className="rounded-lg border border-soft px-4 py-2 text-sm font-bold text-textDefault hover:border-text3 transition-colors">
                    Cancel
                  </button>
                </div>
              </div>
            )}
         </div>

         {/* MAIN CONTENT GRID */}
         <div className="p-4 sm:p-8 grid grid-cols-1 md:grid-cols-3 gap-8">
            
            {/* LEFT COLUMN: Metadata & Map */}
            <div className="col-span-1 space-y-6">
               <div>
                  <h3 className="text-xs font-mono uppercase tracking-wider text-text3 mb-3 border-b border-soft pb-1">Geospatial Data</h3>
                  <div className="bg-bg rounded-lg border border-soft p-4 space-y-3">
                    <div className="flex items-start gap-2">
                       <MapPin size={16} className="text-primary shrink-0 mt-0.5" />
                       <div>
                         <div className="font-bold text-sm text-textDefault">{defect.campus_zones?.name || "Unmapped Zone"}</div>
                         <div className="text-xs text-text2 capitalize">{defect.category} &gt; {defect.defect_type}</div>
                       </div>
                    </div>
                    {defect.location_lat && defect.location_lng ? (
                      <div className="pt-3 border-t border-soft">
                        <div className="text-xs text-text3 font-mono mb-1">GPS: {defect.location_lat}, {defect.location_lng}</div>
                        <div className="text-xs text-text3 mb-2">{locationSourceLabel(defect.location_source)}</div>
                        <DirectionsButton
                          lat={defect.location_lat}
                          lng={defect.location_lng}
                          label={defect.title}
                          layout="block"
                          className="block w-full text-center text-xs bg-primary/10 text-primary hover:bg-primary hover:text-white transition-colors py-2 rounded font-bold"
                        >
                          Get directions
                        </DirectionsButton>
                      </div>
                    ) : (
                      <div className="pt-3 border-t border-soft">
                        <p className="text-xs text-text3">No GPS recorded for this defect.</p>
                      </div>
                    )}
                  </div>
               </div>

               <div>
                  <h3 className="text-xs font-mono uppercase tracking-wider text-text3 mb-3 border-b border-soft pb-1">Personnel Info</h3>
                  <div className="bg-bg rounded-lg border border-soft p-4 space-y-4">
                     <div>
                       <div className="text-[10px] text-text3 uppercase tracking-wider mb-1">Reported by</div>
                       <div className="text-sm font-semibold text-textDefault">
                         {defect.reporter?.full_name || "Unknown"}
                       </div>
                     </div>
                     {isAdminOrOwner(viewerRole) && (defect.reporter_name || defect.reporter_email || defect.reporter_phone) && (
                       <div className="rounded-lg border border-primary/25 bg-primary/5 p-3">
                         <div className="text-[10px] text-text3 uppercase tracking-wider mb-2">Reporter contact — owner/admin only</div>
                         <div className="space-y-1 text-sm text-textDefault">
                           {defect.reporter_name && <div className="font-semibold">{defect.reporter_name}</div>}
                           {defect.reporter_email && (
                             <div>
                               <a href={`mailto:${defect.reporter_email}`} className="text-primary hover:underline break-all">
                                 {defect.reporter_email}
                               </a>
                             </div>
                           )}
                           {defect.reporter_phone && (
                             <div>
                               <a href={`tel:${defect.reporter_phone.replace(/[^+0-9]/g, "")}`} className="text-primary hover:underline">
                                 {defect.reporter_phone}
                               </a>
                             </div>
                           )}
                         </div>
                       </div>
                     )}
                     <div>
                       <div className="text-[10px] text-text3 uppercase tracking-wider mb-1">Assigned Supervising Officer</div>
                       <div className="flex items-center gap-2">
                         <div className="w-6 h-6 rounded-full bg-primary/20 text-primary flex items-center justify-center text-xs font-bold border border-primary/30">
                           {defect.assignee?.full_name ? defect.assignee.full_name.charAt(0) : "?"}
                         </div>
                         <div>
                           <div className="text-sm font-semibold text-textDefault">
                             {defect.assignee?.full_name || "Unassigned"}
                           </div>
                           {defect.assignee?.role && (
                             <div className="text-xs capitalize text-text3">{defect.assignee.role.replace(/_/g, " ")}</div>
                           )}
                         </div>
                       </div>
                       {canReassign && (
                         <div className="mt-3 flex gap-2">
                           <select
                             value={reassignTo}
                             onChange={(e) => setReassignTo(e.target.value)}
                             aria-label="Reassign to officer"
                             className="min-w-0 flex-1 rounded-lg border border-soft bg-bg2 p-2 text-sm text-textDefault focus:border-primary focus:outline-none"
                           >
                             <option value="">Reassign to…</option>
                             {officers.map((o) => (
                               <option key={o.id} value={o.id}>{o.full_name} ({o.role.replace(/_/g, " ")})</option>
                             ))}
                           </select>
                           <button
                             type="button"
                             onClick={submitReassign}
                             disabled={!reassignTo || updating}
                             className="shrink-0 rounded-lg bg-primary/10 px-3 py-2 text-xs font-bold text-primary hover:bg-primary/20 transition-colors disabled:opacity-50"
                           >
                             <UserCog size={14} className="inline -mt-0.5 mr-1" />Assign
                           </button>
                         </div>
                       )}
                     </div>
                  </div>
               </div>

               <div>
                 <h3 className="text-xs font-mono uppercase tracking-wider text-text3 mb-3 border-b border-soft pb-1">Measurements</h3>
                 {defect.affected_area_sqm ? (
                   <div className="text-xl font-bold font-mono text-textDefault">{defect.affected_area_sqm} <span className="text-text3 text-sm">m²</span></div>
                 ) : (
                   <p className="text-sm text-text3">Affected area not recorded.</p>
                 )}
               </div>

               <div>
                 <h3 className="text-xs font-mono uppercase tracking-wider text-text3 mb-3 border-b border-soft pb-1 flex items-center gap-2">
                   <History size={14} /> Status History
                 </h3>
                 <DefectTimeline
                   entries={history}
                   createdAt={defect.created_at}
                   reporterName={defect.reporter?.full_name ?? null}
                 />
               </div>
            </div>

            {/* RIGHT COLUMN: Notes & Photos */}
            <div className="col-span-1 md:col-span-2 space-y-8">
               
               <div>
                  <h3 className="text-xs font-mono uppercase tracking-wider text-text3 mb-3 border-b border-soft pb-1 flex items-center gap-2">
                    <FileText size={14} /> Official Engineering Notes
                  </h3>
                  <div className="bg-bg border border-soft rounded-lg p-5">
                     <p className="text-text2 text-sm leading-relaxed whitespace-pre-wrap">
                       {defect.description}
                     </p>
                  </div>
               </div>

               <div>
                  <h3 className="text-xs font-mono uppercase tracking-wider text-text3 mb-3 border-b border-soft pb-1 flex items-center gap-2">
                    <Camera size={14} /> Photographic Evidence{defect.photos && defect.photos.length > 0 ? ` (${defect.photos.length})` : ""}
                  </h3>
                  
                  {defect.photos && defect.photos.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {defect.photos.map((url, i) => (
                        <a key={i} href={url} target="_blank" rel="noreferrer" className="relative block aspect-video rounded-lg border border-soft overflow-hidden bg-black group" aria-label={`Open photo ${i + 1} full size`}>
                          <Image src={url && url.includes('res.cloudinary.com') ? optimizeCloudinaryUrl(url) : url} alt={`Defect photo ${i + 1}`} fill className="object-cover group-hover:scale-105 transition-transform duration-500" />
                          <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-3 text-xs text-white/90 font-mono">
                            Photo {i + 1} — tap to open full size
                          </span>
                        </a>
                      ))}
                    </div>
                  ) : (
                    <div className="text-sm text-text3 italic p-8 text-center bg-bg rounded-lg border border-dashed border-soft">
                      No photographic evidence attached to this database record.
                    </div>
                  )}

                  {canAddPhotos && (
                    <div className="mt-4 rounded-lg border border-soft bg-bg p-4">
                      <p className="mb-3 text-sm font-bold text-textDefault">Add follow-up photos</p>
                      <div className="flex flex-wrap gap-3">
                        {newPhotoPreviews.map((preview, idx) => (
                          <div key={idx} className="relative h-20 w-20 overflow-hidden rounded-lg border border-soft bg-black">
                            <Image src={preview} alt={`New photo ${idx + 1}`} fill className="object-cover" />
                            <button
                              type="button"
                              aria-label={`Remove photo ${idx + 1}`}
                              onClick={() => {
                                URL.revokeObjectURL(newPhotoPreviews[idx]);
                                setNewPhotos((prev) => prev.filter((_, i) => i !== idx));
                                setNewPhotoPreviews((prev) => prev.filter((_, i) => i !== idx));
                              }}
                              className="absolute right-1 top-1 rounded-full bg-black/50 p-1 text-white hover:bg-danger"
                            >
                              <X size={12} />
                            </button>
                          </div>
                        ))}
                        {newPhotos.length < 4 && (
                          <label className="flex h-20 w-20 cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-soft text-text3 transition-colors hover:border-primary hover:text-primary">
                            <UploadCloud size={18} />
                            <span className="mt-1 text-[10px] font-mono uppercase">Upload</span>
                            <input
                              type="file"
                              accept="image/jpeg, image/png, image/webp"
                              multiple
                              className="hidden"
                              onChange={(e) => {
                                if (!e.target.files) return;
                                const files = Array.from(e.target.files).slice(0, 4 - newPhotos.length);
                                setNewPhotos((prev) => [...prev, ...files]);
                                setNewPhotoPreviews((prev) => [...prev, ...files.map((f) => URL.createObjectURL(f))]);
                                e.target.value = "";
                              }}
                            />
                          </label>
                        )}
                      </div>
                      {newPhotos.length > 0 && (
                        <button
                          type="button"
                          onClick={submitAddPhotos}
                          disabled={uploadingPhotos}
                          className="mt-3 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white hover:brightness-110 transition-colors disabled:opacity-50"
                        >
                          {uploadingPhotos ? "Uploading…" : `Add ${newPhotos.length} photo(s)`}
                        </button>
                      )}
                    </div>
                  )}
               </div>

               <div>
                  <h3 className="text-xs font-mono uppercase tracking-wider text-text3 mb-3 border-b border-soft pb-1 flex items-center gap-2">
                    <ClipboardList size={14} /> Field Assessments{assessments.length > 0 ? ` (${assessments.length})` : ""}
                  </h3>
                  {assessments.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-soft bg-bg p-5 text-sm italic text-text3">
                      No follow-up assessments yet — the original field notes above are the first record.
                    </p>
                  ) : (
                    <div className="space-y-4">
                      {assessments.map((a) => (
                        <div key={a.id} className="rounded-lg border border-soft bg-bg p-4">
                          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                            <span className="text-sm font-bold text-textDefault">{a.officerName ?? "Officer"}</span>
                            <span className="text-xs text-text3">
                              {new Date(a.assessment_date || a.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
                            </span>
                          </div>
                          <p className="whitespace-pre-wrap text-sm leading-relaxed text-text2">{a.field_notes}</p>
                          {a.recommendations ? (
                            <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-text2">
                              <span className="font-bold text-textDefault">Recommendations: </span>{a.recommendations}
                            </p>
                          ) : null}
                          {a.measurement_data?.affected_area ? (
                            <p className="mt-2 text-xs font-mono text-text3">Affected area measured: {a.measurement_data.affected_area} m²</p>
                          ) : null}
                          {a.photos && a.photos.length > 0 && (
                            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                              {a.photos.map((url, i) => (
                                <a key={i} href={url} target="_blank" rel="noreferrer" className="relative block aspect-square overflow-hidden rounded-lg border border-soft bg-black">
                                  <Image src={url.includes("res.cloudinary.com") ? optimizeCloudinaryUrl(url) : url} alt={`Assessment photo ${i + 1}`} fill className="object-cover" />
                                </a>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  {canAssess && !asmtOpen && (
                    <button
                      type="button"
                      onClick={() => setAsmtOpen(true)}
                      className="mt-4 inline-flex items-center gap-2 rounded-lg border border-soft px-4 py-2 text-sm font-bold text-textDefault hover:border-primary hover:text-primary transition-colors"
                    >
                      <Plus size={15} /> Record follow-up assessment
                    </button>
                  )}
                  {asmtOpen && (
                    <div className="mt-4 space-y-4 rounded-lg border border-soft bg-bg p-4">
                      <div>
                        <label htmlFor="asmt-notes" className="mb-1 block text-xs font-bold uppercase tracking-wider text-text3">Field notes *</label>
                        <textarea id="asmt-notes" rows={4} maxLength={4000} value={asmtNotes} onChange={(e) => setAsmtNotes(e.target.value)} placeholder="What did you find on this visit?" className="w-full resize-none rounded-lg border border-soft bg-bg2 p-3 text-sm text-textDefault placeholder-text3 focus:border-primary focus:outline-none" />
                      </div>
                      <div>
                        <label htmlFor="asmt-recommendations" className="mb-1 block text-xs font-bold uppercase tracking-wider text-text3">Recommendations</label>
                        <textarea id="asmt-recommendations" rows={2} maxLength={2000} value={asmtRecommendations} onChange={(e) => setAsmtRecommendations(e.target.value)} placeholder="What should happen next?" className="w-full resize-none rounded-lg border border-soft bg-bg2 p-3 text-sm text-textDefault placeholder-text3 focus:border-primary focus:outline-none" />
                      </div>
                      <div>
                        <label htmlFor="asmt-area" className="mb-1 block text-xs font-bold uppercase tracking-wider text-text3">Affected area (m²)</label>
                        <input id="asmt-area" type="number" step="0.1" min="0" value={asmtArea} onChange={(e) => setAsmtArea(e.target.value)} placeholder="Leave blank if not re-measured" className="w-full rounded-lg border border-soft bg-bg2 p-3 text-sm text-textDefault placeholder-text3 focus:border-primary focus:outline-none" />
                      </div>
                      <div>
                        <span className="mb-1 block text-xs font-bold uppercase tracking-wider text-text3">Photos ({asmtPhotos.length}/4)</span>
                        <div className="flex flex-wrap gap-3">
                          {asmtPhotoPreviews.map((preview, idx) => (
                            <div key={idx} className="relative h-20 w-20 overflow-hidden rounded-lg border border-soft bg-black">
                              <Image src={preview} alt={`Assessment photo ${idx + 1}`} fill className="object-cover" />
                              <button
                                type="button"
                                aria-label={`Remove photo ${idx + 1}`}
                                onClick={() => {
                                  URL.revokeObjectURL(asmtPhotoPreviews[idx]);
                                  setAsmtPhotos((prev) => prev.filter((_, i) => i !== idx));
                                  setAsmtPhotoPreviews((prev) => prev.filter((_, i) => i !== idx));
                                }}
                                className="absolute right-1 top-1 rounded-full bg-black/50 p-1 text-white hover:bg-danger"
                              >
                                <X size={12} />
                              </button>
                            </div>
                          ))}
                          {asmtPhotos.length < 4 && (
                            <label className="flex h-20 w-20 cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-soft text-text3 transition-colors hover:border-primary hover:text-primary">
                              <UploadCloud size={18} />
                              <span className="mt-1 text-[10px] font-mono uppercase">Upload</span>
                              <input
                                type="file"
                                accept="image/jpeg, image/png, image/webp"
                                multiple
                                className="hidden"
                                onChange={(e) => {
                                  if (!e.target.files) return;
                                  const files = Array.from(e.target.files).slice(0, 4 - asmtPhotos.length);
                                  setAsmtPhotos((prev) => [...prev, ...files]);
                                  setAsmtPhotoPreviews((prev) => [...prev, ...files.map((f) => URL.createObjectURL(f))]);
                                  e.target.value = "";
                                }}
                              />
                            </label>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-3">
                        <button type="button" onClick={submitAssessment} disabled={updating} className="rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white hover:brightness-110 transition-colors disabled:opacity-50">
                          {updating ? "Saving…" : "Save assessment"}
                        </button>
                        <button type="button" onClick={() => setAsmtOpen(false)} className="rounded-lg border border-soft px-4 py-2 text-sm font-bold text-textDefault hover:border-text3 transition-colors">
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
               </div>

               <div>
                  <button
                    type="button"
                    onClick={() => setCommentsOpen((open) => !open)}
                    className="mb-3 flex w-full items-center justify-between border-b border-soft pb-1 text-left"
                  >
                    <span className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-text3">
                      <MessageSquare size={14} /> Discussion{comments.length > 0 ? ` (${comments.length})` : ""}
                    </span>
                    {commentsOpen ? <ChevronUp size={14} className="text-text3" /> : <ChevronDown size={14} className="text-text3" />}
                  </button>
                  {commentsOpen && (
                    <>
                      {comments.length === 0 ? (
                        <p className="rounded-lg border border-dashed border-soft bg-bg p-5 text-sm italic text-text3">
                          No comments yet — members can discuss this defect here. Member comments stay
                          private to members; comments posted on the public issue page show here marked Public.
                        </p>
                      ) : (
                        <div className="space-y-4">
                          {comments.map((c) => {
                            const canManageComment = viewerId === c.author_id || isAdminOrOwner(viewerRole);
                            const canHideComment = isMemberAuthor(viewerRole) && c.isPublic;
                            const chunks = chunkCommentBody(c.body);
                            const shown = Math.min(visibleChunks[c.id] ?? 1, chunks.length);
                            const fullyShown = shown >= chunks.length;
                            return (
                              <div key={c.id} className={`rounded-lg border p-4 ${c.isHidden ? "border-warning/40 bg-warning/5" : "border-soft bg-bg"}`}>
                                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                                  <span className="flex flex-wrap items-center gap-2">
                                    <span className="text-sm font-bold text-textDefault">{c.authorName ?? "Visitor"}</span>
                                    {c.authorRole && <RoleBadge role={c.authorRole} />}
                                    {c.isPublic && (
                                      <span className="rounded border border-accent/40 bg-accent/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-accent">
                                        Public
                                      </span>
                                    )}
                                    {c.isHidden && (
                                      <span className="rounded border border-warning/40 bg-warning/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-warning">
                                        Hidden
                                      </span>
                                    )}
                                  </span>
                                  <span className="flex items-center gap-1">
                                    <span className="text-xs text-text3" title={new Date(c.created_at).toLocaleString()}>
                                      {formatDistanceToNow(new Date(c.created_at), { addSuffix: true })}
                                      {c.updated_at !== c.created_at ? " · edited" : ""}
                                    </span>
                                    {/* Comment actions live under a vertical 3-dot menu — no
                                        Edit/Hide/Delete button sits on the card. The menu
                                        only appears when this member has an action here. */}
                                    {(canManageComment || canHideComment) && (
                                      <span className="relative">
                                        <button
                                          type="button"
                                          onClick={() => setOpenMenuId(openMenuId === c.id ? null : c.id)}
                                          aria-label="Comment options"
                                          aria-haspopup="menu"
                                          aria-expanded={openMenuId === c.id}
                                          className="inline-flex items-center rounded p-1 text-text3 transition-colors hover:bg-bg2 hover:text-primary"
                                        >
                                          <EllipsisVertical size={16} />
                                        </button>
                                        {openMenuId === c.id && (
                                          <>
                                            <button
                                              type="button"
                                              aria-hidden="true"
                                              tabIndex={-1}
                                              onClick={() => setOpenMenuId(null)}
                                              className="fixed inset-0 z-10 cursor-default"
                                            />
                                            <div
                                              role="menu"
                                              className="absolute right-0 z-20 mt-1 w-40 overflow-hidden rounded-lg border border-soft bg-bg py-1 shadow-lg"
                                            >
                                              {viewerId === c.author_id && (
                                                <button
                                                  type="button"
                                                  role="menuitem"
                                                  onClick={() => {
                                                    setOpenMenuId(null);
                                                    setEditingCommentId(c.id);
                                                    setEditCommentBody(c.body);
                                                  }}
                                                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-bold text-textDefault transition-colors hover:bg-bg2"
                                                >
                                                  <Pencil size={12} /> Edit
                                                </button>
                                              )}
                                              {canHideComment && (
                                                <button
                                                  type="button"
                                                  role="menuitem"
                                                  onClick={() => {
                                                    setOpenMenuId(null);
                                                    toggleHideComment(c);
                                                  }}
                                                  disabled={hideBusyId === c.id}
                                                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-bold text-textDefault transition-colors hover:bg-bg2 disabled:opacity-50"
                                                >
                                                  <EyeOff size={12} /> {c.isHidden ? "Unhide" : "Hide"}
                                                </button>
                                              )}
                                              {canManageComment && (
                                                <button
                                                  type="button"
                                                  role="menuitem"
                                                  onClick={() => {
                                                    setOpenMenuId(null);
                                                    setCommentToDelete(c.id);
                                                  }}
                                                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-bold text-danger transition-colors hover:bg-bg2"
                                                >
                                                  <Trash2 size={12} /> Delete
                                                </button>
                                              )}
                                            </div>
                                          </>
                                        )}
                                      </span>
                                    )}
                                  </span>
                                </div>
                                {c.parentCommentId && (
                                  <p className="mb-1 text-xs font-semibold text-primary">
                                    Replying to @
                                    {comments.find((p) => p.id === c.parentCommentId)?.authorName ?? "…"}
                                  </p>
                                )}
                                {editingCommentId === c.id ? (
                                  <div>
                                    <textarea
                                      rows={3}
                                      maxLength={2000}
                                      value={editCommentBody}
                                      onChange={(e) => setEditCommentBody(e.target.value)}
                                      className="w-full resize-none rounded-lg border border-soft bg-bg2 p-3 text-sm text-textDefault focus:border-primary focus:outline-none"
                                    />
                                    <div className="mt-2 flex flex-wrap gap-2">
                                      <button
                                        type="button"
                                        onClick={() => saveEditComment(c.id)}
                                        disabled={savingComment}
                                        className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white hover:brightness-110 transition-colors disabled:opacity-50"
                                      >
                                        {savingComment ? "Saving…" : "Save"}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => { setEditingCommentId(null); setEditCommentBody(""); }}
                                        className="rounded-lg border border-soft px-3 py-1.5 text-xs font-bold text-textDefault hover:border-text3 transition-colors"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  </div>
                                ) : (
                                  <>
                                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-text2">
                                      {chunks.slice(0, shown).join("")}
                                    </p>
                                    {chunks.length > 1 && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setVisibleChunks((prev) => ({
                                            ...prev,
                                            [c.id]: fullyShown ? 1 : shown + 1,
                                          }))
                                        }
                                        className="mt-1 text-xs font-bold text-primary transition-colors hover:text-primary/80"
                                      >
                                        {fullyShown ? "Show less" : "Read more"}
                                      </button>
                                    )}
                                  </>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                      <div className="mt-4 rounded-lg border border-soft bg-bg p-4">
                        <label htmlFor="new-comment" className="mb-1 block text-xs font-bold uppercase tracking-wider text-text3">Add a comment</label>
                        <textarea
                          id="new-comment"
                          rows={3}
                          maxLength={2000}
                          value={commentDraft}
                          onChange={(e) => setCommentDraft(e.target.value)}
                          placeholder="Share an update, ask a question, or note what you saw on site…"
                          className="w-full resize-none rounded-lg border border-soft bg-bg2 p-3 text-sm text-textDefault placeholder-text3 focus:border-primary focus:outline-none"
                        />
                        <div className="mt-3 flex items-center justify-between gap-3">
                          <span className="text-xs text-text3">{commentDraft.length}/2000</span>
                          <button
                            type="button"
                            onClick={submitComment}
                            disabled={postingComment || !commentDraft.trim()}
                            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white hover:brightness-110 transition-colors disabled:opacity-50"
                          >
                            <Send size={14} /> {postingComment ? "Posting…" : "Post comment"}
                          </button>
                        </div>
                      </div>
                    </>
                  )}
               </div>

               {linkedEvidence.length > 0 && (
                 <div>
                   <h3 className="text-xs font-mono uppercase tracking-wider text-text3 mb-3 border-b border-soft pb-1 flex items-center gap-2">
                     <Camera size={14} /> Linked Repair Evidence
                   </h3>
                   <div className="space-y-4">
                     {linkedEvidence.map((item) => (
                       <div key={item.id} className="rounded-lg border border-soft bg-bg p-4">
                         <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                           <h4 className="text-sm font-bold text-textDefault">{item.title}</h4>
                           <a href={`/evidence#evidence-${item.id}`} className="text-xs font-semibold text-accent hover:text-accent2">
                             View in the evidence gallery →
                           </a>
                         </div>
                         <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                           <div>
                             <span className="mb-1.5 block text-[10px] font-mono uppercase tracking-wider text-text3">Before</span>
                             <div className="relative aspect-[4/3] overflow-hidden rounded-md border border-soft bg-black">
                               <Image src={item.before_image_url && item.before_image_url.includes('res.cloudinary.com') ? optimizeCloudinaryUrl(item.before_image_url) : item.before_image_url} alt={`${item.title} before`} fill className="object-cover" />
                             </div>
                             {item.before_caption ? (
                               <p className="mt-1.5 text-xs leading-relaxed text-text2">{item.before_caption}</p>
                             ) : null}
                           </div>
                           <div>
                             <span className="mb-1.5 block text-[10px] font-mono uppercase tracking-wider text-text3">After</span>
                             {item.after_image_url ? (
                               <div className="relative aspect-[4/3] overflow-hidden rounded-md border border-soft bg-black">
                                 <Image src={item.after_image_url.includes('res.cloudinary.com') ? optimizeCloudinaryUrl(item.after_image_url) : item.after_image_url} alt={`${item.title} after`} fill className="object-cover" />
                               </div>
                             ) : (
                               <div className="flex aspect-[4/3] w-full items-center justify-center rounded-md border border-dashed border-soft bg-bg3 text-xs text-text3">
                                 After photo pending
                               </div>
                             )}
                             {item.after_caption ? (
                               <p className="mt-1.5 text-xs leading-relaxed text-text2">{item.after_caption}</p>
                             ) : null}
                           </div>
                         </div>
                         <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-text2">{item.description}</p>
                       </div>
                     ))}
                   </div>
                 </div>
               )}

            </div>
         </div>
         
         {/* FOOTER ACTIONS */}
         <div className="p-6 bg-bg border-t border-soft flex flex-col sm:flex-row items-center justify-between gap-4">
           <div className="text-xs text-text3 font-mono flex items-center gap-2">
             <AlertTriangle size={14} className="text-warning"/>
             This structural data is confidential FUTA infrastructure data.
           </div>
           
           {canChangeStatus ? (
             pendingStatus ? (
               <div className="w-full max-w-md rounded-lg border border-soft bg-bg2 p-4">
                 <p className="mb-2 text-sm font-bold text-textDefault">
                   Move to {STATUS_LABEL[pendingStatus] ?? pendingStatus.replace(/_/g, " ")} — add a note
                 </p>
                 <textarea
                   rows={2}
                   maxLength={500}
                   value={statusNote}
                   onChange={(e) => setStatusNote(e.target.value)}
                   placeholder="Why is this status changing? e.g. Site visit done, measurements confirm the wall is stable."
                   className="w-full resize-none rounded-lg border border-soft bg-bg p-3 text-sm text-textDefault placeholder-text3 focus:border-primary focus:outline-none"
                 />
                 <div className="mt-3 flex flex-wrap gap-2">
                   <button
                     type="button"
                     onClick={confirmStatusChange}
                     disabled={updating || !statusNote.trim()}
                     className="rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white hover:brightness-110 transition-colors disabled:opacity-50"
                   >
                     {updating ? "Saving…" : "Confirm status change"}
                   </button>
                   <button
                     type="button"
                     onClick={() => { setPendingStatus(null); setStatusNote(""); }}
                     className="rounded-lg border border-soft px-4 py-2 text-sm font-bold text-textDefault hover:border-text3 transition-colors"
                   >
                     Cancel
                   </button>
                 </div>
               </div>
             ) : (
               <div className="flex flex-wrap gap-3">
                 <button 
                   onClick={() => setPendingStatus('assessed')}
                   disabled={updating || defect.status === 'assessed'}
                   className="px-4 py-2 bg-primary/10 border border-primary/20 hover:border-primary hover:text-primary text-primary text-sm font-bold rounded-lg transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                 >
                   <Activity size={16}/> Under Assessment
                 </button>
                 <button 
                   onClick={() => setPendingStatus('escalated')}
                   disabled={updating || defect.status === 'escalated'}
                   className="px-4 py-2 bg-danger/10 border border-danger/20 hover:border-danger hover:text-danger text-danger text-sm font-bold rounded-lg transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                 >
                   <ArrowUpCircle size={16}/> Escalate
                 </button>
                 <button 
                   onClick={() => setPendingStatus('acknowledged_by_works')}
                   disabled={updating || defect.status === 'acknowledged_by_works'}
                   className="px-4 py-2 bg-accent/10 border border-accent/20 hover:border-accent hover:text-accent text-accent text-sm font-bold rounded-lg transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                 >
                   <Wrench size={16}/> Notify Works
                 </button>
                 {defect.status === 'resolved' && (
                   <button
                     onClick={() => setPendingStatus('reported')}
                     disabled={updating}
                     className="px-4 py-2 bg-warning/10 border border-warning/20 hover:border-warning hover:text-warning text-warning text-sm font-bold rounded-lg transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                   >
                     <ArrowUpCircle size={16}/> Reopen
                   </button>
                 )}
                 <button 
                   onClick={() => setPendingStatus('resolved')}
                   disabled={updating || defect.status === 'resolved'}
                   className="px-4 py-2 bg-success/10 border border-success/20 hover:border-success hover:text-success text-success text-sm font-bold rounded-lg transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                 >
                   <CheckCircle size={16}/> Mark Resolved
                 </button>
               </div>
             )
           ) : (
             <p className="max-w-md text-xs leading-relaxed text-text3">
               Status changes are limited to field officers, technical officers, Works and admins — your role ({viewerRole ?? "unknown"}) can view this defect but not move it.
             </p>
           )}
         </div>
      </div>

      {/* Previous / Next in the list's order (newest first) — walk the
          queue without going back to the list and re-finding the next row. */}
      {(prevDefectId || nextDefectId) && (
        <nav aria-label="Browse defects" className="mt-8 flex items-center justify-between gap-3 border-t border-soft pt-5">
          {prevDefectId ? (
            <Link href={`/dashboard/defects/${prevDefectId}`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline">
              ← Previous
            </Link>
          ) : (
            <span />
          )}
          {nextDefectId ? (
            <Link href={`/dashboard/defects/${nextDefectId}`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline">
              Next →
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}

      <ConfirmDialog
        open={commentToDelete !== null}
        title="Delete this comment?"
        description="The comment will be removed from the discussion. This cannot be undone."
        confirmLabel="Yes, delete"
        busy={deletingComment}
        onConfirm={() => {
          const id = commentToDelete;
          if (id) void deleteComment(id);
        }}
        onClose={() => setCommentToDelete(null)}
      />
      <ConfirmDialog
        open={confirmDeleteDefectOpen}
        title="Delete this defect?"
        description="This permanently removes the defect from the tracker and the map, along with its public comments, status history and assessments. Evidence linked to it is kept but unlinked. This cannot be undone."
        confirmLabel="Yes, delete"
        busy={deletingDefect}
        onConfirm={() => void deleteDefect()}
        onClose={() => setConfirmDeleteDefectOpen(false)}
      />
    </div>
  );
}
