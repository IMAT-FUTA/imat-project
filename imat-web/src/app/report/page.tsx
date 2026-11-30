"use client";

import { useState, FormEvent, useEffect, ChangeEvent, useCallback, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import { AlertTriangle, Camera, Check, CheckCircle, ClipboardList, Copy, Crosshair, ShieldCheck, Trash2, UploadCloud, X } from "lucide-react";
import { clearTrackedReport, rememberTrackedReport } from "@/lib/trackedReport";
import { isWithinReporterDeleteWindow } from "@/lib/defectDeleteWindow";
import { createSupabaseClient } from "@/lib/supabase/client";
import { toast } from "react-hot-toast";
import Image from "next/image";
import { enqueueReportUpload, getQueuedUploadCount, QueuedReportPayload, setTurnstileTokenForNextQueuedUpload } from "@/lib/reportUploadQueue";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import { sanitizeMultilineText, sanitizePlainText } from "@/lib/inputSanitizer";
import { platformPublicId, validateImageFile } from "@/lib/validateImageFile";
import { findSimilarDefects, type SimilarCandidate, type SimilarMatch } from "@/lib/defects/findSimilar";
import TurnstileWidget from "@/components/security/TurnstileWidget";
import { useTheme } from "@/components/ThemeProvider";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import DraftResumeBanner from "@/components/ui/DraftResumeBanner";
import { formatDraftTime } from "@/lib/drafts";
import { decideReportDraftRestore, draftHasContent } from "@/lib/reportDraft";
import { severityLabel } from "@/lib/severity";
import { boardCategory } from "@/lib/defects";
import { locationSourceLabel } from "@/lib/landmarks";
import { TURNSTILE_DEV_BYPASS_TOKEN, isTurnstileDevBypassEnabled } from "@/lib/turnstile";
import type { PickedLocation } from "@/components/map/LocationPicker";

// Leaflet needs the browser — the picker is loaded client-only.
const LocationPicker = dynamic(() => import("@/components/map/LocationPicker"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[300px] w-full items-center justify-center rounded-lg border border-soft bg-bg2 font-mono text-sm text-text3">
      Loading map…
    </div>
  ),
});

type Zone = { id: string; name: string };
const UPLOAD_SYNC_TAG = "imat-report-upload-sync";
const REPORT_DRAFT_KEY = "imat_public_report_draft_v1";

type ReportDraft = {
  title: string;
  category: string;
  defect_type: string;
  severity: string;
  campus_zone_id: string;
  affected_area_sqm: string;
  description: string;
  location_lat: number | null;
  location_lng: number | null;
  // 'gps' = reporter stood at the defect (exact); 'map_pick' = pin placed
  // by hand on the map (approximate). Null when no pin was placed.
  location_source: "gps" | "map_pick" | null;
  // Optional — only used so IMAT can follow up. Never shown publicly.
  reporter_name: string;
  reporter_email: string;
  reporter_phone: string;
};

const DEFAULT_DRAFT: ReportDraft = {
  title: "",
  category: "road",
  defect_type: "",
  severity: "",
  campus_zone_id: "",
  affected_area_sqm: "",
  description: "",
  location_lat: null,
  location_lng: null,
  location_source: null,
  reporter_name: "",
  reporter_email: "",
  reporter_phone: "",
};

const DEFECT_TYPES: Record<string, string[]> = {
  road: ["Pothole", "Edge Bleeding", "Surface Cracking", "Washed Out", "Other"],
  walkway: ["Cracked Concrete", "Broken Interlock", "Uneven Surface", "Muddy Pooling", "Other"],
  drainage: ["Blocked/Silted", "Broken Slab", "Collapsed Wall", "Overgrown Vegetation", "Other"],
  structure: ["Wall Crack", "Roof Leak", "Broken Window", "Plumbing Leak", "Other"],
  other: ["Vegetation Overgrowth", "Electrical Hazard", "Signage Broken", "Other"],
};

