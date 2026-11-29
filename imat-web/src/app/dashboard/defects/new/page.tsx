"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import Link from "next/link";
import { createSupabaseClient } from "@/lib/supabase/client";
import { logActivityEvent } from "@/lib/activity/logEvent";
import { toast } from "react-hot-toast";
import { UploadCloud, MapPin, X } from "lucide-react";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import Image from "next/image";
import { sanitizeMultilineText, sanitizePlainText, sanitizeNumericText } from "@/lib/inputSanitizer";
import { boardCategory } from "@/lib/defects";
import { severityLabel } from "@/lib/severity";
import DraftResumeBanner from "@/components/ui/DraftResumeBanner";
import { useFormDraft } from "@/lib/drafts";
import { DEFECT_CATEGORIES, DEFECT_TYPES } from "@/lib/defectOptions";
import { findSimilarDefects, type SimilarCandidate, type SimilarMatch } from "@/lib/defects/findSimilar";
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

// Autosave draft (retention audit TOP 5 #2): title/notes/location are saved
// to localStorage as typed and offered back with a Resume banner — never
// applied silently, cleared only on a successful submit. Defaults (category
// drainage, severity 3, first zone) do not count as draft content, so an
// untouched form never shows a banner.
type DefectDraft = {
  title: string;
  description: string;
  category: string;
  defectType: string;
  severity: string;
  affectedArea: string;
  campusZoneId: string;
  location: PickedLocation | null;
};

const DEFECT_DRAFT_KEY = "imat_draft_defect_new";

const isDefectDraftNonEmpty = (d: DefectDraft) =>
  [d.title, d.description, d.affectedArea].some((v) => v.trim().length > 0) ||
  d.location !== null ||
  d.category !== "drainage" ||
  d.severity !== "3";

