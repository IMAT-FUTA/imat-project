"use client";

import { ChangeEvent, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import optimizeCloudinaryUrl from "@/lib/cloudinary";
import Image from "next/image";
import { createSupabaseClient } from "@/lib/supabase/client";
import { Trash2, Upload, Edit2, Check, X } from "lucide-react";
import { toast } from "react-hot-toast";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import { sanitizePlainText, sanitizeNumericText } from "@/lib/inputSanitizer";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import RoleBadge from "@/components/RoleBadge";
import { platformPublicId, validateImageFile } from "@/lib/validateImageFile";
import { requestDataDeletion } from "./actions";
import { FormSkeleton } from "@/components/ui/skeleton";

type ProfileRow = {
  id: string;
  full_name: string | null;
  email: string | null;
  role: string | null;
  phone: string | null;
  level: number | null;
  matric_no: string | null;
  status: string | null;
  joined_at: string | null;
  avatar_url: string | null;
  notifications_enabled: boolean | null;
  notify_news: boolean | null;
  notify_defects: boolean | null;
  notify_approvals: boolean | null;
};

type PrefsState = {
  master: boolean;
  news: boolean;
  defects: boolean;
  approvals: boolean;
};

const PREF_COLUMNS: Record<keyof PrefsState, "notifications_enabled" | "notify_news" | "notify_defects" | "notify_approvals"> = {
  master: "notifications_enabled",
  news: "notify_news",
  defects: "notify_defects",
  approvals: "notify_approvals",
};

export default function DashboardProfilePage() {
  const supabase = useMemo(() => createSupabaseClient(), []);
  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [editedName, setEditedName] = useState("");
  const [editingLevel, setEditingLevel] = useState(false);
  const [editedLevel, setEditedLevel] = useState<string>("");
  const [editingPhone, setEditingPhone] = useState(false);
  const [editedPhone, setEditedPhone] = useState("");
  const [editingMatric, setEditingMatric] = useState(false);
  const [editedMatric, setEditedMatric] = useState("");
  const [confirmRemovePicture, setConfirmRemovePicture] = useState(false);
  const [fieldError, setFieldError] = useState<{ name?: string; level?: string; phone?: string; matric?: string }>({});
  // "Waiting for you": the member's own pending work, so nothing they owe
  // sits quietly on another page.
  const [waiting, setWaiting] = useState<{
    volunteerPending: number;
    news: number;
    wiki: number;
    evidence: number;
    reports: number;
    assignedDefects: number;
  } | null>(null);
  const [prefs, setPrefs] = useState<PrefsState>({ master: false, news: true, defects: true, approvals: true });
  const [prefsSaving, setPrefsSaving] = useState<keyof PrefsState | null>(null);
  const [deletionRequestedAt, setDeletionRequestedAt] = useState<string | null>(null);
  const [confirmDeletion, setConfirmDeletion] = useState(false);
  const [deletionBusy, setDeletionBusy] = useState(false);

  useEffect(() => {
    const loadProfile = async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session) {
        setLoading(false);
        return;
      }

      const { data, error } = await supabase
        .from("users")
        .select("id, full_name, email, role, phone, level, matric_no, status, joined_at, avatar_url, notifications_enabled, notify_news, notify_defects, notify_approvals")
        .eq("id", session.user.id)
        .single();

      if (error || !data) {
        toast.error("Could not load your profile.");
      } else {
        setProfile(data as ProfileRow);
        setEditedName(data.full_name || "");
        setEditedPhone(data.phone || "");
        setEditedLevel(data.level ? String(data.level) : "");
        setEditedMatric((data as ProfileRow).matric_no || "");
        setPrefs({
          master: Boolean(data.notifications_enabled),
          news: data.notify_news ?? true,
          defects: data.notify_defects ?? true,
          approvals: data.notify_approvals ?? true,
        });
      }

      // "Waiting for you" counts: drafts/pending the member authored,
      // volunteer hours awaiting verification, and open defects assigned
      // to them. Count queries only — no rows are read.
      const userId = session.user.id;
      type CountFilter = ["eq" | "neq" | "in" | "is", string, string | string[] | null];
      const countRows = async (table: string, filters: CountFilter[]) => {
        let query = supabase.from(table).select("id", { count: "exact", head: true });
        for (const [method, column, value] of filters) {
          if (method === "eq") query = query.eq(column, value as string);
          else if (method === "neq") query = query.neq(column, value as string);
          else if (method === "in") query = query.in(column, value as string[]);
          else if (method === "is") query = query.is(column, value as null);
        }
        const { count, error: countError } = await query;
        return countError ? 0 : (count ?? 0);
      };
      const [volunteerPending, news, wiki, evidence, reports, assignedDefects] = await Promise.all([
        countRows("volunteer_logs", [["eq", "member_id", userId], ["is", "verified_by", null]]),
        countRows("announcements", [["eq", "author_id", userId], ["in", "status", ["draft", "pending_approval"]]]),
        countRows("wiki_pages", [["eq", "author_id", userId], ["in", "status", ["draft", "pending_approval"]]]),
        countRows("evidence_gallery", [["eq", "created_by", userId], ["in", "status", ["draft", "pending_approval"]]]),
        countRows("reports", [["eq", "authored_by", userId], ["in", "status", ["draft", "pending_approval"]]]),
        countRows("defects", [["eq", "assigned_to", userId], ["neq", "status", "resolved"]]),
      ]);
      setWaiting({ volunteerPending, news, wiki, evidence, reports, assignedDefects });

      const { data: deletionRequest } = await supabase
        .from("data_deletion_requests")
        .select("requested_at")
        .eq("user_id", session.user.id)
        .eq("status", "pending")
        .maybeSingle();
      if (deletionRequest) {
        setDeletionRequestedAt(deletionRequest.requested_at as string);
      }

      setLoading(false);
    };

    void loadProfile();
  }, [supabase]);

  const uploadToCloudinary = async (file: File) => {
    const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
    const uploadPreset =
      process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET_ANNOUNCEMENTS ||
      process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET_PHOTOS;

    if (!cloudName || !uploadPreset) {
      throw new Error("Cloudinary upload settings are missing.");
    }

    const formData = new FormData();
    formData.append("file", file);
    formData.append("upload_preset", uploadPreset);
    // Stored under a platform-generated name, never the uploader's filename.
    formData.append("public_id", platformPublicId("imat/avatars"));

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

  const saveAvatarUrl = async (avatarUrl: string | null) => {
    if (!profile) return;

    setSaving(true);
    const { error } = await supabase
      .from("users")
      .update({ avatar_url: avatarUrl })
      .eq("id", profile.id);

    if (error) {
      toast.error("Could not save profile picture.");
    } else {
      setProfile({ ...profile, avatar_url: avatarUrl });
      toast.success(avatarUrl ? "Profile picture updated." : "Profile picture removed.");
    }
    setSaving(false);
  };

  const saveFullName = async () => {
    if (!profile) return;
    
    const trimmedName = editedName.trim();
    const safeName = sanitizePlainText(trimmedName, 120);
    if (!safeName) {
      setFieldError({ name: "Name cannot be empty." });
      return;
    }
    setFieldError({});

    setSaving(true);
    const { error } = await supabase
      .from("users")
      .update({ full_name: safeName })
      .eq("id", profile.id);

    if (error) {
      toast.error("Could not update your name.");
      setSaving(false);
      return;
    }

    setProfile({ ...profile, full_name: safeName });
    setEditingName(false);
    toast.success("Name updated successfully.");
    setSaving(false);
  };

  const cancelEditName = () => {
    setEditedName(profile?.full_name || "");
    setEditingName(false);
  };

  const saveLevel = async () => {
    if (!profile) return;

    const parsed = Number(sanitizeNumericText(editedLevel, 4));
    if (!Number.isInteger(parsed) || parsed < 200 || parsed > 500) {
      setFieldError({ level: "Pick a level between 200 and 500." });
      return;
    }
    setFieldError({});

    setSaving(true);
    const { error } = await supabase
      .from("users")
      .update({ level: parsed })
      .eq("id", profile.id);

    if (error) {
      toast.error("Could not update your level.");
      setSaving(false);
      return;
    }

    setProfile({ ...profile, level: parsed });
    setEditingLevel(false);
    toast.success("Level updated successfully.");
    setSaving(false);
  };

  const cancelEditLevel = () => {
    setEditedLevel(profile?.level ? String(profile.level) : "");
    setEditingLevel(false);
  };

  const savePhone = async () => {
    if (!profile) return;

    // Same shape as the /apply form: exactly 11 digits.
    const digits = sanitizeNumericText(editedPhone, 11);
    if (!/^\d{11}$/.test(digits)) {
      setFieldError({ phone: "Enter an 11-digit phone number, e.g. 08030000000." });
      return;
    }
    setFieldError({});

    setSaving(true);
    const { error } = await supabase
      .from("users")
      .update({ phone: digits })
      .eq("id", profile.id);

    if (error) {
      toast.error("Could not update your phone number.");
      setSaving(false);
      return;
    }

    setProfile({ ...profile, phone: digits });
    setEditingPhone(false);
    toast.success("Phone number updated successfully.");
    setSaving(false);
  };

  const cancelEditPhone = () => {
    setEditedPhone(profile?.phone || "");
    setEditingPhone(false);
  };

  const saveMatric = async () => {
    if (!profile) return;

    // FUTA matric format, e.g. CVE/22/9918: 2–4 letters, two digits, four digits.
    const value = sanitizePlainText(editedMatric.trim(), 20).toUpperCase();
    if (!/^[A-Za-z]{2,4}\/\d{2}\/\d{4}$/.test(value)) {
      setFieldError({ matric: "Enter your matric number, e.g. CVE/22/9918." });
      return;
    }
    setFieldError({});

    setSaving(true);
    const { error } = await supabase
      .from("users")
      .update({ matric_no: value })
      .eq("id", profile.id);

    if (error) {
      toast.error("Could not update your matric number.");
      setSaving(false);
      return;
    }

    setProfile({ ...profile, matric_no: value });
    setEditingMatric(false);
    toast.success("Matric number updated successfully.");
    setSaving(false);
  };

  const cancelEditMatric = () => {
    setEditedMatric(profile?.matric_no || "");
    setEditingMatric(false);
  };

  const savePref = async (key: keyof PrefsState, value: boolean) => {
    if (!profile || prefsSaving) return;
    const previous = prefs;
    setPrefs({ ...prefs, [key]: value });
    setPrefsSaving(key);
    const { error } = await supabase
      .from("users")
      .update({ [PREF_COLUMNS[key]]: value })
      .eq("id", profile.id);
    if (error) {
      setPrefs(previous);
      toast.error("Could not save that preference.");
    } else {
      toast.success("Preference saved.");
    }
    setPrefsSaving(null);
  };

  const handleRequestDeletion = async () => {
    setDeletionBusy(true);
    const result = await requestDataDeletion();
    setDeletionBusy(false);
    setConfirmDeletion(false);
    if (!result.ok) {
      toast.error(result.error || "Could not record your request.");
      return;
    }
    setDeletionRequestedAt(new Date().toISOString());
    toast.success("Request recorded — the team will handle it.");
  };

  const onChooseFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    // Checked by real magic bytes, not the extension or the browser's MIME
    // type — either can be faked by renaming a file.
    const checked = await validateImageFile(file, {
      allowed: ["jpg", "png", "webp", "avif"],
      maxBytes: 2 * 1024 * 1024,
    });
    if (!checked.ok) {
      toast.error(checked.reason);
      return;
    }

    setUploading(true);
    try {
      const avatarUrl = await uploadToCloudinary(file);
      await saveAvatarUrl(avatarUrl);
    } catch {
      console.error("Profile image upload failed.");
      toast.error("Could not upload that image. Try another file.");
    } finally {
      setUploading(false);
    }
  };

  if (loading) {
    return <FormSkeleton />;
  }

  if (!profile) {
    return (
      <div className="glass-panel rounded-xl p-8 text-center">
        <p className="text-text3">Your profile could not be loaded.</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-4 rounded-lg border border-primary bg-primary/10 px-4 py-2 text-sm font-semibold text-primary hover:bg-primary/15"
        >
          Try again
        </button>
      </div>
    );
  }

  const initials = (profile.full_name || profile.email || "M").slice(0, 1).toUpperCase();
  const joinedDate = profile.joined_at
    ? new Date(profile.joined_at).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : "Not recorded";

   return (
     <div className="mx-auto max-w-3xl px-4 py-6 animate-in fade-in duration-500 sm:px-6">
       <Breadcrumbs className="mb-8" />
       <h1 className="text-2xl md:text-3xl font-bold text-textDefault mb-2">Profile Settings</h1>
      <p className="text-text2 mb-8">Manage your name, phone, level, matric number, and display picture for the dashboard, member pages, and homepage highlights.</p>

      {waiting && (
        <div className="mb-6 rounded-xl border border-soft bg-bg2 p-4">
          <h2 className="text-sm font-bold uppercase tracking-wider text-text3">Waiting for you</h2>
          {waiting.volunteerPending === 0 &&
          waiting.news === 0 &&
          waiting.wiki === 0 &&
          waiting.evidence === 0 &&
          waiting.reports === 0 &&
          waiting.assignedDefects === 0 ? (
            <p className="mt-2 text-sm text-text2">Nothing waiting for you — you&apos;re all caught up.</p>
          ) : (
            <ul className="mt-2 space-y-1.5 text-sm">
              {waiting.assignedDefects > 0 && (
                <li>
                  <Link href="/dashboard/defects?mine=1" className="font-semibold text-primary hover:underline">
                    {waiting.assignedDefects} open defect{waiting.assignedDefects === 1 ? "" : "s"} assigned to you →
                  </Link>
                </li>
              )}
              {waiting.news > 0 && (
                <li>
                  <Link href="/dashboard/news?mine=1" className="font-semibold text-primary hover:underline">
                    {waiting.news} news item{waiting.news === 1 ? "" : "s"} in draft or waiting for review →
                  </Link>
                </li>
              )}
              {waiting.wiki > 0 && (
                <li>
                  <Link href="/dashboard/wiki?mine=1" className="font-semibold text-primary hover:underline">
                    {waiting.wiki} wiki page{waiting.wiki === 1 ? "" : "s"} in draft or waiting for review →
                  </Link>
                </li>
              )}
              {waiting.evidence > 0 && (
                <li>
                  <Link href="/dashboard/evidence?mine=1" className="font-semibold text-primary hover:underline">
                    {waiting.evidence} evidence item{waiting.evidence === 1 ? "" : "s"} in draft or waiting for review →
                  </Link>
                </li>
              )}
              {waiting.reports > 0 && (
                <li>
                  <Link href="/dashboard/reports?status=my_drafts" className="font-semibold text-primary hover:underline">
                    {waiting.reports} report{waiting.reports === 1 ? "" : "s"} in draft or waiting for review →
                  </Link>
                </li>
              )}
              {waiting.volunteerPending > 0 && (
                <li>
                  <Link href="/dashboard/volunteer" className="font-semibold text-primary hover:underline">
                    {waiting.volunteerPending} volunteer {waiting.volunteerPending === 1 ? "entry" : "entries"} waiting for verification →
                  </Link>
                </li>
              )}
            </ul>
          )}
        </div>
      )}

      <div className="glass-panel rounded-xl p-6 md:p-8">
        <div className="flex flex-col sm:flex-row items-center sm:items-start gap-5">
            <div className="h-20 w-20 rounded-full border border-soft overflow-hidden bg-primary/10 flex items-center justify-center text-lg font-bold text-textDefault">
            {profile.avatar_url ? (
              <Image
                src={profile.avatar_url && profile.avatar_url.includes('res.cloudinary.com') ? optimizeCloudinaryUrl(profile.avatar_url) : profile.avatar_url}
                alt={profile.full_name ?? "Member"}
                width={80}
                height={80}
                unoptimized
                className="h-full w-full object-cover"
              />
            ) : (
              initials
            )}
          </div>

          <div className="text-center sm:text-left flex-1">
            {!editingName ? (
              <div className="flex items-center gap-2 rounded-lg px-1 py-1">
                <h2 className="text-xl font-bold text-textDefault truncate">{profile.full_name ?? "IMAT Member"}</h2>
                <button
                  type="button"
                  onClick={() => setEditingName(true)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-soft px-2 py-1 text-xs font-semibold text-text3 transition-colors hover:border-primary hover:text-primary"
                >
                  <Edit2 size={12} /> Edit
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <input
                  type="text"
                  value={editedName}
                  onChange={(e) => setEditedName(e.target.value)}
                  maxLength={100}
                  className="px-3 py-2 rounded-lg border border-primary bg-bg text-textDefault placeholder-text3 focus:outline-none focus:ring-2 focus:ring-primary/50"
                  placeholder="Enter your full name"
                  autoFocus
                  disabled={saving}
                />
                {fieldError.name && <p role="alert" className="text-xs text-danger">{fieldError.name}</p>}
                <div className="flex gap-2">
                  <button
                    onClick={saveFullName}
                    disabled={saving}
                    className="inline-flex items-center gap-1 rounded-lg border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/20 transition-colors disabled:opacity-50"
                  >
                    <Check size={14} /> Save
                  </button>
                  <button
                    onClick={cancelEditName}
                    disabled={saving}
                    className="inline-flex items-center gap-1 rounded-lg border border-soft bg-bg3 px-3 py-1.5 text-xs font-semibold text-text3 hover:bg-borderDark transition-colors disabled:opacity-50"
                  >
                    <X size={14} /> Cancel
                  </button>
                </div>
              </div>
            )}
            <p className="text-sm text-text2 mt-2 break-all">{profile.email}</p>
            <RoleBadge role={profile.role} className="mt-1" />
            <p className="mt-1 text-xs text-text3">Your email cannot be changed here. <a href="/auth/forgot-password" className="font-semibold text-primary hover:underline">Change your password</a></p>
          </div>
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-soft bg-bg p-3">
            <p className="text-[10px] font-mono uppercase tracking-wider text-text3">Phone</p>
            {!editingPhone ? (
              <div className="mt-2 flex items-center justify-between gap-2 rounded-lg px-1 py-1">
                <p className="text-sm font-semibold text-textDefault break-all">{profile.phone || "Not set"}</p>
                <button
                  type="button"
                  onClick={() => setEditingPhone(true)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-soft px-2 py-1 text-xs font-semibold text-text3 transition-colors hover:border-primary hover:text-primary"
                >
                  <Edit2 size={12} /> Edit
                </button>
              </div>
            ) : (
              <div className="mt-2 space-y-2">
                <input
                  type="tel"
                  value={editedPhone}
                  onChange={(event) => setEditedPhone(event.target.value)}
                  maxLength={11}
                  inputMode="numeric"
                  className="w-full rounded-lg border border-primary bg-bg px-2.5 py-2 text-sm text-textDefault placeholder-text3 focus:outline-none focus:ring-2 focus:ring-primary/50"
                  placeholder="08000000000"
                  autoFocus
                  disabled={saving}
                />
                {fieldError.phone && <p role="alert" className="text-xs text-danger">{fieldError.phone}</p>}
                <div className="flex gap-2">
                  <button
                    onClick={savePhone}
                    disabled={saving}
                    className="inline-flex items-center gap-1 rounded-lg border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary hover:bg-primary/20 transition-colors disabled:opacity-50"
                  >
                    <Check size={12} /> Save
                  </button>
                  <button
                    onClick={cancelEditPhone}
                    disabled={saving}
                    className="inline-flex items-center gap-1 rounded-lg border border-soft bg-bg3 px-2.5 py-1 text-xs font-semibold text-text3 hover:bg-borderDark transition-colors disabled:opacity-50"
                  >
                    <X size={12} /> Cancel
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-soft bg-bg p-3">
            <p className="text-[10px] font-mono uppercase tracking-wider text-text3">Current Level</p>
            {!editingLevel ? (
              <div className="mt-2 flex items-center justify-between gap-2 rounded-lg px-1 py-1">
                <p className="text-sm font-semibold text-textDefault">{profile.level ? `${profile.level}L` : "Not set"}</p>
                <button
                  type="button"
                  onClick={() => setEditingLevel(true)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-soft px-2 py-1 text-xs font-semibold text-text3 transition-colors hover:border-primary hover:text-primary"
                >
                  <Edit2 size={12} /> Edit
                </button>
              </div>
            ) : (
              <div className="mt-2 space-y-2">
                <select
                  value={editedLevel}
                  onChange={(event) => setEditedLevel(event.target.value)}
                  className="w-full rounded-lg border border-primary bg-bg px-2.5 py-2 text-sm text-textDefault focus:outline-none focus:ring-2 focus:ring-primary/50"
                  disabled={saving}
                >
                  <option value="">Select level</option>
                  <option value="200">200L</option>
                  <option value="300">300L</option>
                  <option value="400">400L</option>
                  <option value="500">500L</option>
                </select>
                {fieldError.level && <p role="alert" className="text-xs text-danger">{fieldError.level}</p>}
                <div className="flex gap-2">
                  <button
                    onClick={saveLevel}
                    disabled={saving}
                    className="inline-flex items-center gap-1 rounded-lg border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary hover:bg-primary/20 transition-colors disabled:opacity-50"
                  >
                    <Check size={12} /> Save
                  </button>
                  <button
                    onClick={cancelEditLevel}
                    disabled={saving}
                    className="inline-flex items-center gap-1 rounded-lg border border-soft bg-bg3 px-2.5 py-1 text-xs font-semibold text-text3 hover:bg-borderDark transition-colors disabled:opacity-50"
                  >
                    <X size={12} /> Cancel
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-soft bg-bg p-3">
            <p className="text-[10px] font-mono uppercase tracking-wider text-text3">Matric number</p>
            {!editingMatric ? (
              <div className="mt-2 flex items-center justify-between gap-2 rounded-lg px-1 py-1">
                <p className="text-sm font-semibold text-textDefault break-all">{profile.matric_no || "Not set"}</p>
                <button
                  type="button"
                  onClick={() => setEditingMatric(true)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-soft px-2 py-1 text-xs font-semibold text-text3 transition-colors hover:border-primary hover:text-primary"
                >
                  <Edit2 size={12} /> Edit
                </button>
              </div>
            ) : (
              <div className="mt-2 space-y-2">
                <input
                  type="text"
                  value={editedMatric}
                  onChange={(event) => setEditedMatric(event.target.value)}
                  maxLength={20}
                  className="w-full rounded-lg border border-primary bg-bg px-2.5 py-2 text-sm text-textDefault placeholder-text3 focus:outline-none focus:ring-2 focus:ring-primary/50"
                  placeholder="CVE/22/9918"
                  autoFocus
                  disabled={saving}
                />
                {fieldError.matric && <p role="alert" className="text-xs text-danger">{fieldError.matric}</p>}
                <div className="flex gap-2">
                  <button
                    onClick={saveMatric}
                    disabled={saving}
                    className="inline-flex items-center gap-1 rounded-lg border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary hover:bg-primary/20 transition-colors disabled:opacity-50"
                  >
                    <Check size={12} /> Save
                  </button>
                  <button
                    onClick={cancelEditMatric}
                    disabled={saving}
                    className="inline-flex items-center gap-1 rounded-lg border border-soft bg-bg3 px-2.5 py-1 text-xs font-semibold text-text3 hover:bg-borderDark transition-colors disabled:opacity-50"
                  >
                    <X size={12} /> Cancel
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-soft bg-bg p-3">
            <p className="text-[10px] font-mono uppercase tracking-wider text-text3">Status <span className="normal-case text-text3/70">· view only</span></p>
            <p className="mt-2 text-sm font-semibold text-textDefault capitalize">{profile.status ?? "active"}</p>
          </div>

          <div className="rounded-xl border border-soft bg-bg p-3">
            <p className="text-[10px] font-mono uppercase tracking-wider text-text3">Joined <span className="normal-case text-text3/70">· view only</span></p>
            <p className="mt-2 text-sm font-semibold text-textDefault">{joinedDate}</p>
          </div>
        </div>

        <div className="mt-8 grid gap-3 sm:grid-cols-2">
          <label className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-primary/40 bg-primary/10 px-4 py-3 text-sm font-semibold text-primary hover:bg-primary/20 transition-colors">
            <Upload size={16} />
            {uploading ? "Uploading..." : "Upload new picture"}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/avif"
              className="hidden"
              onChange={onChooseFile}
              disabled={uploading || saving}
            />
          </label>

          {profile.avatar_url ? null : (
            <p className="text-center text-xs text-text3 sm:text-left">No profile picture to remove — upload one above.</p>
          )}
          <button
            type="button"
            onClick={() => setConfirmRemovePicture(true)}
            disabled={saving || uploading || !profile.avatar_url}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-danger/40 bg-danger/10 px-4 py-3 text-sm font-semibold text-danger hover:bg-danger/20 transition-colors disabled:opacity-50"
          >
            <Trash2 size={16} /> Remove picture
          </button>
        </div>
        <p className="mt-3 text-center text-xs text-text3 sm:text-left">JPG, PNG, WebP or AVIF, up to 2 MB.</p>

        <ConfirmDialog
          open={confirmRemovePicture}
          title="Remove your profile picture?"
          description="Your picture will be replaced with your initial. You can upload a new one any time."
          confirmLabel="Yes, remove"
          busy={saving}
          onConfirm={() => {
            setConfirmRemovePicture(false);
            void saveAvatarUrl(null);
          }}
          onClose={() => setConfirmRemovePicture(false)}
        />

        {(saving || uploading) && (
          <div className="mt-4 text-xs text-text3 font-mono uppercase tracking-wider">Saving changes...</div>
        )}
      </div>

      <div className="glass-panel mt-6 rounded-xl p-6 md:p-8">
        <h2 className="text-lg font-bold text-textDefault">Notification preferences</h2>
        <p className="mt-1 text-sm text-text2">
          Choose which updates reach you by email, in-app alert and browser notification. Turning alerts off stops
          everything; the choices below refine what you get while alerts are on.
        </p>

        <div className="mt-5 space-y-4">
          <PrefToggleRow
            label="Alerts on"
            description="Master switch — email and in-app alerts for every kind of update below."
            checked={prefs.master}
            busy={prefsSaving === "master"}
            onToggle={() => void savePref("master", !prefs.master)}
          />
          <div className={!prefs.master ? "pointer-events-none opacity-50" : undefined}>
            <PrefToggleRow
              label="News broadcasts"
              description="New posts published on the Newsroom — convocation, campus news, maintenance updates."
              checked={prefs.news}
              busy={prefsSaving === "news"}
              onToggle={() => void savePref("news", !prefs.news)}
            />
          </div>
          <div className={!prefs.master ? "pointer-events-none opacity-50" : undefined}>
            <PrefToggleRow
              label="Defect status updates"
              description="When a defect you reported, are assigned to, or oversee changes status or gets reassigned."
              checked={prefs.defects}
              busy={prefsSaving === "defects"}
              onToggle={() => void savePref("defects", !prefs.defects)}
            />
          </div>
          <div className={!prefs.master ? "pointer-events-none opacity-50" : undefined}>
            <PrefToggleRow
              label="Approval decisions &amp; requests"
              description="When your news, wiki or evidence item is approved or returned, and when an item waits for your review."
              checked={prefs.approvals}
              busy={prefsSaving === "approvals"}
              onToggle={() => void savePref("approvals", !prefs.approvals)}
            />
          </div>
        </div>

        {!prefs.master && (
          <p className="mt-4 text-xs text-text3">Alerts are off — turn them on above to choose which updates you get.</p>
        )}
        <p className="mt-2 text-xs text-text3">
          Browser pop-up notifications are switched on per device from the alerts button on the{" "}
          <Link href="/newsroom" className="font-semibold text-primary hover:underline">
            Newsroom page
          </Link>
          .
        </p>
      </div>

      <div className="glass-panel mt-6 rounded-xl p-6 md:p-8">
        <h2 className="text-lg font-bold text-textDefault">Your data</h2>
        <p className="mt-1 text-sm text-text2">
          Under the Nigeria Data Protection Act 2023 you can ask for your personal data to be deleted.
          The team handles each request by hand, so it may take a few days. Public defect reports you
          submitted stay on the public record, but your name and contact details are removed from them.
        </p>
        {deletionRequestedAt ? (
          <p className="mt-4 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm font-semibold text-warning">
            Deletion requested on{" "}
            {new Date(deletionRequestedAt).toLocaleDateString("en-US", {
              month: "short",
              day: "numeric",
              year: "numeric",
            })}
            {" "}— the team has your request and will handle it.
          </p>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmDeletion(true)}
            disabled={deletionBusy}
            className="mt-4 inline-flex items-center gap-2 rounded-lg border border-danger/40 bg-danger/10 px-4 py-2.5 text-sm font-semibold text-danger transition-colors hover:bg-danger/20 disabled:opacity-50"
          >
            <Trash2 size={16} /> Request data deletion
          </button>
        )}
        <p className="mt-3 text-xs text-text3">
          You can also ask for a copy of your data, or a correction, through the contact form on the{" "}
          <a href="/about" className="font-semibold text-primary hover:underline">About page</a>.
        </p>
      </div>

      <ConfirmDialog
        open={confirmDeletion}
        title="Request deletion of your personal data?"
        description="The team will be notified and will remove your personal details — profile, application and contact messages — by hand. Public defect reports stay on the public record without your name attached. This cannot be undone automatically; ask the team if you change your mind."
        confirmLabel="Yes, request deletion"
        busy={deletionBusy}
        onConfirm={() => void handleRequestDeletion()}
        onClose={() => setConfirmDeletion(false)}
      />
    </div>
  );
}

function PrefToggleRow({
  label,
  description,
  checked,
  busy,
  onToggle,
}: {
  label: string;
  description: string;
  checked: boolean;
  busy: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-xl border border-soft bg-bg p-4">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-textDefault">{label}</p>
        <p className="mt-0.5 text-xs text-text2">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={onToggle}
        disabled={busy}
        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${
          checked ? "bg-primary" : "bg-borderDark"
        }`}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
            checked ? "left-[22px]" : "left-0.5"
          }`}
        />
      </button>
    </div>
  );
}

