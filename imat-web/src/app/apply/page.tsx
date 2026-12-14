"use client";

import { useState, FormEvent, useEffect, useRef } from "react";
import { CheckCircle2, RotateCcw, Send } from "lucide-react";
import Link from "next/link";
import { toast } from "react-hot-toast";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import { sanitizeMultilineText, sanitizePlainText, sanitizeEmail, sanitizePhoneNumber, sanitizeNumericText } from "@/lib/inputSanitizer";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { ROLE_DESCRIPTIONS } from "@/lib/roleHierarchy";
import { createSupabaseClient } from "@/lib/supabase/client";
import { FormSkeleton } from "@/components/ui/skeleton";
import ApplicationStatusLookup from "@/components/apply/ApplicationStatusLookup";
import AlreadyMemberModal from "@/components/apply/AlreadyMemberModal";
import WaitlistModal from "@/components/apply/WaitlistModal";
import PendingApplicationModal from "@/components/apply/PendingApplicationModal";

const APPLY_DRAFT_STORAGE_KEY = "imat_apply_form_draft_v1";

type DraftValue = string | string[];

function parseDraft(raw: string): Record<string, DraftValue> | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const output: Record<string, DraftValue> = {};

    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === "string") {
        output[key] = value;
      } else if (Array.isArray(value)) {
        const valid = value.filter((entry): entry is string => typeof entry === "string");
        output[key] = valid;
      }
    }

    return output;
  } catch {
    return null;
  }
}

function buildDraftPayload(formDataObj: FormData): Record<string, DraftValue> {
  const payload: Record<string, DraftValue> = {};
  const skipKeys = new Set(["website"]);

  for (const [key, value] of formDataObj.entries()) {
    if (skipKeys.has(key) || typeof value !== "string") {
      continue;
    }

    if (payload[key] === undefined) {
      payload[key] = value;
      continue;
    }

    const currentValue = payload[key];
    if (Array.isArray(currentValue)) {
      currentValue.push(value);
    } else {
      payload[key] = [currentValue, value];
    }
  }

  return payload;
}

const WORKING_GROUPS = [
  "Assessment and Documentation Team",
  "Advocacy and Awareness Team",
  "Research and Technical Team",
  "Media and Communications Team",
] as const;

// Which positions each working group opens up (platform role keys).
const GROUP_POSITIONS: Record<string, string[]> = {
  "Assessment and Documentation Team": ["documentation_officer", "technical_officer", "secretary"],
  "Advocacy and Awareness Team": ["advocacy_officer"],
  "Research and Technical Team": ["technical_officer", "hse_officer", "field_officer"],
  "Media and Communications Team": ["advocacy_officer", "documentation_officer"],
};

// Positions open to everyone, whatever groups are picked.
const ALWAYS_SHOWN_POSITIONS: Array<[string, string]> = [
  ["financial_secretary", "Financial Secretary"],
  ["member", "Member"],
];

// Canonical display order for the group-filtered positions.
const GROUP_POSITION_ORDER = [
  "documentation_officer",
  "technical_officer",
  "secretary",
  "advocacy_officer",
  "hse_officer",
  "field_officer",
] as const;
const GROUP_POSITION_LABELS: Record<string, string> = {
  documentation_officer: "Documentation Officer",
  technical_officer: "Technical Officer",
  secretary: "Secretary",
  advocacy_officer: "Advocacy Officer",
  hse_officer: "HSE Officer",
  field_officer: "Field Officer",
};

// Every position value that may stay checked for the given groups — the
// level-gated President / Vice President plus the always-shown ones are
// never pruned; group positions only survive while their group is picked.
function visiblePositionValues(selectedGroups: string[]): Set<string> {
  const visible = new Set<string>(["president", "vice_president"]);
  for (const [value] of ALWAYS_SHOWN_POSITIONS) {
    visible.add(value);
  }
  for (const group of selectedGroups) {
    for (const role of GROUP_POSITIONS[group] ?? []) {
      visible.add(role);
    }
  }
  return visible;
}