export default function NewAssessmentPage() {
  const router = useRouter();
  const supabase = createSupabaseClient();
  const [loading, setLoading] = useState(false);
  
  // Form State
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("drainage");
  const [defectType, setDefectType] = useState(DEFECT_TYPES["drainage"][0]);
  const [severity, setSeverity] = useState("3");
  const [affectedArea, setAffectedArea] = useState("");
  const [campusZoneId, setCampusZoneId] = useState("");
  
  // Geolocation state — the picker owns the "are you here?" question,
  // GPS capture and the hand-placed pin (see components/map/LocationPicker).
  const [location, setLocation] = useState<PickedLocation | null>(null);
  
  // Database data
  const [zones, setZones] = useState<Zone[]>([]);
  const [zonesError, setZonesError] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [roleChecked, setRoleChecked] = useState(false);
  const [allowed, setAllowed] = useState(false);

  const [formError, setFormError] = useState<string | null>(null);

  // Photos State
  const [selectedPhotos, setSelectedPhotos] = useState<File[]>([]);
  const [photoPreviews, setPhotoPreviews] = useState<string[]>([]);
  const [uploadingPhotos, setUploadingPhotos] = useState(false);

  // Duplicate warning: similar open defects in the same category + zone.
  const [similar, setSimilar] = useState<SimilarMatch[]>([]);
  const [similarDismissed, setSimilarDismissed] = useState(false);

  // Restoring a draft sets category + defect type together; the category
  // effect below would otherwise reset the restored type to the default.
  const suppressDefectTypeReset = useRef(false);

  const draftValue = useMemo<DefectDraft>(
    () => ({ title, description, category, defectType, severity, affectedArea, campusZoneId, location }),
    [title, description, category, defectType, severity, affectedArea, campusZoneId, location],
  );
  const { pendingDraft, resumeDraft, discardDraft, clearDraft } = useFormDraft(
    DEFECT_DRAFT_KEY,
    draftValue,
    isDefectDraftNonEmpty,
  );

  const resumeSavedDraft = () => {
    const data = resumeDraft();
    if (!data) return;
    // Keep a type that belongs to the restored category; fall back to the
    // category's first type when the saved one does not fit.
    const types = DEFECT_TYPES[data.category] ?? DEFECT_TYPES["drainage"];
    suppressDefectTypeReset.current = true;
    setTitle(data.title);
    setDescription(data.description);
    setCategory(data.category);
    setDefectType(types.includes(data.defectType) ? data.defectType : types[0]);
    setSeverity(data.severity);
    setAffectedArea(data.affectedArea);
    if (data.campusZoneId) setCampusZoneId(data.campusZoneId);
    setLocation(data.location);
    toast.success("Draft restored.");
  };

  useEffect(() => {
    if (title.trim().length < 4 || !campusZoneId) {
      setSimilar([]);
      return;
    }
    setSimilarDismissed(false);
    const timer = window.setTimeout(async () => {
      const { data } = await supabase
        .from("defects")
        .select("id, title, category, defect_type, status, campus_zone_id, campus_zones(name)")
        .eq("campus_zone_id", campusZoneId)
        .neq("status", "resolved")
        .order("created_at", { ascending: false })
        .limit(10);
      const candidates = ((data ?? []) as unknown as Array<Omit<SimilarCandidate, "zoneName"> & { campus_zones: { name: string } | null }>).map((d) => ({
        ...d,
        zoneName: d.campus_zones?.name ?? null,
      }));
      setSimilar(
        findSimilarDefects(
          { title, category, defect_type: defectType, campus_zone_id: campusZoneId },
          candidates,
        ),
      );
    }, 500);
    return () => window.clearTimeout(timer);
  }, [title, category, defectType, campusZoneId, supabase]);

  useEffect(() => {
    async function init() {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        router.push("/login");
        return;
      }
      setUserId(session.user.id);

      // Same four roles the dashboard home shows this form to.
      const { data: profile } = await supabase
        .from("users")
        .select("role")
        .eq("id", session.user.id)
        .single();
      setAllowed(["field_officer", "technical_officer", "admin", "owner"].includes(profile?.role ?? ""));
      setRoleChecked(true);

      const { data: zData, error: zError } = await supabase.from("campus_zones").select("id, name");
      if (zError) {
        setZonesError("Could not load campus zones — check your connection and reload the page.");
      } else if (zData && zData.length > 0) {
        setZones(zData);
        // Keep a zone a restored draft already picked; only default to the
        // first zone when nothing is set yet.
        setCampusZoneId((prev) => prev || zData[0].id);
      } else {
        setZonesError("No campus zones are set up yet — ask an admin to add zones before logging an assessment.");
      }
    }
    init();
  }, [router, supabase]);

  // Effect to update defect types when category changes
  useEffect(() => {
    if (suppressDefectTypeReset.current) {
      suppressDefectTypeReset.current = false;
      return;
    }
    setDefectType(DEFECT_TYPES[category][0]);
  }, [category]);

  const handlePhotoSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      const filesArray = Array.from(e.target.files);
      if (selectedPhotos.length + filesArray.length > 4) {
        toast.error("Maximum 4 photos allowed per assessment.");
        return;
      }
      
      const newPreviews = filesArray.map(f => URL.createObjectURL(f));
      
      setSelectedPhotos(prev => [...prev, ...filesArray]);
      setPhotoPreviews(prev => [...prev, ...newPreviews]);
    }
  };

  const removePhoto = (index: number) => {
    URL.revokeObjectURL(photoPreviews[index]);
    setSelectedPhotos(prev => prev.filter((_, i) => i !== index));
    setPhotoPreviews(prev => prev.filter((_, i) => i !== index));
  };

  // Upload to Cloudinary
  const uploadPhotos = async (): Promise<string[]> => {
    if (selectedPhotos.length === 0) return [];
    setUploadingPhotos(true);
    
    const uploadedUrls: string[] = [];
    const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
    const uploadPreset = process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET_PHOTOS;

    if (!cloudName || !uploadPreset) {
      setUploadingPhotos(false);
      throw new Error("Photo upload is not configured (Cloudinary settings missing). Remove the photos or ask an admin to fix the upload settings, then try again.");
    }

    try {
      for (const file of selectedPhotos) {
        const formData = new FormData();
        formData.append("file", file);
        formData.append("upload_preset", uploadPreset);

        const res = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, {
          method: "POST",
          body: formData,
        });
        
        if (!res.ok) throw new Error("Upload failed");
        
        const data = await res.json();
        uploadedUrls.push(data.secure_url);
      }
      setUploadingPhotos(false);
      return uploadedUrls;
    } catch (error) {
      console.error("Defect photo upload failed.");
      setUploadingPhotos(false);
      throw error instanceof Error ? error : new Error("Failed to upload structural evidence photos.");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId) {
      toast.error("Authentication required.");
      return;
    }

    const safeTitle = sanitizePlainText(title, 120);
    const safeDescription = sanitizeMultilineText(description, 4000);
    const safeCategory = sanitizePlainText(category, 20);
    const safeDefectType = sanitizePlainText(defectType, 120);
    const safeAffectedArea = sanitizeNumericText(affectedArea, 16);
    
    setLoading(true);
    setFormError(null);

    try {
      const photosArray = await uploadPhotos();

      // Insert Defect Record
      const { data: defect, error: defectError } = await supabase
        .from("defects")
        .insert({
          title: safeTitle,
          description: safeDescription,
          category: safeCategory,
          defect_type: safeDefectType,
          severity: parseInt(severity),
          affected_area_sqm: safeAffectedArea ? parseFloat(safeAffectedArea) : null,
          campus_zone_id: campusZoneId,
          location_lat: location?.lat || null,
          location_lng: location?.lng || null,
          location_source: location?.source ?? null,
          reported_by: userId,
          assigned_to: userId, // Auto-assign to the reporting field officer for now
          photos: photosArray
        })
        .select("id")
        .single();

      if (defectError) throw defectError;

      // Log the specific field assessment details linked to this defect
      const { error: assessmentError } = await supabase
        .from("assessments")
        .insert({
          defect_id: defect.id,
          officer_id: userId,
          field_notes: safeDescription,
          measurement_data: { affected_area: safeAffectedArea },
          photos: photosArray
        });

      if (assessmentError) throw assessmentError;

      await logActivityEvent(supabase, {
        eventType: "defect_created",
        entityType: "defect",
        entityId: defect.id,
        title: `Created defect ${defect.id}: ${safeTitle}`,
        actorId: userId,
        details: {
          category: safeCategory,
          defectType: safeDefectType,
          severity: parseInt(severity),
          campusZoneId,
        },
        isRelevant: true,
      });

      toast.success(`Field assessment logged: ${defect.id}`);
      clearDraft();
      router.push(`/dashboard/defects/${defect.id}`);
    } catch (error) {
      console.error("Defect submission failed.");
      const message = error instanceof Error ? error.message : "Failed to log assessment.";
      setFormError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  if (!roleChecked) {
    return (
      <div className="mx-auto max-w-4xl animate-in fade-in duration-500 px-4 pb-20 sm:px-6">
        <Breadcrumbs className="mb-8" />
        <p className="text-center text-text3">Loading…</p>
      </div>
    );
  }

  if (!allowed) {
    return (
      <div className="mx-auto max-w-4xl animate-in fade-in duration-500 px-4 pb-20 sm:px-6">
        <Breadcrumbs className="mb-8" />
        <div className="rounded-xl border border-soft bg-bg2 p-6 md:p-8">
          <h1 className="text-2xl font-bold text-textDefault">Field officers only</h1>
          <p className="mt-2 text-text2">
            Field assessments are strictly for authorized IMAT Field and Technical Officers. If you think you should have access, ask an owner or admin to check your role.
          </p>
          <button type="button" onClick={() => router.push("/dashboard")} className="mt-4 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:brightness-110 transition-colors">
            Back to dashboard
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto animate-in fade-in duration-500 pb-20 px-4 sm:px-6">
      <Breadcrumbs className="mb-8" />
      
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-textDefault flex items-center gap-3">
          <MapPin className="text-primary"/> New Field Assessment
        </h1>
        <p className="text-text2 mt-2">
          Strictly for authorized IMAT Field and Technical Officers. Ensure measurements are exact and photos clearly document the structural failure mechanism.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-8 bg-bg2 border border-soft rounded-xl p-6 md:p-10">
        {pendingDraft && (
          <DraftResumeBanner
            savedAt={pendingDraft.savedAt}
            onResume={resumeSavedDraft}
            onDiscard={discardDraft}
          />
        )}

        <section className="space-y-6 border-b border-soft pb-8">
          <h2 className="text-lg font-bold text-textDefault">Core details</h2>
          <div>
            <label htmlFor="defect-title" className="block font-bold text-textDefault mb-2 uppercase tracking-wide font-mono text-xs">Defect General Title *</label>
            <input 
              id="defect-title"
              required
              type="text" 
              maxLength={120}
              placeholder="e.g. Total collapse of perimeter drainage wall"
              className="w-full p-4 bg-bg border border-soft rounded-lg focus:border-primary focus:outline-none text-textDefault placeholder-text3 transition-colors"
              value={title}
              onChange={e => setTitle(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <label htmlFor="defect-zone" className="block font-bold text-textDefault mb-2 uppercase tracking-wide font-mono text-xs">Campus Zone *</label>
              <select 
                id="defect-zone"
                required
                className="w-full p-4 bg-bg border border-soft rounded-lg focus:border-primary focus:outline-none text-textDefault transition-colors appearance-none"
                value={campusZoneId}
                onChange={e => setCampusZoneId(e.target.value)}
              >
                {zones.map(z => <option key={z.id} value={z.id}>{z.name}</option>)}
              </select>
              {zonesError && <p role="alert" className="mt-2 text-sm text-danger">{zonesError}</p>}
            </div>
            
            <div>
               <label className="block font-bold text-textDefault mb-2 uppercase tracking-wide font-mono text-xs">Precise Location</label>
               <LocationPicker
                 value={location}
                 onChange={setLocation}
                 onLocationText={(text) => {
                   setDescription((prev) => (prev.trim() ? prev : `${text} `));
                 }}
                 zoneName={zones.find((z) => z.id === campusZoneId)?.name ?? null}
               />
            </div>
          </div>
        </section>

        <section className="space-y-6 border-b border-soft pb-8">
          <h2 className="text-lg font-bold text-textDefault">Technical data</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div>
              <label htmlFor="defect-category" className="block font-bold text-textDefault mb-2 uppercase tracking-wide font-mono text-xs">Category</label>
              <select 
                id="defect-category"
                className="w-full p-4 bg-bg border border-soft rounded-lg focus:border-primary focus:outline-none text-textDefault transition-colors appearance-none"
                value={category}
                onChange={e => setCategory(e.target.value)}
              >
                {DEFECT_CATEGORIES.map(c => <option key={c} value={c}>{boardCategory(c) ?? "Other"}</option>)}
              </select>
            </div>

            <div>
              <label htmlFor="defect-type" className="block font-bold text-textDefault mb-2 uppercase tracking-wide font-mono text-xs">Specific Type</label>
              <select 
                id="defect-type"
                className="w-full p-4 bg-bg border border-soft rounded-lg focus:border-primary focus:outline-none text-textDefault transition-colors appearance-none"
                value={defectType}
                onChange={e => setDefectType(e.target.value)}
              >
                {DEFECT_TYPES[category].map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>

            <div>
              <label htmlFor="defect-area" className="block font-bold text-textDefault mb-2 uppercase tracking-wide font-mono text-xs">Affected Area (m²)</label>
              <input 
                id="defect-area"
                type="number" 
                step="0.1"
                min="0"
                placeholder="e.g. 15.5"
                className="w-full p-4 bg-bg border border-soft rounded-lg focus:border-primary focus:outline-none text-textDefault placeholder-text3 transition-colors"
                value={affectedArea}
                onChange={e => setAffectedArea(e.target.value)}
              />
              <p className="mt-1 text-xs text-text3">Leave blank if it was not measured.</p>
            </div>
          </div>

          <div>
             <label htmlFor="defect-severity" className="block border-l-4 border-warning pl-3 font-bold text-textDefault mb-2 uppercase tracking-wide font-mono text-xs">
                Structural Severity Level (1-5)
             </label>
             <input 
                id="defect-severity"
                type="range" 
                min="1" max="5" 
                value={severity}
                onChange={e => setSeverity(e.target.value)}
                className="w-full h-2 bg-borderDark rounded-lg appearance-none cursor-pointer accent-warning" 
             />
             <div className="flex justify-between text-xs text-text3 font-mono mt-2 px-1">
               {[1, 2, 3, 4, 5].map((level) => (
                 <span key={level} className={Number(severity) === level ? "font-bold text-warning border-b border-warning" : ""}>
                   {level} · {severityLabel(level)}
                 </span>
               ))}
             </div>
             <p className="mt-2 text-sm font-semibold text-textDefault">Current: Level {severity} — {severityLabel(Number(severity))}</p>
          </div>

          <div>
            <label htmlFor="defect-notes" className="block font-bold text-textDefault mb-2 uppercase tracking-wide font-mono text-xs">Engineering Field Notes & Recommendations *</label>
            <textarea 
              id="defect-notes"
              required
              rows={4}
              maxLength={4000}
              placeholder="Provide a detailed engineering observation. Mention surrounding environmental factors, visible stresses, and proposed mitigation..."
              className="w-full p-4 bg-bg border border-soft rounded-lg focus:border-primary focus:outline-none text-textDefault placeholder-text3 transition-colors resize-none"
              value={description}
              onChange={e => setDescription(e.target.value)}
            ></textarea>
            <p className="mt-1 text-right text-xs text-text3">{description.length.toLocaleString()}/4,000</p>
          </div>
        </section>

        {similar.length > 0 && !similarDismissed && (
          <div role="alert" className="rounded-xl border border-warning/40 bg-warning/10 p-4 sm:p-5">
            <p className="font-bold text-textDefault">Similar open report{similar.length > 1 ? "s" : ""} already exist{similar.length > 1 ? "" : "s"}</p>
            <p className="mt-1 text-sm text-text2">
              Check these first — your report may already be on record. If it is a different issue, carry on below.
            </p>
            <ul className="mt-3 space-y-2">
              {similar.map((d) => (
                <li key={d.id}>
                  <Link href={`/dashboard/defects/${d.id}`} className="text-sm font-semibold text-primary hover:underline">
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
              This is a different issue — continue
            </button>
          </div>
        )}

        <section className="space-y-6">
          <h2 className="text-lg font-bold text-textDefault">Photographic evidence</h2>           <div>
              <label className="block font-bold text-textDefault mb-2 uppercase tracking-wide font-mono text-xs">Photographic Evidence ({photoPreviews.length}/4) — optional</label>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                 {photoPreviews.map((preview, idx) => (
                    <div key={idx} className="relative aspect-square rounded-lg border border-soft overflow-hidden bg-bg">
                      <Image src={preview} alt={`Photo ${idx + 1} preview`} fill className="object-cover" />
                      <button 
                        type="button" 
                        onClick={() => removePhoto(idx)}
                        aria-label={`Remove photo ${idx + 1}`}
                        className="absolute top-2 right-2 p-1 bg-black/50 text-white rounded-full hover:bg-danger transition-colors backdrop-blur-sm"
                      >
                        <X size={14} />
                      </button>
                    </div>
                 ))}
                 
                 {photoPreviews.length < 4 && (
                   <label className="aspect-square rounded-lg border-2 border-dashed border-soft hover:border-primary hover:bg-primary/5 transition-all flex flex-col items-center justify-center cursor-pointer text-text3 hover:text-primary">
                     <UploadCloud size={24} className="mb-2" />
                     <span className="text-xs font-mono uppercase">Upload Photo</span>
                     <input type="file" accept="image/jpeg, image/png, image/webp" multiple onChange={handlePhotoSelect} className="hidden" />
                   </label>
                 )}
              </div>
           </div>
        </section>

        {formError && (
          <p role="alert" className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
            {formError}
          </p>
        )}

        <div className="pt-6">
          <button 
            type="submit" 
            disabled={loading || uploadingPhotos} 
            className="w-full py-4 bg-primary hover:brightness-110 text-white font-bold rounded-lg transition-all flex items-center justify-center gap-2 transform active:scale-[0.99] disabled:opacity-70 disabled:cursor-not-allowed"
          >
            {(loading || uploadingPhotos) ? (
               <span className="animate-pulse">{uploadingPhotos ? "Uploading photos…" : "Saving…"}</span>
            ) : "Submit Field Assessment"}
          </button>
        </div>

      </form>
    </div>
  );
}