export default function ReportPage() {
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isUploadingPhotos, setIsUploadingPhotos] = useState(false);
  const [pendingQueuedReports, setPendingQueuedReports] = useState(0);
  const [needsVerificationToResume, setNeedsVerificationToResume] = useState(false);
  const [zones, setZones] = useState<Zone[]>([]);
  const [zonesError, setZonesError] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [turnstileKey, setTurnstileKey] = useState(0);
  // The Turnstile widget's own "auto" theme follows the OS, not the site's
  // theme toggle — pass the site's resolved theme so the widget goes dark
  // when the site does (and switches live with the toggle).
  const { resolvedTheme } = useTheme();
  const [draft, setDraft] = useState<ReportDraft>(DEFAULT_DRAFT);
  const [selectedPhotos, setSelectedPhotos] = useState<File[]>([]);
  const [photoPreviews, setPhotoPreviews] = useState<string[]>([]);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const prefillApplied = useRef(false);
  // The autosave must not run before the mount restore has decided what
  // to do with a stored draft — otherwise it would overwrite a stale
  // draft with the empty form before the visitor can resume it.
  const draftRestoreDoneRef = useRef(false);
  // Set while an expired draft is awaiting the visitor's Resume /
  // Discard choice. The autosave below runs in the same mount commit,
  // after the restore effect — without this guard it would overwrite
  // the stored expired draft with the (still empty) form before the
  // visitor can resume it, so a reload would lose the draft entirely.
  const expiredOfferPendingRef = useRef(false);
  // Set on a successful online submit — the panel below shows the report
  // ID so the visitor can track it. It survives the form being cleared.
  const [submittedDefectId, setSubmittedDefectId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  // Category + zone of the just-submitted report, so "Report another
  // issue" reopens the form with them kept.
  const [lastCategoryZone, setLastCategoryZone] = useState<{ category: string; campus_zone_id: string } | null>(null);
  // Draft restore notice: a saved draft is offered back, never applied
  // silently when it is stale — and photos are never in the draft, so a
  // restored draft always warns they must be re-attached.
  const [draftNotice, setDraftNotice] = useState<{ savedAt: number; expired: boolean } | null>(null);
  const [pendingDraft, setPendingDraft] = useState<ReportDraft | null>(null);
  // Reporter self-delete (10-minute window): the token returned at submit
  // time, and when the report was submitted. The button lives on the
  // confirmation panel below and disappears once the window closes; the
  // server enforces the real window from the defect's created_at.
  const [submittedDeleteToken, setSubmittedDeleteToken] = useState<string | null>(null);
  const [submittedAt, setSubmittedAt] = useState<number | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deletingReport, setDeletingReport] = useState(false);
  // Read-only review before submitting: the form sections swap for a
  // summary; the form element, Turnstile box and submit path stay the
  // same, so reviewing never bypasses the bot check.
  const [showReview, setShowReview] = useState(false);
  // Re-render every 30s while the confirmation panel is up, so the
  // delete button disappears when its 10 minutes run out.
  const [, setNowTick] = useState(0);
  useEffect(() => {
    if (!submittedDefectId) return;
    const timer = window.setInterval(() => setNowTick((t) => t + 1), 30_000);
    return () => window.clearInterval(timer);
  }, [submittedDefectId]);

  // What the review needs before "Submit this report" can run — the same
  // minimums the server enforces (title 3+, type picked, severity 1–5,
  // description 10+). Missing fields are listed in the review instead of
  // blocking the reporter from reading it.
  const reviewMissing: string[] = [];
  if (draft.title.trim().length < 3) reviewMissing.push("a title");
  if (!draft.defect_type) reviewMissing.push("a defect type");
  const reviewSeverity = Number.parseInt(draft.severity, 10);
  if (!draft.severity || Number.isNaN(reviewSeverity) || reviewSeverity < 1 || reviewSeverity > 5) reviewMissing.push("a severity level");
  if (draft.description.trim().length < 10) reviewMissing.push("a description");
  const draftSubmittable = reviewMissing.length === 0;
  const deleteWindowOpen =
    submittedDeleteToken !== null &&
    submittedAt !== null &&
    isWithinReporterDeleteWindow(new Date(submittedAt).toISOString());

  const copyTrackingId = async () => {
    if (!submittedDefectId) return;
    try {
      await navigator.clipboard.writeText(submittedDefectId);
      setCopiedId(true);
      toast.success("Tracking ID copied.");
      window.setTimeout(() => setCopiedId(false), 2000);
    } catch {
      toast.error("Copy failed — select the ID and copy it by hand.");
    }
  };

  // Duplicate warning: similar open defects in the same zone — same
  // category matches on type or title; a similar title also matches
  // across categories (see lib/defects/findSimilar.ts).
  const [similar, setSimilar] = useState<SimilarMatch[]>([]);
  const [similarDismissed, setSimilarDismissed] = useState(false);

  useEffect(() => {
    if (draft.title.trim().length < 4) {
      setSimilar([]);
      return;
    }
    setSimilarDismissed(false);
    const timer = window.setTimeout(async () => {
      const supabase = createSupabaseClient();
      let query = supabase
        .from("defects")
        .select("id, title, category, defect_type, status, campus_zone_id, campus_zones(name)")
        .neq("status", "resolved")
        .order("created_at", { ascending: false })
        .limit(10);
      if (draft.campus_zone_id) query = query.eq("campus_zone_id", draft.campus_zone_id);
      const { data } = await query;
      const candidates = ((data ?? []) as unknown as Array<Omit<SimilarCandidate, "zoneName"> & { campus_zones: { name: string } | null }>).map((d) => ({
        ...d,
        zoneName: d.campus_zones?.name ?? null,
      }));
      setSimilar(
        findSimilarDefects(
          {
            title: draft.title,
            category: draft.category,
            defect_type: draft.defect_type,
            campus_zone_id: draft.campus_zone_id || null,
          },
          candidates,
        ),
      );
    }, 500);
    return () => window.clearTimeout(timer);
  }, [draft.title, draft.category, draft.defect_type, draft.campus_zone_id]);

  const category = draft.category;

  const refreshQueuedReportCount = useCallback(async () => {
    const count = await getQueuedUploadCount().catch(() => 0);
    setPendingQueuedReports(count);
    setNeedsVerificationToResume(count > 0);
  }, []);

  const supportsBackgroundSync = useCallback(() => {
    return typeof window !== "undefined" && "serviceWorker" in navigator;
  }, []);

  const registerAndScheduleBackgroundSync = useCallback(async (): Promise<boolean> => {
    if (!supportsBackgroundSync()) return false;

    try {
      await navigator.serviceWorker.register("/upload-sync-sw.js");

      const registration = await navigator.serviceWorker.ready;
      if (!registration.active) {
        return false;
      }

      if ("sync" in registration) {
        const syncManager = (registration as ServiceWorkerRegistration & {
          sync: { register: (tag: string) => Promise<void> };
        }).sync;

        try {
          await syncManager.register(UPLOAD_SYNC_TAG);
        } catch (error) {
          if (error instanceof DOMException && error.name === "InvalidStateError") {
            await new Promise((resolve) => window.setTimeout(resolve, 300));
            await syncManager.register(UPLOAD_SYNC_TAG);
          } else {
            throw error;
          }
        }
      }

      registration.active.postMessage({ type: "PROCESS_UPLOAD_QUEUE" });

      return true;
    } catch {
      console.error("Failed to register background sync.");
      return false;
    }
  }, [supportsBackgroundSync]);

  useEffect(() => {
    const fetchZones = async () => {
      const supabase = createSupabaseClient();
      const { data, error } = await supabase.from('campus_zones').select('id, name');
      if (data && !error) {
        setZones(data);
      } else {
        setZonesError(true);
      }
    };
    fetchZones();
  }, []);

  useEffect(() => {
    void refreshQueuedReportCount();
  }, [refreshQueuedReportCount]);

  // Draft restore decision lives in lib/reportDraft.ts (pure, so the
  // expiry branch can be run in Node) — the stored shape is
  // { savedAt, data }; a pre-batch draft (bare form values) is read as
  // a fresh draft with an unknown save time.
  const applyStoredDraft = (data: Partial<ReportDraft>) => {
    setDraft((prev) => ({
      ...prev,
      ...data,
    }));
  };

  useEffect(() => {
    if (typeof window === "undefined") return;

    try {
      const savedDraft = window.localStorage.getItem(REPORT_DRAFT_KEY);
      if (!savedDraft) {
        draftRestoreDoneRef.current = true;
        return;
      }

      const decision = decideReportDraftRestore(savedDraft, DEFAULT_DRAFT, Date.now());
      if (decision.kind === "none") {
        window.localStorage.removeItem(REPORT_DRAFT_KEY);
        draftRestoreDoneRef.current = true;
        return;
      }
      if (decision.kind === "offer-expired") {
        // Stale draft: offer it, do not apply it silently.
        expiredOfferPendingRef.current = true;
        setPendingDraft({ ...DEFAULT_DRAFT, ...decision.data });
        setDraftNotice({ savedAt: decision.savedAt, expired: true });
        draftRestoreDoneRef.current = true;
        return;
      }
      applyStoredDraft(decision.data);
      setDraftNotice({ savedAt: decision.savedAt ?? Date.now(), expired: false });
      toast("Restored your saved draft.");
    } catch {
      console.error("Failed to restore report draft.");
    }
    draftRestoreDoneRef.current = true;
    // Runs once on mount; applyStoredDraft is a stable setState wrapper.
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!draftRestoreDoneRef.current) return;
    // An expired draft is awaiting the visitor's choice — do not
    // overwrite it with the (still empty) form.
    if (expiredOfferPendingRef.current) return;
    window.localStorage.setItem(
      REPORT_DRAFT_KEY,
      JSON.stringify({ savedAt: Date.now(), data: draft }),
    );
  }, [draft]);

  useEffect(() => {
    return () => {
      photoPreviews.forEach((preview) => URL.revokeObjectURL(preview));
    };
  }, [photoPreviews]);

  // "Report a similar issue" from an issue page pre-fills the form via
  // ?category=&zone=&title=, and a map landmark popup via
  // ?lat=&lng=&landmark=. They run once the zones have loaded so the zone
  // id can be validated, and they win over a restored draft.
  useEffect(() => {
    if (prefillApplied.current || typeof window === "undefined") return;
    if (zones.length === 0 && !zonesError) return;
    const params = new URLSearchParams(window.location.search);
    const preCategory = params.get("category") ?? "";
    const preZone = params.get("zone") ?? "";
    const preTitle = params.get("title") ?? "";
    const preLatRaw = params.get("lat");
    const preLngRaw = params.get("lng");
    // Number(null) is 0 — reading the params straight into Number()
    // made a visit with NO lat/lng look like a pin at 0, 0, so this
    // effect overwrote a restored draft's real location (and the
    // autosave then persisted the 0, 0). Absent params must be NaN.
    const preLat = preLatRaw === null ? Number.NaN : Number(preLatRaw);
    const preLng = preLngRaw === null ? Number.NaN : Number(preLngRaw);
    const preLandmark = params.get("landmark") ?? "";
    if (!preCategory && !preZone && !preTitle && !preLandmark && !Number.isFinite(preLat)) {
      prefillApplied.current = true;
      return;
    }
    prefillApplied.current = true;
    setDraft((prev) => ({
      ...prev,
      ...(preCategory && DEFECT_TYPES[preCategory] ? { category: preCategory } : {}),
      ...(preZone && zones.some((z) => z.id === preZone) ? { campus_zone_id: preZone } : {}),
      ...(preTitle ? { title: preTitle.slice(0, 80) } : {}),
      ...(Number.isFinite(preLat) && Number.isFinite(preLng) && preLat >= -90 && preLat <= 90 && preLng >= -180 && preLng <= 180
        ? { location_lat: preLat, location_lng: preLng, location_source: "map_pick" as const }
        : {}),
      ...(preLandmark && !prev.description.trim()
        ? { description: `Near ${preLandmark}. ` }
        : {}),
    }));
    toast("Prefilled from the issue you were viewing — edit anything that differs.");
  }, [zones, zonesError]);

  useEffect(() => {
    const allowedDefectTypes = DEFECT_TYPES[category] || [];
    // Never silently default to the first type (it used to submit
    // "Pothole" for reporters who never noticed). A type that does not
    // belong to the current category is cleared, so the placeholder
    // shows and the reporter picks the right one.
    if (draft.defect_type && !allowedDefectTypes.includes(draft.defect_type)) {
      setDraft((prev) => ({ ...prev, defect_type: "" }));
    }
  }, [category, draft.defect_type]);

  useEffect(() => {
    if (!("serviceWorker" in navigator) || !("SyncManager" in window)) {
      return;
    }

    const handleServiceWorkerMessage = (event: MessageEvent) => {
      if (event.data?.type === "REPORT_UPLOAD_SYNC_SUCCESS") {
        toast.success("Queued report uploaded successfully.");
        void refreshQueuedReportCount();
      }

      if (event.data?.type === "REPORT_UPLOAD_SYNC_NEEDS_VERIFICATION") {
        setNeedsVerificationToResume(true);
        void refreshQueuedReportCount();
      }

      if (event.data?.type === "REPORT_UPLOAD_SYNC_PENDING") {
        void refreshQueuedReportCount();
      }
    };

    const handleOnline = () => {
      void registerAndScheduleBackgroundSync();
    };

    navigator.serviceWorker.addEventListener("message", handleServiceWorkerMessage as EventListener);
    window.addEventListener("online", handleOnline);
    void registerAndScheduleBackgroundSync();

    return () => {
      navigator.serviceWorker.removeEventListener("message", handleServiceWorkerMessage as EventListener);
      window.removeEventListener("online", handleOnline);
    };
  }, [registerAndScheduleBackgroundSync, refreshQueuedReportCount]);

  const clearSelectedPhotos = () => {
    photoPreviews.forEach((preview) => URL.revokeObjectURL(preview));
    setSelectedPhotos([]);
    setPhotoPreviews([]);
  };

  const clearFormDraft = () => {
    setDraft({
      ...DEFAULT_DRAFT,
      category: "road",
      defect_type: "",
    });
    clearSelectedPhotos();
    setTurnstileToken("");
    setTurnstileKey((k) => k + 1);
    setHoneypot("");
    setShowReview(false);
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(REPORT_DRAFT_KEY);
    }
    toast.success("Form cleared.");
  };

  // Explicit "Save as draft": the form already autosaves on every change,
  // but this confirms it and stamps the save time, so the reporter knows
  // the draft is kept. Stays on the form. Drafts expire after 7 days.
  const saveDraftNow = () => {
    if (!draftHasContent(draft, DEFAULT_DRAFT)) {
      toast("Nothing to save yet — fill in the report first.");
      return;
    }
    const savedAt = Date.now();
    try {
      window.localStorage.setItem(REPORT_DRAFT_KEY, JSON.stringify({ savedAt, data: draft }));
    } catch {
      toast.error("Could not save the draft on this device.");
      return;
    }
    setDraftNotice({ savedAt, expired: false });
    toast.success("Draft saved — you have 7 days to come back and submit it.");
  };

  // Delete the just-submitted report, within its 10-minute window. The
  // token is the one returned at submit time and kept on this device;
  // the server checks the hash and the window. On success the tracked
  // report is forgotten and the visitor lands on the tracker.
  const deleteSubmittedReport = async () => {
    if (!submittedDefectId || !submittedDeleteToken) return;
    setDeletingReport(true);
    try {
      const res = await fetch(`/api/defects/${encodeURIComponent(submittedDefectId)}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deleteToken: submittedDeleteToken }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Failed to delete the report.");
        return;
      }
      clearTrackedReport();
      setSubmittedDefectId(null);
      setSubmittedDeleteToken(null);
      setSubmittedAt(null);
      setConfirmDeleteOpen(false);
      toast.success("Report deleted.");
      router.push("/issues");
    } catch {
      toast.error("Failed to delete the report.");
    } finally {
      setDeletingReport(false);
    }
  };

  const setPickedLocation = (picked: PickedLocation | null) => {
    setDraft((prev) => ({
      ...prev,
      location_lat: picked?.lat ?? null,
      location_lng: picked?.lng ?? null,
      location_source: picked?.source ?? null,
    }));
  };

  const handlePhotoSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    // Real image check by magic bytes, not the extension or the browser's
    // MIME type — either can be faked by renaming a file.
    const validFiles: File[] = [];
    for (const file of files) {
      const checked = await validateImageFile(file, { allowed: ["jpg", "png", "webp"] });
      if (checked.ok) validFiles.push(file);
    }
    if (validFiles.length !== files.length) {
      toast.error("Only real JPG, PNG, and WebP images are allowed.");
    }

    const availableSlots = Math.max(0, 4 - selectedPhotos.length);
    const filesToAdd = validFiles.slice(0, availableSlots);

    if (filesToAdd.length < validFiles.length) {
      toast("Maximum of 4 images allowed.");
    }

    if (filesToAdd.length === 0) return;

    setSelectedPhotos((prev) => [...prev, ...filesToAdd]);
    setPhotoPreviews((prev) => [...prev, ...filesToAdd.map((file) => URL.createObjectURL(file))]);
    e.target.value = "";
  };

  const removePhoto = (index: number) => {
    URL.revokeObjectURL(photoPreviews[index]);
    setSelectedPhotos((prev) => prev.filter((_, i) => i !== index));
    setPhotoPreviews((prev) => prev.filter((_, i) => i !== index));
  };

  const uploadPhotos = async (files: File[]): Promise<string[]> => {
    if (files.length === 0) return [];

    const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
    const uploadPreset = process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET_PHOTOS;

    if (!cloudName || !uploadPreset) {
      toast("Image upload is not configured yet. The report will be sent without photos.");
      return [];
    }

    setIsUploadingPhotos(true);

    try {
      const uploadedUrls: string[] = [];

      for (const file of files) {
        // Re-checked here too: the queued-resume path sends stored blobs
        // through this same uploader.
        const checked = await validateImageFile(file, { allowed: ["jpg", "png", "webp"] });
        if (!checked.ok) {
          throw new Error(checked.reason);
        }
        const formData = new FormData();
        formData.append("file", file);
        formData.append("upload_preset", uploadPreset);
        // Stored under a platform-generated name, never the uploader's filename.
        formData.append("public_id", platformPublicId("imat/reports"));

        const response = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, {
          method: "POST",
          body: formData,
        });

        if (!response.ok) {
          const payload = await response.text().catch(() => "");
          throw new Error(payload || "Image upload failed");
        }

        const data = await response.json();
        uploadedUrls.push(data.secure_url as string);
      }

      return uploadedUrls;
    } catch (err) {
      console.error("Image upload failed.");
      if (err instanceof Error && (err.message.startsWith("That file") || err.message.startsWith("That image"))) {
        toast.error(err.message);
      } else {
        toast("Image upload failed. The report will be sent without photos.");
      }
      return [];
    } finally {
      setIsUploadingPhotos(false);
    }
  };

  const queueReportForLaterUpload = async (payload: QueuedReportPayload, photos: File[]) => {
    const cloudinaryCloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
    const cloudinaryUploadPreset = process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET_PHOTOS;

    if (!cloudinaryCloudName || !cloudinaryUploadPreset) {
      toast.error("Offline queueing is not configured yet.");
      return false;
    }

    const id = typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

    await enqueueReportUpload({
      id,
      createdAt: new Date().toISOString(),
      payload,
      photos: photos.map((file) => ({
        name: file.name,
        type: file.type,
        blob: file,
      })),
      verification: {
        turnstileToken: "",
        honeypot: "",
      },
      config: {
        cloudinaryCloudName,
        cloudinaryUploadPreset,
      },
    });

    await refreshQueuedReportCount();
    return true;
  };

  const resumeQueuedUploads = async () => {
    if (!navigator.onLine) {
      toast.error("You need an internet connection to resume queued uploads.");
      return;
    }

    const bypassToken = isTurnstileDevBypassEnabled() ? TURNSTILE_DEV_BYPASS_TOKEN : "";
    const token = turnstileToken.trim() || bypassToken;
    if (!token) {
      toast.error("Complete the bot check first so the queued report can be verified.");
      return;
    }

    const updated = await setTurnstileTokenForNextQueuedUpload(token, honeypot.trim());
    if (!updated) {
      toast.error("There is no queued report waiting to resume.");
      await refreshQueuedReportCount();
      return;
    }

    const scheduled = await registerAndScheduleBackgroundSync();
    if (scheduled) {
      setNeedsVerificationToResume(false);
      toast.success("Queued report sent back for verification and upload.");
      await refreshQueuedReportCount();
    } else {
      toast.error("Unable to schedule the queued upload right now.");
    }
  };

  const submitReportImmediately = async (payload: QueuedReportPayload, photos: File[], token: string, honeypotValue: string): Promise<{ id: string; deleteToken?: string }> => {
    const uploadedPhotoUrls = await uploadPhotos(photos);

    const response = await fetch("/api/public-report", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        ...payload,
        turnstileToken: token,
        honeypot: honeypotValue,
        photos: uploadedPhotoUrls,
      }),
    });

    if (!response.ok) {
      let errorMessage = `Request failed with status ${response.status}`;
      try {
        const errorPayload = (await response.json()) as { error?: string };
        if (errorPayload?.error) {
          errorMessage = errorPayload.error;
        }
      } catch {
        const payloadText = await response.text().catch(() => "");
        if (payloadText) {
          errorMessage = payloadText;
        }
      }

      throw new Error(errorMessage);
    }

    // The API returns the created defect ID so the visitor can track it,
    // plus a one-time delete token kept on this device for 10 minutes.
    const created = (await response.json().catch(() => null)) as { id?: string; deleteToken?: string } | null;
    if (!created?.id) {
      throw new Error("Report saved, but no tracking ID came back. Please check the issue tracker.");
    }
    return { id: created.id, deleteToken: created.deleteToken };
  };

  const handleSubmit = async (e?: FormEvent<HTMLFormElement>) => {
    e?.preventDefault();
    setIsSubmitting(true);

    // The payload is built from the draft state, not from the form's
    // FormData: the review view unmounts the inputs, so the same submit
    // path has to work with the form hidden. The draft state is the
    // source of truth for every controlled input anyway.
    if (draft.title.trim().length < 3) {
      toast.error("Give the report a short title (at least 3 characters).");
      setIsSubmitting(false);
      return;
    }
    if (!draft.defect_type) {
      toast.error("Pick the type of defect.");
      setIsSubmitting(false);
      return;
    }
    const severityValue = Number.parseInt(draft.severity, 10);
    if (Number.isNaN(severityValue) || severityValue < 1 || severityValue > 5) {
      toast.error("Pick a severity level.");
      setIsSubmitting(false);
      return;
    }
    if (draft.description.trim().length < 10) {
      toast.error("Describe the defect in a little more detail (at least 10 characters).");
      setIsSubmitting(false);
      return;
    }

    const parsedArea = draft.affected_area_sqm ? Number.parseFloat(draft.affected_area_sqm) : null;

    const dataPayload: QueuedReportPayload = {
      title: sanitizePlainText(draft.title, 120),
      category: sanitizePlainText(draft.category, 20),
      defect_type: sanitizePlainText(draft.defect_type, 120),
      severity: severityValue,
      campus_zone_id: draft.campus_zone_id || null,
      affected_area_sqm: parsedArea !== null && Number.isNaN(parsedArea) ? null : parsedArea,
      description: sanitizeMultilineText(draft.description, 3000),
      location_lat: draft.location_lat,
      location_lng: draft.location_lng,
      location_source: draft.location_source,
      reporter_name: sanitizePlainText(draft.reporter_name, 120) || undefined,
      reporter_email: sanitizePlainText(draft.reporter_email, 254) || undefined,
      reporter_phone: sanitizePlainText(draft.reporter_phone, 40) || undefined,
    };

    // Client-side check for the optional email (the API validates too).
    if (dataPayload.reporter_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(dataPayload.reporter_email)) {
      toast.error("That email address does not look valid — fix it or leave it blank.");
      setIsSubmitting(false);
      return;
    }

    const bypassToken = isTurnstileDevBypassEnabled() ? TURNSTILE_DEV_BYPASS_TOKEN : "";
    const turnstileValue = turnstileToken.trim() || bypassToken;
    const honeypotValue = honeypot.trim();

    try {
      if (!navigator.onLine) {
        const queued = await queueReportForLaterUpload(dataPayload, selectedPhotos);
        if (queued) {
          toast.success("Report saved locally. Come back online and complete the bot check to finish uploading.", { duration: 6500 });
          clearFormDraft();
        }
        return;
      }

      if (!turnstileValue) {
        toast.error("Please complete the bot check before submitting.");
        return;
      }

      const created = await submitReportImmediately(dataPayload, selectedPhotos, turnstileValue, honeypotValue);
      setSubmittedDefectId(created.id);
      // The delete token lives on this device only, for 10 minutes.
      setSubmittedDeleteToken(created.deleteToken ?? null);
      setSubmittedAt(Date.now());
      setShowReview(false);
      // Keep the category + zone so "Report another issue" reopens the
      // form with them already filled in.
      setLastCategoryZone({ category: dataPayload.category, campus_zone_id: dataPayload.campus_zone_id ?? "" });
      // Remember the report on this device so the tracker prefills, the
      // homepage shows "Your report", and the detail page can flag status
      // changes (retention audit TOP 5 #4) — plus the delete token, so
      // the reporter can remove the report within 10 minutes.
      rememberTrackedReport(created.id, {
        deleteToken: created.deleteToken ?? null,
        createdAt: new Date().toISOString(),
      });

      toast.success("Defect successfully reported! Thank you for your vigilance.", { duration: 6000 });
      clearFormDraft();
    } catch (error) {
      console.error("Report upload failed.");
      const message = error instanceof Error ? error.message : "Failed to submit the report. Please try again.";
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  };

   return (
     <div className="mx-auto min-h-screen max-w-5xl px-4 py-10 sm:px-6 sm:py-14">
       <Breadcrumbs className="mb-8" />

      <div className="hero-panel mb-8 grid gap-6 p-5 sm:p-7 lg:grid-cols-[1fr_18rem]">
        <div>
          <div className="mb-4 inline-flex items-center gap-2 rounded border border-accent/40 bg-accent/10 px-3 py-1 font-mono text-[10px] font-black uppercase tracking-[0.18em] text-accent">
            <ClipboardList size={13} /> Field Intelligence Intake
          </div>
          <h1 className="text-3xl font-black tracking-tight text-textDefault md:text-5xl">Report Infrastructure Defect</h1>
          <p className="mt-4 max-w-2xl text-sm leading-relaxed text-text2 sm:text-base">
            Submit a structured defect ticket with category, severity, location, and evidence so IMAT can route it for technical review.
          </p>
        </div>
        <div className="grid grid-cols-3 gap-2 lg:grid-cols-1">
          {[
            {
              icon: ClipboardList,
              label: "Classify",
              done: Boolean(draft.title.trim() && draft.category && draft.defect_type && draft.severity),
            },
            {
              icon: Crosshair,
              label: "Locate",
              done: Boolean(draft.campus_zone_id || (draft.location_lat !== null && draft.location_lng !== null)),
            },
            { icon: Camera, label: "Evidence", done: selectedPhotos.length > 0 },
          ].map((item, index) => (
            <div
              key={item.label}
              className={`rounded border p-3 ${item.done ? "border-primary/50 bg-primary/10" : "border-borderDark bg-bg2"}`}
            >
              <div className="mb-2 flex items-center justify-between">
                <item.icon size={16} className={item.done ? "text-primary" : "text-accent"} />
                <span className="font-mono text-[9px] text-text3">
                  {item.done ? "Done" : `0${index + 1}`}
                </span>
              </div>
              <p className="text-xs font-black uppercase tracking-[0.14em] text-text2">{item.label}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="mb-8 flex items-start gap-3 rounded-lg border border-warning/40 bg-warningDim p-4 text-sm text-textDefault">
        <AlertTriangle className="shrink-0 text-warning" size={20} />
        <div>
          <strong className="mb-1 block font-black uppercase tracking-[0.12em]">Immediate Hazard Protocol</strong>
          If this defect poses an immediate threat to life or property, contact the Works Department directly
          alongside submitting this report — or reach the IMAT team through the{" "}
          <a href="/about" className="font-semibold text-primary underline underline-offset-2">
            contact form on the About page
          </a>
          .
        </div>
      </div>

      {draftNotice && draftNotice.expired && pendingDraft ? (
        <div className="mb-8">
          <DraftResumeBanner
            savedAt={draftNotice.savedAt}
            onResume={() => {
              expiredOfferPendingRef.current = false;
              applyStoredDraft(pendingDraft);
              setPendingDraft(null);
              setDraftNotice({ savedAt: draftNotice.savedAt, expired: false });
              toast("Draft from " + formatDraftTime(draftNotice.savedAt) + " restored — photos were not saved, please re-attach them.");
            }}
            onReview={() => {
              // Reviewing applies the draft first (same as Resume), then
              // shows the read-only summary — it never submits anything.
              expiredOfferPendingRef.current = false;
              applyStoredDraft(pendingDraft);
              setPendingDraft(null);
              setDraftNotice({ savedAt: draftNotice.savedAt, expired: false });
              setShowReview(true);
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
            onDiscard={() => {
              expiredOfferPendingRef.current = false;
              setPendingDraft(null);
              setDraftNotice(null);
              if (typeof window !== "undefined") window.localStorage.removeItem(REPORT_DRAFT_KEY);
            }}
          />
          <p className="mt-2 text-xs text-text3">
            Drafts older than 7 days are not restored automatically — resume it above, or start fresh.
          </p>
        </div>
      ) : null}

      {draftNotice && !draftNotice.expired ? (
        <div role="status" className="mb-8 flex items-start justify-between gap-3 rounded-lg border border-warning/40 bg-warning/10 p-4 text-sm text-textDefault">
          <p>
            <strong>Draft restored from {formatDraftTime(draftNotice.savedAt)}.</strong>{" "}
            <span className="text-text2">
              Your text is back — but photos are not saved in drafts, so please re-attach any photos you had selected.
            </span>
          </p>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setShowReview(true);
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              className="rounded-lg border border-soft bg-bg px-3 py-1.5 text-xs font-semibold text-textDefault transition-colors hover:border-primary hover:text-primary"
            >
              Review draft
            </button>
            <button
              type="button"
              onClick={() => setDraftNotice(null)}
              className="rounded-md p-1 text-text3 transition-colors hover:text-textDefault"
              aria-label="Dismiss draft notice"
            >
              <X size={16} />
            </button>
          </div>
        </div>
      ) : null}

      {pendingQueuedReports > 0 && (
        <div className="mb-8 rounded-lg border border-primary/25 bg-primary/10 p-4 text-sm text-textDefault">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <strong className="block text-sm font-black">{pendingQueuedReports} offline report{pendingQueuedReports > 1 ? "s" : ""} saved locally</strong>
              <span className="text-text2">Complete the bot check while online, then resume the queue to upload it safely.</span>
            </div>
            <button
              type="button"
              onClick={resumeQueuedUploads}
              className="inline-flex items-center justify-center rounded-md border border-primary/30 bg-primary px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-primary/80 disabled:cursor-not-allowed disabled:opacity-70"
              disabled={isSubmitting || isUploadingPhotos}
            >
              Resume queued upload
            </button>
          </div>
          {needsVerificationToResume && (
            <p className="mt-2 text-xs text-text3">Queued reports need a fresh Turnstile token before the server will accept them.</p>
          )}
        </div>
      )}

      {submittedDefectId && (
        <div role="status" className="mb-8 rounded-lg border border-success/40 bg-success/10 p-4 sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="flex items-center gap-2 font-black text-textDefault">
                <CheckCircle size={18} className="shrink-0 text-success" />
                Your report was received
              </p>
              <p className="mt-2 text-sm text-text2">
                Your tracking ID is{" "}
                <span className="rounded border border-soft bg-bg px-2 py-0.5 font-mono text-sm font-bold text-textDefault">
                  {submittedDefectId}
                </span>{" "}
                <button
                  type="button"
                  onClick={copyTrackingId}
                  className="ml-1 inline-flex items-center gap-1 rounded-md border border-soft bg-bg px-2 py-0.5 text-xs font-bold text-textDefault transition-colors hover:border-primary hover:text-primary"
                >
                  {copiedId ? <Check size={13} /> : <Copy size={13} />}
                  {copiedId ? "Copied" : "Copy ID"}
                </button>{" "}
                — keep it to check the status later. We saved it on this device too, so the tracker will remember it for you.
              </p>
              <div className="mt-3 flex flex-wrap gap-3">
                <Link href={`/issues/${submittedDefectId}`} className="text-sm font-bold text-primary hover:underline">
                  View your report →
                </Link>
                <Link href="/issues" className="text-sm font-bold text-text2 hover:text-primary hover:underline">
                  Track a report
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setDraft((prev) => ({
                      ...DEFAULT_DRAFT,
                      category: lastCategoryZone?.category ?? prev.category,
                      campus_zone_id: lastCategoryZone?.campus_zone_id ?? prev.campus_zone_id,
                    }));
                    setSubmittedDefectId(null);
                    setSubmittedDeleteToken(null);
                    setSubmittedAt(null);
                    setCopiedId(false);
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                  className="text-sm font-bold text-text2 hover:text-primary hover:underline"
                >
                  Report another issue
                </button>
                {deleteWindowOpen ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteOpen(true)}
                    className="inline-flex items-center gap-1 text-sm font-bold text-danger hover:underline"
                  >
                    <Trash2 size={14} /> Delete this report
                  </button>
                ) : null}
              </div>
              {deleteWindowOpen ? (
                <p className="mt-2 text-xs text-text3">
                  Changed your mind? You can delete this report for 10 minutes after submitting it — after that, only an IMAT admin can remove it.
                </p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => {
                setSubmittedDefectId(null);
                setSubmittedDeleteToken(null);
                setSubmittedAt(null);
                setCopiedId(false);
              }}
              className="rounded-md p-1 text-text3 transition-colors hover:text-textDefault"
              aria-label="Dismiss confirmation"
            >
              <X size={16} />
            </button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmDeleteOpen}
        title="Delete this report?"
        description="This permanently removes the report from the tracker and the map, along with any comments on it. You can only delete it yourself within 10 minutes of submitting — after that, only an IMAT admin can remove it."
        confirmLabel="Yes, delete"
        busy={deletingReport}
        onConfirm={() => void deleteSubmittedReport()}
        onClose={() => setConfirmDeleteOpen(false)}
      />

      <form onSubmit={handleSubmit} className="command-surface space-y-7 rounded-lg p-4 md:p-7">
        <input
          type="text"
          name="website"
          autoComplete="off"
          tabIndex={-1}
          value={honeypot}
          onChange={(event) => setHoneypot(event.target.value)}
          className="hidden"
          aria-hidden="true"
        />

        {showReview ? (
          <section aria-label="Review your report" className="rounded-lg border border-borderDark bg-bg p-4 sm:p-5">
            <div className="mb-6 flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-md border border-accent/40 bg-accent/10 font-mono font-black text-accent">✓</div>
              <div>
                <h2 className="text-xl font-black text-textDefault">Review your report</h2>
                <p className="text-xs text-text3">Read it through before it goes live — nothing is submitted yet.</p>
              </div>
            </div>

            <dl className="space-y-4 text-sm">
              <div>
                <dt className="mb-1 text-xs font-black uppercase tracking-wider text-text3">Title</dt>
                <dd className="font-bold text-textDefault">{draft.title.trim() || "—"}</dd>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <dt className="mb-1 text-xs font-black uppercase tracking-wider text-text3">Category</dt>
                  <dd className="text-textDefault">{boardCategory(draft.category) ?? draft.category}</dd>
                </div>
                <div>
                  <dt className="mb-1 text-xs font-black uppercase tracking-wider text-text3">Type of defect</dt>
                  <dd className="text-textDefault">{draft.defect_type || "—"}</dd>
                </div>
                <div>
                  <dt className="mb-1 text-xs font-black uppercase tracking-wider text-text3">Severity</dt>
                  <dd className="text-textDefault">
                    {draft.severity ? `Level ${reviewSeverity} — ${severityLabel(reviewSeverity)}` : "—"}
                  </dd>
                </div>
                <div>
                  <dt className="mb-1 text-xs font-black uppercase tracking-wider text-text3">Campus zone</dt>
                  <dd className="text-textDefault">
                    {zones.find((z) => z.id === draft.campus_zone_id)?.name ?? "Not set"}
                  </dd>
                </div>
                <div>
                  <dt className="mb-1 text-xs font-black uppercase tracking-wider text-text3">Estimated area</dt>
                  <dd className="text-textDefault">{draft.affected_area_sqm ? `${draft.affected_area_sqm} m²` : "—"}</dd>
                </div>
                <div>
                  <dt className="mb-1 text-xs font-black uppercase tracking-wider text-text3">Location</dt>
                  <dd className="text-textDefault">
                    {draft.location_lat !== null && draft.location_lng !== null
                      ? `${locationSourceLabel(draft.location_source)} — ${draft.location_lat.toFixed(5)}, ${draft.location_lng.toFixed(5)}`
                      : "No pin placed"}
                  </dd>
                </div>
              </div>
              <div>
                <dt className="mb-1 text-xs font-black uppercase tracking-wider text-text3">Description</dt>
                <dd className="whitespace-pre-wrap leading-relaxed text-text2">{draft.description.trim() || "—"}</dd>
              </div>
              <div>
                <dt className="mb-1 text-xs font-black uppercase tracking-wider text-text3">Your contact details</dt>
                <dd className="text-text2">
                  {[draft.reporter_name, draft.reporter_email, draft.reporter_phone].filter(Boolean).join(" · ") || "Not given (optional)"}
                </dd>
              </div>
              <div>
                <dt className="mb-1 text-xs font-black uppercase tracking-wider text-text3">Photos</dt>
                <dd className="text-text2">
                  {selectedPhotos.length > 0
                    ? `${selectedPhotos.length} photo${selectedPhotos.length > 1 ? "s" : ""} ready to upload with this report.`
                    : "No photos attached — you can submit without photos."}
                </dd>
                <p className="mt-1 text-xs text-text3">
                  Photos are not saved in drafts, so a draft restored from an earlier visit loses them — re-attach any photos before submitting.
                </p>
              </div>
            </dl>

            {!draftSubmittable ? (
              <p role="alert" className="mt-5 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-textDefault">
                Still missing {reviewMissing.join(", ")} — go back and fill {reviewMissing.length > 1 ? "them" : "it"} in to submit.
              </p>
            ) : null}

            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setShowReview(false)}
                className="w-full rounded-md border border-borderDark bg-surfaceStrong px-4 py-2.5 font-bold text-text2 transition-colors hover:border-text3 sm:w-auto"
              >
                Edit
              </button>
              <button
                type="submit"
                disabled={!draftSubmittable || isSubmitting || isUploadingPhotos}
                className="flex w-full items-center justify-center gap-2 rounded-md bg-accent px-5 py-2.5 text-sm font-black uppercase tracking-[0.1em] text-white transition-colors hover:bg-accent2 disabled:cursor-not-allowed disabled:opacity-70 sm:w-auto sm:text-base"
              >
                <CheckCircle size={16} />
                {isUploadingPhotos ? <span className="animate-pulse">Uploading images...</span> : isSubmitting ? <span className="animate-pulse">Submitting Report...</span> : "Submit this report"}
              </button>
            </div>
          </section>
        ) : (
          <>
        <section className="rounded-lg border border-borderDark bg-bg p-4 sm:p-5">
          <div className="mb-6 flex items-center gap-3">
             <div className="flex h-9 w-9 items-center justify-center rounded-md border border-accent/40 bg-accent/10 font-mono font-black text-accent">01</div>
             <div>
               <h2 className="text-xl font-black text-textDefault">Classify Defect</h2>
               <p className="text-xs text-text3">Structured fields make the report routeable later.</p>
             </div>
          </div>
          
          <div className="space-y-6">
            <div>
              <label htmlFor="report-title" className="mb-2 block text-sm font-black text-textDefault">Short Title <span className="text-danger">*</span></label>
              <input id="report-title" name="title" type="text" maxLength={80} placeholder="e.g. Massive pothole near ETF building" required value={draft.title} onChange={(e) => setDraft((prev) => ({ ...prev, title: e.target.value }))} className="field" />
            </div>

            <div className="grid gap-5 md:grid-cols-2">
              <div>
                <label htmlFor="report-category" className="mb-2 block text-sm font-black text-textDefault">Category <span className="text-danger">*</span></label>
                <select id="report-category" name="category" value={category} onChange={e => setDraft((prev) => ({ ...prev, category: e.target.value }))} required className="field">
                  <option value="drainage">Drainage</option>
                  <option value="road">Road</option>
                  <option value="walkway">Walkway</option>
                  <option value="structure">Structure (Building)</option>
                  <option value="other">Other</option>
                </select>
              </div>
              <div>
                <label htmlFor="report-defect-type" className="mb-2 block text-sm font-black text-textDefault">Type of Defect <span className="text-danger">*</span></label>
                <select id="report-defect-type" name="defect_type" value={draft.defect_type} onChange={(e) => setDraft((prev) => ({ ...prev, defect_type: e.target.value }))} required className="field">
                  <option value="">Select specific type...</option>
                  {DEFECT_TYPES[category]?.map(type => (
                    <option key={type} value={type}>{type}</option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="mb-2 block text-sm font-black text-textDefault">Severity Level <span className="text-danger">*</span></label>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                {[
                  { val: 1, label: "Cosmetic", desc: "Surface issues, no risk" },
                  { val: 2, label: "Minor", desc: "Limited function impact" },
                  { val: 3, label: "Moderate", desc: "Affects safety/usage" },
                  { val: 4, label: "Critical", desc: "Active hazard" },
                  { val: 5, label: "Emergency", desc: "Imminent danger" }
                ].map(sev => {
                  const isSelected = draft.severity === String(sev.val);
                  return (
                    <label key={sev.val} className={`flex cursor-pointer flex-col gap-1.5 rounded-md border p-3 transition-colors ${isSelected ? "border-accent bg-accent/10" : "border-borderDark bg-surfaceStrong hover:border-accent"} ${sev.val >= 4 ? "text-danger" : "text-textDefault"}`}>
                      <span className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2">
                          <input type="radio" name="severity" value={sev.val} checked={isSelected} onChange={(e) => setDraft((prev) => ({ ...prev, severity: e.target.value }))} required className="h-4 w-4 shrink-0 cursor-pointer accent-accent" />
                          <strong className="text-sm">{sev.label}</strong>
                        </span>
                        <strong className="font-mono text-xs">LVL {sev.val}</strong>
                      </span>
                      <span className="text-[11px] leading-tight text-text3">{sev.desc}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        <section className="rounded-lg border border-borderDark bg-bg p-4 sm:p-5">
          <div className="mb-6 flex items-center gap-3">
             <div className="flex h-9 w-9 items-center justify-center rounded-md border border-primary/40 bg-primary/10 font-mono font-black text-primary">02</div>
             <div>
               <h2 className="text-xl font-black text-textDefault">Locate Asset</h2>
               <p className="text-xs text-text3">Zone and coordinates speed up field verification.</p>
             </div>
          </div>

          <div className="space-y-6">
            <div className="grid gap-5 md:grid-cols-2">
              <div>
                <label htmlFor="report-zone" className="mb-2 block text-sm font-black text-textDefault">Campus Zone</label>
                <select id="report-zone" name="campus_zone_id" value={draft.campus_zone_id} onChange={(e) => setDraft((prev) => ({ ...prev, campus_zone_id: e.target.value }))} className="field">
                  <option value="">Select general zone (optional)...</option>
                  {zones.map(z => (
                    <option key={z.id} value={z.id}>{z.name}</option>
                  ))}
                </select>
                {zonesError ? (
                  <p className="mt-1.5 text-xs text-danger">Could not load campus zones — check your connection and refresh the page.</p>
                ) : null}
              </div>
              <div>
                <label htmlFor="report-area" className="mb-2 block text-sm font-black text-textDefault">Estimated Area (sq meters)</label>
                <input id="report-area" name="affected_area_sqm" min={0} value={draft.affected_area_sqm} onChange={(e) => setDraft((prev) => ({ ...prev, affected_area_sqm: e.target.value }))} type="number" step="0.1" placeholder="e.g. 5" className="field" />
              </div>
            </div>

            <div>
              <label className="mb-2 block text-sm font-black text-textDefault">Precise Location</label>
              <LocationPicker
                value={
                  draft.location_lat !== null && draft.location_lng !== null && draft.location_source
                    ? { lat: draft.location_lat, lng: draft.location_lng, source: draft.location_source }
                    : null
                }
                onChange={setPickedLocation}
                onLocationText={(text) => {
                  setDraft((prev) => (prev.description.trim() ? prev : { ...prev, description: text }));
                }}
                zoneName={zones.find((z) => z.id === draft.campus_zone_id)?.name ?? null}
              />
            </div>
            
            <div>
              <label htmlFor="report-description" className="mb-2 block text-sm font-black text-textDefault">Detailed Description & Exact Location <span className="text-danger">*</span></label>
              <textarea id="report-description" name="description" value={draft.description} onChange={(e) => setDraft((prev) => ({ ...prev, description: e.target.value }))} rows={4} placeholder="Describe the defect and exactly where it is so field officers can easily find it..." required className="field"></textarea>
            </div>
          </div>
        </section>

        {similar.length > 0 && !similarDismissed && (
          <div role="alert" className="rounded-lg border border-warning/40 bg-warning/10 p-4 sm:p-5">
            <p className="font-bold text-textDefault">This issue may already be reported</p>
            <p className="mt-1 text-sm text-text2">
              Similar open report{similar.length > 1 ? "s" : ""} exist{similar.length > 1 ? "" : "s"} — check them before submitting, so the same issue is not reported twice. If yours is different, carry on below.
            </p>
            <ul className="mt-3 space-y-2">
              {similar.map((d) => (
                <li key={d.id}>
                  <Link href={`/issues/${d.id}`} target="_blank" rel="noreferrer" className="text-sm font-semibold text-primary hover:underline">
                    {d.title}
                  </Link>
                  <span className="ml-2 text-xs text-text3">
                    {d.id} · {d.defect_type} · {d.zoneName ?? "Unknown zone"} · {d.status.replace(/_/g, " ")}
                  </span>
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => setSimilarDismissed(true)}
              className="mt-3 text-sm font-bold text-textDefault underline hover:text-primary"
            >
              Mine is different — continue
            </button>
          </div>
        )}

        <section className="rounded-lg border border-borderDark bg-bg p-4 sm:p-5">
          <div className="mb-6 flex items-center gap-3">
             <div className="flex h-9 w-9 items-center justify-center rounded-md border border-primary/40 bg-primary/10 font-mono font-black text-primary">03</div>
             <div>
               <h2 className="text-xl font-black text-textDefault">Your Contact Details</h2>
               <p className="text-xs text-text3">Optional — only so IMAT can follow up with you. Never shown publicly.</p>
             </div>
          </div>

          <div className="grid gap-5 md:grid-cols-3">
            <div>
              <label htmlFor="report-reporter-name" className="mb-2 block text-sm font-black text-textDefault">Your name</label>
              <input id="report-reporter-name" name="reporter_name" type="text" maxLength={120} placeholder="e.g. Adaeze O." value={draft.reporter_name} onChange={(e) => setDraft((prev) => ({ ...prev, reporter_name: e.target.value }))} className="field" />
            </div>
            <div>
              <label htmlFor="report-reporter-email" className="mb-2 block text-sm font-black text-textDefault">Email</label>
              <input id="report-reporter-email" name="reporter_email" type="email" maxLength={254} placeholder="you@example.com" value={draft.reporter_email} onChange={(e) => setDraft((prev) => ({ ...prev, reporter_email: e.target.value }))} className="field" />
            </div>
            <div>
              <label htmlFor="report-reporter-phone" className="mb-2 block text-sm font-black text-textDefault">Phone</label>
              <input id="report-reporter-phone" name="reporter_phone" type="tel" maxLength={40} placeholder="e.g. 0803 123 4567" value={draft.reporter_phone} onChange={(e) => setDraft((prev) => ({ ...prev, reporter_phone: e.target.value }))} className="field" />
            </div>
          </div>
        </section>

        <section className="rounded-lg border border-borderDark bg-bg p-4 sm:p-5">
          <div className="mb-6 flex items-center gap-3">
             <div className="flex h-9 w-9 items-center justify-center rounded-md border border-warning/40 bg-warning/10 font-mono font-black text-warning">04</div>
             <div>
               <h2 className="text-xl font-black text-textDefault">Photographic Evidence</h2>
               <p className="text-xs text-text3">Optional — upload up to four field images. You can submit without photos.</p>
             </div>
          </div>
          
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              {photoPreviews.map((preview, idx) => (
                <div key={preview} className="relative aspect-square overflow-hidden rounded-md border border-borderDark bg-bg">
                  <Image src={preview} alt={`Selected evidence ${idx + 1}`} fill className="object-cover" />
                  <button
                    type="button"
                    onClick={() => removePhoto(idx)}
                    className="absolute right-2 top-2 rounded-md bg-black/70 p-1 text-white transition-colors hover:bg-danger"
                    aria-label="Remove image"
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}

              {photoPreviews.length < 4 && (
                <label className="flex aspect-square cursor-pointer flex-col items-center justify-center rounded-md border-2 border-dashed border-borderDark p-3 text-center text-text3 transition-all hover:border-accent hover:bg-accent/5 hover:text-accent">
                  <UploadCloud size={24} className="mb-2" />
                  <span className="font-mono text-xs font-black uppercase tracking-[0.12em]">Upload Photo</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    onChange={handlePhotoSelect}
                    className="hidden"
                  />
                </label>
              )}
            </div>
          </div>
        </section>
          </>
        )}

        <div className="flex flex-col gap-3 rounded-lg border border-borderDark bg-bg p-4 md:flex-row md:items-start md:justify-end">
          <div className="w-full md:mr-auto md:max-w-md">
            <div className="rounded-lg border border-borderDark bg-surfaceStrong p-4">
              <h3 className="flex items-center gap-2 text-sm font-black uppercase tracking-wide text-textDefault">
                <ShieldCheck size={16} className="text-primary" />
                Quick safety check
              </h3>
              <p className="mt-1 text-xs text-text3">One quick click helps block spam reports while keeping real reports easy to submit.</p>
              <TurnstileWidget
                key={turnstileKey}
                theme={resolvedTheme}
                onTokenChange={setTurnstileToken}
                onError={() => toast.error("Security check unavailable. Please refresh and try again.")}
                className="mt-3"
              />
            </div>
          </div>
          {!showReview ? (
            <button
              type="button"
              onClick={() => setConfirmClearOpen(true)}
              disabled={isSubmitting || isUploadingPhotos}
              className="w-full rounded-md border border-borderDark bg-surfaceStrong px-4 py-2.5 font-bold text-text2 transition-colors hover:border-text3 disabled:cursor-not-allowed disabled:opacity-70 md:w-auto"
            >
              Clear Form
            </button>
          ) : null}
          <button
            type="button"
            onClick={saveDraftNow}
            disabled={isSubmitting || isUploadingPhotos}
            className="w-full rounded-md border border-borderDark bg-surfaceStrong px-4 py-2.5 font-bold text-text2 transition-colors hover:border-text3 disabled:cursor-not-allowed disabled:opacity-70 md:w-auto"
          >
            Save as draft
          </button>
          {!showReview ? (
            <button
              type="button"
              onClick={() => {
                setShowReview(true);
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              disabled={isSubmitting || isUploadingPhotos}
              className="w-full rounded-md border border-primary/40 bg-primary/10 px-4 py-2.5 font-bold text-primary transition-colors hover:bg-primary/15 disabled:cursor-not-allowed disabled:opacity-70 md:w-auto"
            >
              Review draft
            </button>
          ) : null}
          <ConfirmDialog
            open={confirmClearOpen}
            title="Clear the whole report?"
            description="This wipes the title, category, severity, description, GPS and all photos. You will have to start over."
            confirmLabel="Yes, clear"
            onConfirm={() => {
              setConfirmClearOpen(false);
              clearFormDraft();
            }}
            onClose={() => setConfirmClearOpen(false)}
          />
          {!showReview ? (
            <button type="submit" disabled={isSubmitting || isUploadingPhotos} className="flex w-full items-center justify-center gap-2 rounded-md bg-accent px-5 py-2.5 text-sm font-black uppercase tracking-[0.1em] text-white transition-colors hover:bg-accent2 disabled:cursor-not-allowed disabled:opacity-70 md:w-auto md:text-base">
              <CheckCircle size={16} />
              {isUploadingPhotos ? <span className="animate-pulse">Uploading images...</span> : isSubmitting ? <span className="animate-pulse">Submitting Report...</span> : "Submit Report"}
            </button>
          ) : null}
        </div>

      </form>
    </div>
  );
}
