"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { ChevronDown } from "lucide-react";
import { createSupabaseClient } from "@/lib/supabase/client";
import DraftResumeBanner from "@/components/ui/DraftResumeBanner";
import { useFormDraft } from "@/lib/drafts";

type ContactPayload = {
  name: string;
  email: string;
  purpose: string;
  subject: string;
  message: string;
  website: string;
};

const INITIAL_FORM: ContactPayload = {
  name: "",
  email: "",
  purpose: "",
  subject: "",
  message: "",
  website: "",
};

const CONTACT_DRAFT_KEY = "imat_draft_contact_v1";

export default function AboutContactForm() {
  const [form, setForm] = useState<ContactPayload>(INITIAL_FORM);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // After sending, the form is replaced by an inline panel with what was
  // sent, instead of a transient toast and a wiped form.
  const [sent, setSent] = useState<ContactPayload | null>(null);

  // Prefill name + email from the signed-in profile (still editable) —
  // members should not have to retype details the site already holds.
  useEffect(() => {
    let cancelled = false;
    const prefill = async () => {
      const supabase = createSupabaseClient();
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session || cancelled) return;
      const { data: profile } = await supabase
        .from("users")
        .select("full_name, email")
        .eq("id", session.user.id)
        .maybeSingle();
      if (cancelled || !profile) return;
      setForm((prev) => ({
        ...prev,
        name: prev.name || (profile.full_name ?? ""),
        email: prev.email || (profile.email ?? session.user.email ?? ""),
      }));
    };
    void prefill();
    return () => {
      cancelled = true;
    };
  }, []);

  // Autosave the message like the apply draft — navigating away
  // mid-message no longer loses it. The draft is only ever offered
  // back, never applied silently.
  const formValue = useMemo(() => form, [form]);
  const { pendingDraft, resumeDraft, discardDraft, clearDraft } = useFormDraft(
    CONTACT_DRAFT_KEY,
    formValue,
    (value) =>
      value.name.trim() !== "" ||
      value.email.trim() !== "" ||
      value.purpose !== "" ||
      value.subject.trim() !== "" ||
      value.message.trim() !== "",
  );

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (isSubmitting) return;

    setIsSubmitting(true);

    try {
      const response = await fetch("/api/contact", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(form),
      });

      const payload = (await response.json()) as { error?: string; success?: boolean };

      if (!response.ok || !payload.success) {
        throw new Error(payload.error ?? "Failed to send your message.");
      }

      setForm(INITIAL_FORM);
      clearDraft();
      setSent(form);
      toast.success("Message sent successfully. We will get back to you soon.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to send your message.";
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section id="contact" className="mt-16 scroll-mt-24 rounded-xl border border-primary/20 bg-bg2 p-6 shadow-sm ring-1 ring-borderDark sm:p-8">
      <div className="mb-6">
        <p className="mb-2 inline-flex rounded-full border border-success/35 bg-success/10 px-3 py-1 text-[11px] font-mono uppercase tracking-[0.16em] text-success">
          Contact IMAT
        </p>
        <h2 className="text-2xl font-bold text-textDefault sm:text-3xl">Reach Out To The Team</h2>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-text2 sm:text-base">
          Send us partnership requests, media inquiries, infrastructure-related concerns, meetings, or developer requests.
        </p>
      </div>

      {pendingDraft && (
        <div className="mb-6">
          <DraftResumeBanner
            savedAt={pendingDraft.savedAt}
            onResume={() => {
              const data = resumeDraft();
              if (data) setForm(data);
            }}
            onDiscard={discardDraft}
          />
        </div>
      )}

      {sent ? (
        <div role="status" className="rounded-xl border border-success/40 bg-success/10 p-5">
          <p className="font-black text-textDefault">Message sent — we&apos;ll reply to {sent.email}</p>
          <dl className="mt-3 space-y-2 text-sm text-text2">
            <div>
              <dt className="text-xs font-mono uppercase tracking-wider text-text3">Subject</dt>
              <dd className="font-semibold text-textDefault">{sent.subject}</dd>
            </div>
            <div>
              <dt className="text-xs font-mono uppercase tracking-wider text-text3">Message</dt>
              <dd className="whitespace-pre-wrap">{sent.message}</dd>
            </div>
          </dl>
          <button
            type="button"
            onClick={() => setSent(null)}
            className="mt-4 rounded-lg border border-soft bg-bg px-4 py-2 text-sm font-semibold text-textDefault transition-colors hover:border-primary hover:text-primary"
          >
            Send another message
          </button>
        </div>
      ) : (
      <>
      {/* Native browser validation is on (no noValidate): an empty or
          too-short field is flagged inline on that field and focused,
          instead of failing server-side with one generic toast. */}
      <form onSubmit={onSubmit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="sm:col-span-1">
          <label htmlFor="contact-name" className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.12em] text-text3">
            Full Name
          </label>
          <input
            id="contact-name"
            type="text"
            value={form.name}
            onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))}
            required
            minLength={2}
            maxLength={80}
            className="w-full rounded-xl border border-borderDark bg-bg px-3 py-2.5 text-sm text-textDefault outline-none transition-colors placeholder:text-text3/90 focus:border-primary focus:ring-2 focus:ring-primary/25 dark:border-slate-700/80 dark:bg-[#050b16] dark:text-white dark:placeholder:text-slate-400"
            placeholder="Your name"
          />
        </div>

        <div className="sm:col-span-1">
          <label htmlFor="contact-email" className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.12em] text-text3">
            Email Address
          </label>
          <input
            id="contact-email"
            type="email"
            value={form.email}
            onChange={(event) => setForm((prev) => ({ ...prev, email: event.target.value }))}
            required
            maxLength={120}
            className="w-full rounded-xl border border-borderDark bg-bg px-3 py-2.5 text-sm text-textDefault outline-none transition-colors placeholder:text-text3/90 focus:border-primary focus:ring-2 focus:ring-primary/25 dark:border-slate-700/80 dark:bg-[#050b16] dark:text-white dark:placeholder:text-slate-400"
            placeholder="name@example.com"
          />
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="contact-purpose" className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.12em] text-text3">
            Contact Purpose
          </label>
          <div className="relative">
            <select
              id="contact-purpose"
              value={form.purpose}
              onChange={(event) => setForm((prev) => ({ ...prev, purpose: event.target.value }))}
              required
              className="w-full appearance-none rounded-xl border border-borderDark bg-bg px-3 py-2.5 pr-10 text-sm text-textDefault outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary/25 dark:border-slate-700/80 dark:bg-[#050b16] dark:text-white"
            >
              <option value="">Select purpose</option>
              <option value="partnership">Partnership</option>
              <option value="media_inquiries">Media Inquiries</option>
              <option value="infrastructure_related_concern">Infrastructure Related Concern</option>
              <option value="meetings">Meetings</option>
              <option value="contact_developer">Contact Developer</option>
            </select>
            <ChevronDown
              size={16}
              className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-text3 dark:text-slate-300"
            />
          </div>
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="contact-subject" className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.12em] text-text3">
            Subject
          </label>
          <input
            id="contact-subject"
            type="text"
            value={form.subject}
            onChange={(event) => setForm((prev) => ({ ...prev, subject: event.target.value }))}
            required
            minLength={3}
            maxLength={120}
            className="w-full rounded-xl border border-borderDark bg-bg px-3 py-2.5 text-sm text-textDefault outline-none transition-colors placeholder:text-text3/90 focus:border-primary focus:ring-2 focus:ring-primary/25 dark:border-slate-700/80 dark:bg-[#050b16] dark:text-white dark:placeholder:text-slate-400"
            placeholder="What would you like to discuss?"
          />
        </div>

        <div className="sm:col-span-2">
          <div className="mb-1.5 flex items-baseline justify-between gap-2">
            <label htmlFor="contact-message" className="block text-xs font-semibold uppercase tracking-[0.12em] text-text3">
              Message
            </label>
            <span className="text-[11px] text-text3" aria-live="polite">
              {form.message.length}/2000
            </span>
          </div>
          <textarea
            id="contact-message"
            value={form.message}
            onChange={(event) => setForm((prev) => ({ ...prev, message: event.target.value }))}
            required
            minLength={10}
            maxLength={2000}
            rows={6}
            className="w-full resize-y rounded-xl border border-borderDark bg-bg px-3 py-2.5 text-sm text-textDefault outline-none transition-colors placeholder:text-text3/90 focus:border-primary focus:ring-2 focus:ring-primary/25 dark:border-slate-700/80 dark:bg-[#050b16] dark:text-white dark:placeholder:text-slate-400"
            placeholder="Share details about your request"
          />
        </div>

        <div className="hidden" aria-hidden="true">
          <label htmlFor="contact-website">Website</label>
          <input
            id="contact-website"
            type="text"
            value={form.website}
            onChange={(event) => setForm((prev) => ({ ...prev, website: event.target.value }))}
            autoComplete="off"
            tabIndex={-1}
          />
        </div>

        <div className="sm:col-span-2 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-text3">By submitting, you agree to be contacted regarding your message.</p>
          <button
            type="submit"
            disabled={isSubmitting}
            className="inline-flex items-center justify-center rounded-xl border border-primary bg-primary px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-70"
          >
            {isSubmitting ? "Sending..." : "Send Message"}
          </button>
        </div>
      </form>
      </>
      )}
    </section>
  );
}
