"use client";

import { useEffect, useMemo, useState } from "react";
import { createSupabaseClient } from "@/lib/supabase/client";
import { toast } from "react-hot-toast";
import { Loader2, Save, ArrowUp, ArrowDown, ExternalLink } from "lucide-react";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import { canManageSocialLinks } from "@/lib/access";
import { defaultSocialLinks, mergeSocialLinks, type SocialLinkRecord, type SocialPlatform } from "@/lib/socialLinks";
import DraftResumeBanner from "@/components/ui/DraftResumeBanner";
import { useFormDraft } from "@/lib/drafts";
import Link from "next/link";

const SOCIAL_LINKS_DRAFT_KEY = "imat_draft_social_links";

const PLATFORM_INITIAL: Record<SocialPlatform, string> = {
  twitter: "X",
  instagram: "IG",
  github: "GH",
  linkedin: "in",
  youtube: "YT",
  facebook: "f",
};

function isValidSocialUrl(value: string) {
  try {
    const url = new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

type SocialRow = {
  id: string;
  platform: SocialLinkRecord["platform"];
  label: string;
  url: string;
  is_enabled: boolean;
  sort_order: number;
  updated_by: string | null;
  updated_at: string | null;
};

function formatUpdatedAt(value: string | null | undefined) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export default function SocialLinksAdminPage() {
  const supabase = useMemo(() => createSupabaseClient(), []);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [tableMissing, setTableMissing] = useState(false);
  const [links, setLinks] = useState<SocialLinkRecord[]>(defaultSocialLinks);
  // The last saved state, for the dirty check. The form autosaves to
  // localStorage as typed, so opening the footer preview in a new tab
  // (or a reload) never loses an edit in progress.
  const [savedLinks, setSavedLinks] = useState<SocialLinkRecord[]>(defaultSocialLinks);
  const [userId, setUserId] = useState<string | null>(null);
  const [currentUserName, setCurrentUserName] = useState<string | null>(null);
  const [updaterNames, setUpdaterNames] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});

  const isDirty = JSON.stringify(links) !== JSON.stringify(savedLinks);
  const { pendingDraft, resumeDraft, discardDraft, clearDraft } = useFormDraft(
    SOCIAL_LINKS_DRAFT_KEY,
    links,
    (draft) => JSON.stringify(draft) !== JSON.stringify(savedLinks),
    !loading && isAdmin,
  );

  const resumeSavedDraft = () => {
    const data = resumeDraft();
    if (!data) return;
    setLinks(data as SocialLinkRecord[]);
    toast.success("Draft restored.");
  };

  // Warn before a refresh or tab close drops unsaved edits.
  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [isDirty]);

  useEffect(() => {
    const load = async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session?.user?.id) {
        setLoading(false);
        return;
      }

      setUserId(session.user.id);

      const { data: userProfile } = await supabase
        .from("users")
        .select("role, full_name")
        .eq("id", session.user.id)
        .single();

      const allowed = canManageSocialLinks(userProfile?.role);
      setIsAdmin(allowed);
      if (userProfile?.full_name) setCurrentUserName(userProfile.full_name);

      if (!allowed) {
        setLoading(false);
        return;
      }

      const { data, error } = await supabase
        .from("site_social_links")
        .select("id, platform, label, url, is_enabled, sort_order, updated_by, updated_at")
        .order("sort_order", { ascending: true });

      if (error) {
        if (error.code === "42P01") {
          setTableMissing(true);
        }
      } else {
        const merged = mergeSocialLinks((data ?? []) as SocialRow[]);
        setLinks(merged);
        // The loaded rows ARE the saved state — otherwise the just-loaded
        // list would look like an unsaved edit.
        setSavedLinks(merged);

        // Resolve who last updated each link (active members are readable).
        const updaterIds = [...new Set(merged.map((row) => row.updated_by).filter((id): id is string => Boolean(id)))];
        if (updaterIds.length > 0) {
          const { data: updaters } = await supabase
            .from("users")
            .select("id, full_name")
            .in("id", updaterIds);
          if (updaters) {
            setUpdaterNames(
              Object.fromEntries(updaters.map((u) => [u.id, u.full_name ?? "—"]))
            );
          }
        }
      }

      setLoading(false);
    };

    void load();
  }, [supabase]);

  const moveLink = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= links.length) return;
    setLinks((current) => {
      const next = [...current];
      const a = next[index];
      const b = next[target];
      next[index] = { ...b, sort_order: a.sort_order };
      next[target] = { ...a, sort_order: b.sort_order };
      return next;
    });
  };

  const saveChanges = async () => {
    if (!userId) return;

    // A typo'd URL goes live in the public footer — validate before saving.
    const nextErrors: Record<string, string> = {};
    for (const item of links) {
      if (!item.is_enabled) continue;
      if (!item.url.trim()) {
        nextErrors[item.platform] = "Add a URL or turn this link off.";
      } else if (!isValidSocialUrl(item.url)) {
        nextErrors[item.platform] = "That is not a valid http(s) URL — check for typos.";
      }
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      toast.error("Fix the highlighted links before saving.");
      return;
    }

    setSaving(true);

    const payload = links.map((item) => ({
      platform: item.platform,
      label: item.label,
      url: item.url,
      is_enabled: item.is_enabled,
      sort_order: item.sort_order,
      updated_by: userId,
    }));

    const { error } = await supabase.from("site_social_links").upsert(payload, { onConflict: "platform" });

    if (error) {
      toast.error("Could not save social links.");
    } else {
      // Stamp the just-saved state so "Last updated by" is fresh without a reload.
      const now = new Date().toISOString();
      const stamped = links.map((row) => ({ ...row, updated_by: userId, updated_at: now }));
      setLinks(stamped);
      // The saved state moves with the save: the form is clean again and
      // the autosaved draft is cleared.
      setSavedLinks(stamped);
      clearDraft();
      if (currentUserName) {
        setUpdaterNames((current) => ({ ...current, [userId]: currentUserName }));
      }
      toast.success("Social links updated.");
    }

    setSaving(false);
  };

  if (loading) {
    return (
      <div className="glass-panel rounded-xl p-8 text-center text-text3">
        <Loader2 size={18} className="mx-auto mb-3 animate-spin" />
        Loading social links manager...
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-2xl animate-in fade-in duration-500 pb-20">
        <Breadcrumbs className="mb-8" />
        <div className="glass-panel rounded-xl p-8 text-center">
          <h1 className="text-xl font-bold text-textDefault">Access denied</h1>
          <p className="mt-2 text-sm text-text2">
            Only the owner and admins can manage social links.
          </p>
          <Link href="/dashboard" className="mt-4 inline-block rounded-lg border border-primary bg-primary/10 px-4 py-2 text-sm font-semibold text-primary hover:bg-primary/15">
            Back to the dashboard
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-8 px-4 py-6 sm:px-6">
      <Breadcrumbs className="mb-2" />

      <div className="glass-panel rounded-xl p-6 md:p-8">
        <h1 className="text-2xl font-bold text-textDefault">Social Links Manager</h1>
        <p className="mt-2 text-sm text-text2">
          Update social URLs and toggle visibility. Disabled links show dimmed and cannot be clicked in the public footer dock.
        </p>
        <p className="mt-3 text-sm">
          <a href="/" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline">
            <ExternalLink size={14} /> See the footer dock on the homepage
          </a>
          <span className="text-text3"> — that is where these links appear.</span>
        </p>
      </div>

      {tableMissing && (
        <div className="rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm text-warning">
          Missing table: <strong>site_social_links</strong>. Add the SQL block in <code>supabase_schema.sql</code> to enable persistence.
        </div>
      )}

      <div className="glass-panel rounded-xl p-6 md:p-8">
        {pendingDraft && (
          <DraftResumeBanner
            savedAt={pendingDraft.savedAt}
            onResume={resumeSavedDraft}
            onDiscard={discardDraft}
          />
        )}
        {isDirty && (
          <p className="mb-4 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm font-semibold text-warning">
            Unsaved changes — your edits are autosaved on this device.
          </p>
        )}
        <div className="space-y-4">
          {links.map((item, index) => (
            <div key={item.platform} className="rounded-xl border border-soft bg-bg p-4">
              <div className="mb-3 flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-primary/20 bg-primary/10 text-xs font-bold text-primary">
                    {PLATFORM_INITIAL[item.platform]}
                  </span>
                  <p className="truncate text-sm font-semibold text-textDefault">{item.label}</p>
                  <span className="shrink-0 text-xs text-text3">#{index + 1} in the footer</span>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    aria-label={`Move ${item.label} up`}
                    title="Move up"
                    disabled={index === 0 || tableMissing}
                    onClick={() => moveLink(index, -1)}
                    className="rounded p-1.5 text-text3 transition-colors hover:bg-bg3 hover:text-primary disabled:opacity-30"
                  >
                    <ArrowUp size={14} />
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${item.label} down`}
                    title="Move down"
                    disabled={index === links.length - 1 || tableMissing}
                    onClick={() => moveLink(index, 1)}
                    className="rounded p-1.5 text-text3 transition-colors hover:bg-bg3 hover:text-primary disabled:opacity-30"
                  >
                    <ArrowDown size={14} />
                  </button>
                  <label className="ml-1 inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-text3">
                    <input
                      type="checkbox"
                      checked={item.is_enabled}
                      disabled={tableMissing}
                      onChange={(event) => {
                        const checked = event.target.checked;
                        setLinks((current) =>
                          current.map((row, rowIndex) => (rowIndex === index ? { ...row, is_enabled: checked } : row))
                        );
                      }}
                    />
                    Enabled
                  </label>
                </div>
              </div>

              <input
                value={item.url}
                disabled={tableMissing}
                onChange={(event) => {
                  const nextUrl = event.target.value;
                  setLinks((current) =>
                    current.map((row, rowIndex) => (rowIndex === index ? { ...row, url: nextUrl } : row))
                  );
                }}
                className="w-full rounded-lg border border-soft bg-surfaceStrong px-3 py-2 text-sm text-textDefault focus:border-primary focus:outline-none disabled:opacity-50"
                placeholder="https://..."
              />
              {errors[item.platform] && (
                <p role="alert" className="mt-1.5 text-xs text-danger">{errors[item.platform]}</p>
              )}
              {isValidSocialUrl(item.url) && (
                <a
                  href={item.url}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                >
                  <ExternalLink size={12} /> Open to test
                </a>
              )}
              <p className="mt-2 text-xs text-text3">
                {(() => {
                  const updatedDate = formatUpdatedAt(item.updated_at);
                  if (item.updated_by) {
                    const name = updaterNames[item.updated_by] ?? "—";
                    return updatedDate
                      ? `Last updated by ${name} · ${updatedDate}`
                      : `Last updated by ${name}`;
                  }
                  return updatedDate ? `Last updated ${updatedDate}` : "Never updated";
                })()}
              </p>
            </div>
          ))}
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void saveChanges()}
            disabled={saving || tableMissing}
            className="inline-flex items-center gap-2 rounded-lg border border-primary/40 bg-primary/10 px-4 py-2 text-sm font-semibold text-primary transition-colors hover:bg-primary/20 disabled:opacity-50"
          >
            <Save size={16} />
            {saving ? "Saving..." : "Save Social Links"}
          </button>
          {isDirty && (
            <button
              type="button"
              onClick={() => {
                setLinks(savedLinks);
                clearDraft();
                toast.success("Unsaved edits discarded.");
              }}
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg border border-soft px-4 py-2 text-sm font-semibold text-text3 transition-colors hover:border-text3 hover:text-textDefault disabled:opacity-50"
            >
              Discard changes
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