export default function ApplyPage() {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState(false);
  const [reference, setReference] = useState("");
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  // Draft restore + progress (retention audit batch 7): a restored draft
  // gets a visible banner with its save time and a "Start fresh" action;
  // the form shows "Section N of 6" as the applicant scrolls, and a
  // "Draft saved HH:MM" line so they trust the draft is safe.
  const [draftRestoredAt, setDraftRestoredAt] = useState<number | null>(null);
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(null);
  const [currentSection, setCurrentSection] = useState(1);
  const [motivationLength, setMotivationLength] = useState(0);
  const [honeypot, setHoneypot] = useState("");
  const formRef = useRef<HTMLFormElement | null>(null);
  
  // States to handle dynamic visibility and logic
  const [selectedLevel, setSelectedLevel] = useState("");
  const [hasLeadership, setHasLeadership] = useState("");
  const [selectedWorkingGroups, setSelectedWorkingGroups] = useState<string[]>([]);
  // A signed-in member is already in — they get a "you're already a
  // member" panel instead of a blank application form.
  const [memberEmail, setMemberEmail] = useState<string | null>(null);
  const [sessionChecked, setSessionChecked] = useState(false);
  // A signed-out member who submits anyway gets the already-member
  // modal (with a way back in) instead of a bare error toast.
  const [alreadyMemberOpen, setAlreadyMemberOpen] = useState(false);
  const [alreadyMemberEmail, setAlreadyMemberEmail] = useState("");
  // A waitlisted applicant who submits again gets the waitlist modal
  // (with a "request to move up" action) instead of a second
  // application; a still-waiting applicant gets the pending modal.
  const [waitlistOpen, setWaitlistOpen] = useState(false);
  const [waitlistEmail, setWaitlistEmail] = useState("");
  const [pendingOpen, setPendingOpen] = useState(false);
  const [pendingReference, setPendingReference] = useState("");

  useEffect(() => {
    let cancelled = false;
    createSupabaseClient()
      .auth.getSession()
      .then(({ data }) => {
        if (cancelled) return;
        setMemberEmail(data.session?.user.email ?? null);
        setSessionChecked(true);
      })
      .catch(() => {
        if (!cancelled) setSessionChecked(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Group-filtered positions shown for the picked working groups.
  const shownGroupPositions = GROUP_POSITION_ORDER.filter((value) =>
    visiblePositionValues(selectedWorkingGroups).has(value)
  );

  const persistDraftFromForm = (form: HTMLFormElement) => {
    if (typeof window === "undefined") {
      return;
    }

    const draftPayload = buildDraftPayload(new FormData(form));
    // The save time rides along as a plain string value — parseDraft
    // keeps it, the restore loop ignores it (no field is named _savedAt),
    // and the next persist overwrites it.
    draftPayload._savedAt = String(Date.now());
    window.localStorage.setItem(APPLY_DRAFT_STORAGE_KEY, JSON.stringify(draftPayload));
    setDraftSavedAt(Date.now());
  };

  const clearDraft = () => {
    if (typeof window === "undefined") {
      return;
    }

    window.localStorage.removeItem(APPLY_DRAFT_STORAGE_KEY);
  };

  useEffect(() => {
    if (typeof window === "undefined" || !formRef.current || !sessionChecked) {
      return;
    }

    const rawDraft = window.localStorage.getItem(APPLY_DRAFT_STORAGE_KEY);
    if (!rawDraft) {
      return;
    }

    const draft = parseDraft(rawDraft);
    if (!draft) {
      window.localStorage.removeItem(APPLY_DRAFT_STORAGE_KEY);
      return;
    }

    const form = formRef.current;

    for (const [name, value] of Object.entries(draft)) {
      const elements = form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(`[name="${name}"]`);
      if (elements.length === 0) {
        continue;
      }

      elements.forEach((element) => {
        if (element instanceof HTMLInputElement && (element.type === "checkbox" || element.type === "radio")) {
          if (Array.isArray(value)) {
            element.checked = value.includes(element.value);
          } else if (element.type === "checkbox") {
            element.checked = value === element.value || value === "on";
          } else {
            element.checked = value === element.value;
          }
          return;
        }

        if (Array.isArray(value)) {
          return;
        }

        element.value = value;
      });
    }

    const restoredLevel = draft.level;
    if (typeof restoredLevel === "string") {
      setSelectedLevel(restoredLevel);
    }

    const restoredLeadership = draft.leadership;
    if (typeof restoredLeadership === "string") {
      setHasLeadership(restoredLeadership);
    }

    // Sync the working-group state with the restored checkboxes. A draft
    // saved before the 2-group cap may hold more — keep the first two
    // and uncheck the rest — then drop any restored position whose group
    // is no longer picked.
    const restoredGroups = Array.from(
      form.querySelectorAll<HTMLInputElement>('input[name="workingGroups"]:checked')
    ).map((el) => el.value);
    const keptGroups = restoredGroups.slice(0, 2);
    if (restoredGroups.length > 2) {
      form.querySelectorAll<HTMLInputElement>('input[name="workingGroups"]:checked').forEach((el) => {
        if (!keptGroups.includes(el.value)) el.checked = false;
      });
    }
    setSelectedWorkingGroups(keptGroups);
    const restoredVisible = visiblePositionValues(keptGroups);
    form.querySelectorAll<HTMLInputElement>('input[name="positions"]:checked').forEach((el) => {
      if (!restoredVisible.has(el.value)) el.checked = false;
    });

    const savedAtRaw = draft._savedAt;
    const savedAt = typeof savedAtRaw === "string" ? Number(savedAtRaw) : NaN;
    setDraftRestoredAt(Number.isFinite(savedAt) && savedAt > 0 ? savedAt : Date.now());
    const motivationEl = form.querySelector<HTMLTextAreaElement>('textarea[name="motivation"]');
    if (motivationEl) setMotivationLength(motivationEl.value.length);

    toast("Restored your saved application draft.");
    // Runs when the form mounts (after the session check renders it) —
    // the old [] deps ran before the form existed, so the restore never
    // fired for a signed-out visitor.
  }, [sessionChecked]);

  // Section progress: watch which of the six sections the applicant is
  // in, so the header can say "Section N of 6".
  useEffect(() => {
    const form = formRef.current;
    if (!form || sessionChecked === false) return;
    const sections = Array.from(form.querySelectorAll<HTMLElement>("section[data-section]"));
    if (sections.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const index = Number((entry.target as HTMLElement).dataset.section ?? "1");
            if (Number.isFinite(index) && index >= 1) setCurrentSection(index);
          }
        }
      },
      { rootMargin: "-15% 0px -70% 0px" },
    );
    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, [sessionChecked, memberEmail, submitSuccess]);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setIsSubmitting(true);

    const form = e.currentTarget;
    const formDataObj = new FormData(form);

    // Helpers
    const getVal = (name: string) => (formDataObj.get(name) as string) || "";
    const getMultiple = (name: string) => formDataObj.getAll(name).map(v => v.toString());

    const dataPayload = {
      fullName: sanitizePlainText(getVal("fullName"), 120),
      matricNumber: sanitizePlainText(getVal("matricNumber"), 40),
      gender: sanitizePlainText(getVal("gender"), 20),
      level: sanitizeNumericText(getVal("level"), 4),
      email: sanitizeEmail(getVal("email")),
      phone: sanitizePhoneNumber(getVal("phone")),
      address: sanitizePlainText(getVal("address"), 200),
      cgpaAbove3: sanitizePlainText(getVal("cgpaAbove3"), 8),
      graduationYear: sanitizeNumericText(getVal("graduationYear"), 4),
      leadership: sanitizePlainText(getVal("leadership"), 10),
      // Only keep the detail text when the applicant actually answered
      // Yes — the field stays mounted (hidden) when they switch to No,
      // so a stale detail must not be submitted.
      leadershipDetail: getVal("leadership") === "Yes" ? sanitizeMultilineText(getVal("leadershipDetailsText"), 1000) : "",
      workingGroups: getMultiple("workingGroups"),
      positions: getMultiple("positions"),
      skills: getMultiple("skills"),
      otherSkills: sanitizePlainText(getVal("otherSkills"), 300),
      motivation: sanitizeMultilineText(getVal("motivation"), 4000),
      timeCommitment: sanitizePlainText(getVal("timeCommitment"), 100),
      refereeName: sanitizePlainText(getVal("refereeName"), 120),
      refereeDept: sanitizePlainText(getVal("refereeDept"), 120),
      refereeEmail: sanitizeEmail(getVal("refereeEmail")),
      refereePhone: sanitizePhoneNumber(getVal("refereePhone")),
      agreement: getVal("agreement") === "on" ? "Yes, I agree" : "",
      signature: sanitizePlainText(getVal("signature"), 120),
      honeypot: sanitizePlainText(getVal("website"), 120),
    };

    // Positions are required — at least one, with Member as the plain
    // "just want to join" choice. This also covers a restored draft
    // saved before the requirement existed.
    if (dataPayload.positions.length === 0) {
      toast.error("Pick at least one position — choose Member if you just want to join as a member.");
      setIsSubmitting(false);
      return;
    }

    try {
      const response = await fetch("/api/apply", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(dataPayload),
      });

      const responseData = await response.json().catch(() => ({}));

      if (!response.ok) {
        // Already a member: open the modal with a way back in (sign in
        // or a fresh setup email) instead of a bare error toast.
        // Waitlisted: open the waitlist modal with the move-up request
        // instead of creating a second application. Still waiting:
        // open the pending modal instead of a small error toast.
        // Every other failure keeps the toast.
        if (responseData?.code === "already_member") {
          setAlreadyMemberEmail(dataPayload.email);
          setAlreadyMemberOpen(true);
          return;
        }
        if (responseData?.code === "waitlisted") {
          setWaitlistEmail(dataPayload.email);
          setWaitlistOpen(true);
          return;
        }
        if (responseData?.code === "pending_application") {
          setPendingReference(typeof responseData?.reference === "string" ? responseData.reference : "");
          setPendingOpen(true);
          return;
        }
        throw new Error(responseData?.error || "Application submission failed.");
      }

      clearDraft();
      setReference(typeof responseData?.reference === "string" ? responseData.reference : "");
      setSubmitSuccess(true);
      toast.success("Application successfully submitted!");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Something went wrong saving your application.";
      console.error("Application submit failed.", error);
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  };

   if (!sessionChecked) {
     return <FormSkeleton />;
   }

   if (memberEmail) {
     return (
       <div className="mx-auto max-w-xl px-4 py-16 text-center sm:px-6 sm:py-20">
         <CheckCircle2 size={64} className="text-success mx-auto mb-6" />
         <h1 className="text-3xl font-black text-textDefault mb-4">You&apos;re already a member</h1>
         <p className="text-text2 mb-4">
           You&apos;re signed in as <span className="font-bold text-textDefault">{memberEmail}</span> — you don&apos;t need to apply again.
         </p>
         <p className="text-text2 mb-8 text-sm leading-relaxed">
           Head to your dashboard to see your defects, reports and the rest of the portal.
         </p>
         <div className="flex flex-col items-center justify-center gap-3 sm:flex-row">
           <Link href="/dashboard" className="px-8 py-4 bg-primary text-white font-bold rounded-lg hover:brightness-110 transition-colors">
             Go to your dashboard
           </Link>
           <Link href="/" className="px-8 py-4 bg-bg3 text-textDefault font-bold rounded-lg hover:bg-bg2 transition-colors">
             Back to the site
           </Link>
         </div>
       </div>
     );
   }

   if (submitSuccess) {
     return (
       <div className="mx-auto max-w-xl px-4 py-16 text-center sm:px-6 sm:py-20">
         <CheckCircle2 size={64} className="text-success mx-auto mb-6" />
         <h1 className="text-3xl font-black text-textDefault mb-4">Application Submitted!</h1>
         <p className="text-text2 mb-4">
           Thank you for applying to join IMAT-FUTA. Your responses have been recorded and sent successfully!
         </p>
         {reference ? (
           <p className="mb-4 rounded-lg border border-soft bg-bg2 px-4 py-3 text-sm text-textDefault">
             Your reference number: <span className="font-mono font-bold">{reference}</span>
             <span className="block text-xs text-text3">Keep it — quote it if you ever ask about your application.</span>
           </p>
         ) : null}
         <p className="text-text2 mb-8 text-sm leading-relaxed">
           What happens next: the board reviews your application and emails you the decision at the address
           you applied with. If you are accepted, you will get an invite link to set your password — the
           link is valid for 24 hours.
         </p>
         <div className="mb-8 text-left">
           <ApplicationStatusLookup initialReference={reference} />
         </div>
         <Link href="/" className="px-8 py-4 bg-primary text-white font-bold rounded-lg hover:brightness-110 transition-colors">
           Return Home
         </Link>
       </div>
     );
   }

   return (
     <div className="mx-auto min-h-screen max-w-4xl px-4 py-6 sm:px-6 sm:py-10">
       <Breadcrumbs className="mb-5" />

      <div className="text-center mb-5">
        <h1 className="text-3xl md:text-5xl font-black tracking-tight text-textDefault mb-1 uppercase">Membership Registration</h1>
        <p className="text-lg sm:text-xl text-primary font-bold">Infrastructure Maintenance Awareness Team (IMAT-FUTA)</p>
      </div>

      <ApplicationStatusLookup />

      {draftRestoredAt !== null && (
        <div role="status" className="mb-8 flex flex-wrap items-center gap-3 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          <p className="min-w-0 flex-1 text-textDefault">
            <span className="font-semibold">
              Draft restored from {new Date(draftRestoredAt).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}
              {new Date(draftRestoredAt).toDateString() === new Date().toDateString()
                ? ""
                : ` on ${new Date(draftRestoredAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`}
              .
            </span>{" "}
            <span className="text-text2">Your answers are back — keep going, or start fresh.</span>
          </p>
          <button
            type="button"
            onClick={() => {
              clearDraft();
              setDraftRestoredAt(null);
              formRef.current?.reset();
              setSelectedLevel("");
              setHasLeadership("");
              setSelectedWorkingGroups([]);
              setMotivationLength(0);
            }}
            className="shrink-0 rounded-lg border border-soft bg-bg px-3 py-1.5 text-xs font-semibold text-text3 transition-colors hover:text-textDefault"
          >
            Start fresh
          </button>
        </div>
      )}

      {/* Section progress + draft-saved time, so a six-section form never
          feels like a tunnel with no sense of position. */}
      <div className="mb-5">
        <div className="flex items-baseline justify-between gap-3 text-xs font-semibold text-text3">
          <span>
            Section {currentSection} of 6
          </span>
          {draftSavedAt !== null ? (
            <span>Draft saved {new Date(draftSavedAt).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}</span>
          ) : (
            <span>Your answers save automatically as you type</span>
          )}
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-bg3" aria-hidden>
          <div
            className="h-full rounded-full bg-primary transition-all duration-300"
            style={{ width: `${(currentSection / 6) * 100}%` }}
          />
        </div>
      </div>

      <div className="mb-6 rounded border-l-4 border-warning bg-warningDim px-4 py-2.5 text-sm text-textDefault">
        All fields marked with <span className="text-danger">*</span> are mandatory.
      </div>

      <form
        ref={formRef}
        onSubmit={handleSubmit}
        onChange={(event) => {
          const currentForm = event.currentTarget;
          const changed = event.target as HTMLInputElement;

          // Working groups are capped at 2 — revert a third check straight away.
          if (changed.name === "workingGroups" && changed.checked) {
            const picked = new FormData(currentForm).getAll("workingGroups").map((v) => v.toString());
            if (picked.length > 2) {
              changed.checked = false;
              toast.error("Pick up to 2 working groups.");
            }
          }

          const pickedGroups = new FormData(currentForm).getAll("workingGroups").map((v) => v.toString());
          setSelectedWorkingGroups(pickedGroups);

          // Drop positions that no longer belong to a picked group (the
          // always-shown ones stay). Runs before the draft is saved so the
          // saved draft never holds a hidden position.
          const visible = visiblePositionValues(pickedGroups);
          currentForm.querySelectorAll<HTMLInputElement>('input[name="positions"]:checked').forEach((el) => {
            if (!visible.has(el.value)) el.checked = false;
          });

          persistDraftFromForm(currentForm);

          const levelValue = new FormData(currentForm).get("level");
          setSelectedLevel(typeof levelValue === "string" ? levelValue : "");

          const leadershipValue = new FormData(currentForm).get("leadership");
          setHasLeadership(typeof leadershipValue === "string" ? leadershipValue : "");
        }}
        onReset={() => {
          clearDraft();
          setSelectedLevel("");
          setHasLeadership("");
          setSelectedWorkingGroups([]);
          setHoneypot("");
          setDraftRestoredAt(null);
          setDraftSavedAt(null);
          setMotivationLength(0);
        }}
        className="glass-panel space-y-12 overflow-hidden rounded-xl p-6 md:p-10"
      >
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
        {/* SECTION A */}
        <section data-section="1">
          <h2 className="rounded-lg border border-primary/25 bg-primary/10 px-4 py-2.5 text-base font-black uppercase tracking-wide text-primary mb-6">Section A: Personal Information</h2>
          <div className="space-y-6">
            <div>
              <label htmlFor="apply-fullName" className="block font-bold text-textDefault mb-2">Full Name (Surname First) <span className="text-danger">*</span></label>
              <input id="apply-fullName" name="fullName" type="text" placeholder="e.g., ADEYEMI John Oluwaseun" required className="field" />
            </div>
            <div className="grid md:grid-cols-2 gap-6">
              <div>
                <label htmlFor="apply-matricNumber" className="block font-bold text-textDefault mb-2">Matriculation Number <span className="text-danger">*</span></label>
                <input id="apply-matricNumber" name="matricNumber" type="text" placeholder="e.g., CVE/20/5001" required className="field" />
              </div>
              <div>
                <label className="block font-bold text-textDefault mb-2">Gender <span className="text-danger">*</span></label>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <label className="radio-card"><input type="radio" name="gender" value="Male" required className="h-4 w-4 shrink-0 cursor-pointer" /> Male</label>
                  <label className="radio-card"><input type="radio" name="gender" value="Female" required className="h-4 w-4 shrink-0 cursor-pointer" /> Female</label>
                </div>
              </div>
            </div>
            <div>
              <label className="block font-bold text-textDefault mb-2">Current Level <span className="text-danger">*</span></label>
              <div className="mt-3 grid grid-cols-2 gap-3">
                {["200L", "300L", "400L", "500L"].map(lvl => (
                  <label key={lvl} className="radio-card">
                    <input type="radio" name="level" value={lvl} required className="h-4 w-4 shrink-0 cursor-pointer" /> {lvl}
                  </label>
                ))}
              </div>
            </div>
            <div className="grid md:grid-cols-2 gap-6">
              <div>
                <label htmlFor="apply-email" className="block font-bold text-textDefault mb-2">Email Address <span className="text-danger">*</span></label>
                <input id="apply-email" name="email" type="email" placeholder="youremail@gmail.com" required className="field" />
              </div>
              <div>
                <label htmlFor="apply-phone" className="block font-bold text-textDefault mb-2">Phone Number <span className="text-danger">*</span></label>
                <input id="apply-phone" name="phone" type="tel" maxLength={11} pattern="\d{11}" placeholder="08000000000" title="Must be exactly 11 digits" required className="field" />
                <span className="text-xs text-text3 mt-1 block">Must be exactly 11 digits</span>
              </div>
            </div>
            <div>
              <label htmlFor="apply-address" className="block font-bold text-textDefault mb-2">Residential Address on Campus</label>
              <input id="apply-address" name="address" type="text" placeholder="e.g., Block A, Room 12, Jaja Hall" className="field" />
            </div>
          </div>
        </section>

        {/* SECTION B */}
        <section data-section="2">
          <h2 className="rounded-lg border border-primary/25 bg-primary/10 px-4 py-2.5 text-base font-black uppercase tracking-wide text-primary mb-6">Section B: Academic Information</h2>
          <div className="space-y-6">
            <div>
              <span className="block font-bold text-textDefault mb-2">Is your CGPA above 3.00? <span className="text-danger">*</span></span>
              <div className="flex gap-6 mt-3 text-textDefault">
                <label className="flex items-center gap-2 cursor-pointer"><input type="radio" name="cgpaAbove3" value="Yes" required className="w-4 h-4 cursor-pointer" /> Yes</label>
                <label className="flex items-center gap-2 cursor-pointer"><input type="radio" name="cgpaAbove3" value="No" required className="w-4 h-4 cursor-pointer" /> No</label>
              </div>
              <span className="text-xs text-text3 mt-1 block">You need a CGPA above 3.00 to be eligible.</span>
            </div>
            <div>
              <label htmlFor="apply-graduationYear" className="block font-bold text-textDefault mb-2">Expected Year of Graduation</label>
              <input id="apply-graduationYear" name="graduationYear" type="number" min={2026} max={2035} placeholder="e.g., 2026" className="field" />
              <span className="text-xs text-text3 mt-1 block">A four-digit year, e.g. 2027.</span>
            </div>
            <div>
              <label className="block font-bold text-textDefault mb-2">Any Previous Leadership Experience?</label>
              <div className="flex gap-6 mt-3 text-textDefault">
                <label className="flex items-center gap-2 cursor-pointer"><input type="radio" name="leadership" value="Yes" className="w-4 h-4 cursor-pointer" /> Yes</label>
                <label className="flex items-center gap-2 cursor-pointer"><input type="radio" name="leadership" value="No" className="w-4 h-4 cursor-pointer" /> No</label>
              </div>
            </div>
            {/* Kept mounted (hidden) when the answer is not Yes, so text
                already typed is not discarded by switching Yes → No → Yes. */}
            <div className={hasLeadership === "Yes" ? "" : "hidden"}>
              <label htmlFor="apply-leadershipDetailsText" className="block font-bold text-textDefault mb-2">If YES, please provide details:</label>
              <textarea id="apply-leadershipDetailsText" name="leadershipDetailsText" rows={3} placeholder="Describe your previous leadership roles..." className="field"></textarea>
            </div>
          </div>
        </section>

        {/* SECTION C */}
        <section data-section="3">
          <h2 className="rounded-lg border border-primary/25 bg-primary/10 px-4 py-2.5 text-base font-black uppercase tracking-wide text-primary mb-6">Section C: Areas of Interest & Skills</h2>
          <p className="text-sm text-text3 -mt-3 mb-6">Working groups and skills are optional — pick what fits you. Positions are required: pick at least one; choose Member if you just want to join as a member.</p>
          <div className="space-y-8">
            <div>
              <label className="block font-bold text-primary mb-4 text-lg">Working Group(s) of Interest (pick up to 2)</label>
              <p className="text-xs text-text3 -mt-2 mb-3">Pick up to 2 — the positions below change to match the groups you pick.</p>
              <div className="flex flex-col gap-3 text-textDefault">
                {WORKING_GROUPS.map(group => (
                  <label key={group} className={`flex items-center gap-3 ${selectedWorkingGroups.length >= 2 && !selectedWorkingGroups.includes(group) ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}>
                    <input
                      type="checkbox"
                      name="workingGroups"
                      value={group}
                      disabled={selectedWorkingGroups.length >= 2 && !selectedWorkingGroups.includes(group)}
                      className="w-5 h-5 cursor-pointer"
                    /> {group}
                  </label>
                ))}
              </div>
            </div>

            <div>
              <label className="block font-bold text-primary mb-4 text-lg">Position(s) of Interest (check all that apply) <span className="text-danger">*</span></label>
              {selectedWorkingGroups.length === 0 ? (
                <p className="text-xs text-text3 -mt-2 mb-3">Pick a working group above to see its positions. The roles below are open to everyone.</p>
              ) : (
                <p className="text-xs text-text3 -mt-2 mb-3">Showing positions for: {selectedWorkingGroups.join(" · ")}.</p>
              )}
              <div className="flex flex-col gap-3 text-textDefault">
                <div className="flex items-center flex-wrap gap-3">
                  <label className={`flex items-start gap-3 ${selectedLevel && selectedLevel !== "500L" ? "opacity-50 line-through" : "cursor-pointer"}`}>
                    <input type="checkbox" name="positions" value="president" disabled={selectedLevel && selectedLevel !== "500L" ? true : false} className="mt-0.5 h-5 w-5 cursor-pointer" />
                    <span>
                      <span className="block">President</span>
                      <span className="block text-xs font-normal text-text3">{ROLE_DESCRIPTIONS.president}</span>
                    </span>
                  </label>
                  <span className="text-[11px] bg-warningDim text-warning px-2 py-0.5 rounded-full font-bold">500L Only</span>
                </div>
                <div className="flex items-center flex-wrap gap-3">
                  <label className={`flex items-start gap-3 ${selectedLevel && selectedLevel !== "400L" ? "opacity-50 line-through" : "cursor-pointer"}`}>
                    <input type="checkbox" name="positions" value="vice_president" disabled={selectedLevel && selectedLevel !== "400L" ? true : false} className="mt-0.5 h-5 w-5 cursor-pointer" />
                    <span>
                      <span className="block">Vice President</span>
                      <span className="block text-xs font-normal text-text3">{ROLE_DESCRIPTIONS.vice_president}</span>
                    </span>
                  </label>
                  <span className="text-[11px] bg-success/20 text-success px-2 py-0.5 rounded-full font-bold">400L Only</span>
                </div>

                {ALWAYS_SHOWN_POSITIONS.map(([value, label]) => (
                  <label key={value} className="flex items-start gap-3 cursor-pointer">
                    <input type="checkbox" name="positions" value={value} className="mt-0.5 h-5 w-5 cursor-pointer" />
                    <span>
                      <span className="block">{label}</span>
                      <span className="block text-xs font-normal text-text3">{ROLE_DESCRIPTIONS[value]}</span>
                    </span>
                  </label>
                ))}

                {shownGroupPositions.map((value) => (
                  <label key={value} className="flex items-start gap-3 cursor-pointer">
                    <input type="checkbox" name="positions" value={value} className="mt-0.5 h-5 w-5 cursor-pointer" />
                    <span>
                      <span className="block">{GROUP_POSITION_LABELS[value]}</span>
                      <span className="block text-xs font-normal text-text3">{ROLE_DESCRIPTIONS[value]}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <div>
              <label className="block font-bold text-primary mb-4 text-lg">Relevant Skills/Experience (check all that apply)</label>
              <div className="flex flex-col gap-3 text-textDefault">
                {["Technical drawing/CAD", "Report writing", "Photography/Videography", "Social media management", "Graphic design", "Public speaking", "Data analysis", "First Aid/HSE training"].map(skill => (
                  <label key={skill} className="flex items-center gap-3 cursor-pointer">
                    <input type="checkbox" name="skills" value={skill} className="w-5 h-5 cursor-pointer" /> {skill}
                  </label>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="apply-otherSkills" className="block font-bold text-textDefault mb-2">Other Skills (Please specify)</label>
              <input id="apply-otherSkills" name="otherSkills" type="text" placeholder="e.g., Project management, Event planning, etc." className="field" />
            </div>
          </div>
        </section>

        {/* SECTION D */}
        <section data-section="4">
          <h2 className="rounded-lg border border-primary/25 bg-primary/10 px-4 py-2.5 text-base font-black uppercase tracking-wide text-primary mb-6">Section D: Motivation & Commitment</h2>
          <div className="space-y-6">
            <div>
              <div className="mb-2 flex items-baseline justify-between gap-2">
                <label htmlFor="apply-motivation" className="block font-bold text-textDefault">Why do you want to join IMAT? <span className="text-danger">*</span></label>
                <span className="text-[11px] text-text3" aria-live="polite">
                  {motivationLength}/4000
                </span>
              </div>
              <textarea
                id="apply-motivation"
                name="motivation"
                rows={4}
                placeholder="Explain your motivation for joining IMAT..."
                required
                maxLength={4000}
                onChange={(event) => setMotivationLength(event.target.value.length)}
                className="field"
              ></textarea>
            </div>
            <div>
              <label className="block font-bold text-textDefault mb-2">How much time can you commit per week? <span className="text-danger">*</span></label>
              <div className="flex flex-col gap-3 mt-3 text-textDefault">
                {["2-4 hours per week", "5-7 hours per week", "8-10 hours per week", "More than 10 hours per week"].map(time => (
                  <label key={time} className="flex items-center gap-3 cursor-pointer">
                    <input type="radio" name="timeCommitment" value={time} required className="w-4 h-4 cursor-pointer" /> {time}
                  </label>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* SECTION E */}
        <section data-section="5">
          <h2 className="rounded-lg border border-primary/25 bg-primary/10 px-4 py-2.5 text-base font-black uppercase tracking-wide text-primary mb-6">Section E: References</h2>
          <p className="italic text-text2 mb-6">Optional — one academic reference (Lecturer / Course Advisor):</p>
          <div className="space-y-6">
            <div className="grid md:grid-cols-2 gap-6">
              <div>
                <label htmlFor="apply-refereeName" className="block font-bold text-textDefault mb-2">Name of Referee</label>
                <input id="apply-refereeName" name="refereeName" type="text" placeholder="e.g., Dr. John Smith" className="field" />
              </div>
              <div>
                <label htmlFor="apply-refereeDept" className="block font-bold text-textDefault mb-2">Department</label>
                <input id="apply-refereeDept" name="refereeDept" type="text" placeholder="e.g., Civil Engineering" className="field" />
              </div>
            </div>
            <div className="grid md:grid-cols-2 gap-6">
              <div>
                <label htmlFor="apply-refereeEmail" className="block font-bold text-textDefault mb-2">Referee Email</label>
                <input id="apply-refereeEmail" name="refereeEmail" type="email" placeholder="referee.email@futa.edu.ng" className="field" />
              </div>
              <div>
                <label htmlFor="apply-refereePhone" className="block font-bold text-textDefault mb-2">Referee Phone</label>
                <input id="apply-refereePhone" name="refereePhone" type="tel" maxLength={11} pattern="\d{11}" placeholder="08000000000" title="Must be exactly 11 digits" className="field" />
              </div>
            </div>
          </div>
        </section>

        {/* SECTION F */}
        <section data-section="6">
          <h2 className="rounded-lg border border-primary/25 bg-primary/10 px-4 py-2.5 text-base font-black uppercase tracking-wide text-primary mb-6">Section F: Declaration</h2>
          <div className="bg-bg border border-borderDark p-6 rounded-lg mb-6">
             <p className="font-bold text-textDefault mb-4">I hereby declare that:</p>
             <ul className="list-disc pl-5 space-y-2 text-textDefault">
                <li>All information provided in this form is accurate and complete.</li>
                <li>I understand that IMAT operates strictly as an advocacy team, not an Aluta group.</li>
                <li>I commit to maintaining professional conduct and academic excellence.</li>
                <li>I am willing to undergo mandatory HSE training before active participation.</li>
                <li>I understand that membership may be revoked for academic misconduct or unprofessional behaviour.</li>
                <li>I agree to dedicate time to team activities without compromising my academic performance.</li>
             </ul>
          </div>
          <div className="mb-6">
             <label className="flex items-center gap-3 cursor-pointer text-textDefault font-bold">
               <input name="agreement" type="checkbox" required className="w-5 h-5 cursor-pointer" />
               I agree to all the declarations above <span className="text-danger">*</span>
             </label>
          </div>
          <div className="mb-6">
            <label htmlFor="apply-signature" className="block font-bold text-textDefault mb-2">Applicant&apos;s Full Name (as signature) <span className="text-danger">*</span></label>
            <input id="apply-signature" name="signature" type="text" placeholder="Type your full name" required className="field" />
          </div>
        </section>

        <div className="flex flex-col sm:flex-row gap-4 justify-center pt-8 border-t border-borderDark">
          <button type="submit" disabled={isSubmitting} className="px-6 py-3 bg-primary hover:brightness-110 text-white font-bold rounded-lg text-base md:text-lg transition-transform hover:-translate-y-1 flex items-center justify-center gap-2 disabled:cursor-not-allowed disabled:opacity-70">
            {isSubmitting ? <span className="animate-pulse">Submitting...</span> : <><Send size={18} /> Submit Application</>}
          </button>
          <button type="button" onClick={() => setConfirmResetOpen(true)} className="px-6 py-3 bg-danger hover:brightness-110 text-white font-bold rounded-lg text-base md:text-lg transition-transform hover:-translate-y-1 flex items-center justify-center gap-2">
            <RotateCcw size={18} /> Reset Form
          </button>
        </div>

        <ConfirmDialog
          open={confirmResetOpen}
          title="Reset the whole form?"
          description="This clears every answer on all six sections and deletes your saved draft. You will have to start over."
          confirmLabel="Yes, reset"
          onConfirm={() => {
            setConfirmResetOpen(false);
            formRef.current?.reset();
          }}
          onClose={() => setConfirmResetOpen(false)}
        />

        <AlreadyMemberModal
          open={alreadyMemberOpen}
          email={alreadyMemberEmail}
          onClose={() => setAlreadyMemberOpen(false)}
        />

        <WaitlistModal
          open={waitlistOpen}
          email={waitlistEmail}
          onClose={() => setWaitlistOpen(false)}
        />

        <PendingApplicationModal
          open={pendingOpen}
          reference={pendingReference}
          onClose={() => setPendingOpen(false)}
        />

      </form>
    </div>
  );
}
