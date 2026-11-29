"use client";

import { useRef, useState } from "react";
import {
  Bold,
  Eye,
  Heading2,
  Heading3,
  Image as ImageIcon,
  Italic,
  Link2,
  List,
  ListOrdered,
  Loader2,
  PenLine,
  Quote,
} from "lucide-react";
import { toast } from "react-hot-toast";
import ArticleBody from "@/components/news/ArticleBody";
import { uploadImageToCloudinary } from "@/lib/cloudinaryUpload";

// Shared Markdown editor — the same toolbar + live preview the news
// composer uses, extracted so wiki pages and the news edit form get the
// same editor instead of a bare textarea. Content stays Markdown text and
// renders through ArticleBody, so what the author sees while writing is
// what readers get. Images upload to Cloudinary and are inserted with a
// caption placeholder that is selected, so the author just types the
// caption — a standalone image renders as <figure> with that caption.
export default function MarkdownEditor({
  id,
  label,
  value,
  onChange,
  placeholder,
  minHeight = 320,
  required = false,
  hint,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  minHeight?: number;
  required?: boolean;
  hint?: string;
}) {
  const [tab, setTab] = useState<"write" | "preview">("write");
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  // Insert before/after around the selection (or a placeholder when nothing
  // is selected) and select the placeholder, so typing replaces it.
  const insertAtCursor = (before: string, after = "", placeholderText = "") => {
    const el = textareaRef.current;
    if (!el) {
      onChange(`${value}${before}${placeholderText}${after}`);
      return;
    }
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const selected = value.slice(start, end);
    const inserted = selected || placeholderText;
    const next = `${value.slice(0, start)}${before}${inserted}${after}${value.slice(end)}`;
    onChange(next);
    const selectStart = start + before.length;
    const selectEnd = selectStart + inserted.length;
    requestAnimationFrame(() => {
      el.focus();
      // Select the placeholder (or keep the wrapped selection) so the
      // author can type straight over it.
      el.setSelectionRange(selectStart, selectEnd);
    });
  };

  const handleImageSelect = async (file: File | null) => {
    if (!file) return;
    setIsUploadingImage(true);
    try {
      const uploaded = await uploadImageToCloudinary(
        file,
        process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET_ANNOUNCEMENTS,
      );
      // Standalone image line; the caption placeholder is selected so the
      // author types the caption for this image right away.
      const el = textareaRef.current;
      const cursor = el?.selectionStart ?? value.length;
      const before = `${value.slice(0, cursor)}\n![`;
      const after = `](${uploaded})\n`;
      const captionPlaceholder = "Caption for this image";
      onChange(`${before}${captionPlaceholder}${after}${value.slice(cursor)}`);
      requestAnimationFrame(() => {
        el?.focus();
        el?.setSelectionRange(before.length, before.length + captionPlaceholder.length);
      });
      toast.success("Image added — type its caption.");
    } catch (err) {
      toast.error(
        err instanceof Error && (err.message.startsWith("That file") || err.message.startsWith("That image"))
          ? err.message
          : "Image upload failed. Check the Cloudinary preset or try again.",
      );
    } finally {
      setIsUploadingImage(false);
    }
  };

  const toolbarButton =
    "inline-flex items-center gap-1 rounded-lg border border-soft bg-bg px-2.5 py-1.5 text-xs font-semibold text-text2 hover:border-primary hover:text-primary transition-colors";

  return (
    <div>
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={id} className="text-xs font-mono uppercase tracking-wider text-text3">
          {label}
        </label>
        <div className="flex gap-1 rounded-lg border border-soft bg-bg2 p-0.5" role="tablist" aria-label="Editor views">
          {(
            [
              { id: "write", label: "Write", icon: PenLine },
              { id: "preview", label: "Preview", icon: Eye },
            ] as const
          ).map(({ id: tabId, label: tabLabel, icon: Icon }) => (
            <button
              key={tabId}
              type="button"
              role="tab"
              aria-selected={tab === tabId}
              onClick={() => setTab(tabId)}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                tab === tabId ? "bg-primary text-white" : "text-text3 hover:text-textDefault"
              }`}
            >
              <Icon size={13} /> {tabLabel}
            </button>
          ))}
        </div>
      </div>

      {tab === "write" ? (
        <div className="overflow-hidden rounded-xl border border-soft bg-bg">
          <div className="flex flex-wrap items-center gap-1.5 border-b border-soft bg-bg2 px-2 py-2">
            <button type="button" onClick={() => insertAtCursor("\n## ", "", "Section heading")} className={toolbarButton} title="Heading">
              <Heading2 size={14} /> H2
            </button>
            <button type="button" onClick={() => insertAtCursor("\n### ", "", "Sub-heading")} className={toolbarButton} title="Sub-heading">
              <Heading3 size={14} /> H3
            </button>
            <span className="mx-1 hidden h-5 w-px bg-borderDark sm:block" />
            <button type="button" onClick={() => insertAtCursor("**", "**", "bold text")} className={toolbarButton} title="Bold">
              <Bold size={14} />
            </button>
            <button type="button" onClick={() => insertAtCursor("*", "*", "italic text")} className={toolbarButton} title="Italic">
              <Italic size={14} />
            </button>
            <button type="button" onClick={() => insertAtCursor("\n- ", "", "List item")} className={toolbarButton} title="Bullet list">
              <List size={14} />
            </button>
            <button type="button" onClick={() => insertAtCursor("\n1. ", "", "List item")} className={toolbarButton} title="Numbered list">
              <ListOrdered size={14} />
            </button>
            <button type="button" onClick={() => insertAtCursor("\n> ", "", "Quote")} className={toolbarButton} title="Quote">
              <Quote size={14} />
            </button>
            <button type="button" onClick={() => insertAtCursor("[", "](https://)", "link text")} className={toolbarButton} title="Link">
              <Link2 size={14} />
            </button>
            <button
              type="button"
              onClick={() => imageInputRef.current?.click()}
              className={toolbarButton}
              title="Add an image — type its caption after upload"
              disabled={isUploadingImage}
            >
              {isUploadingImage ? <Loader2 size={14} className="animate-spin" /> : <ImageIcon size={14} />} Image
            </button>
            <input
              ref={imageInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/avif"
              className="hidden"
              onChange={(e) => {
                void handleImageSelect(e.target.files?.[0] ?? null);
                e.target.value = "";
              }}
            />
          </div>
          <textarea
            ref={textareaRef}
            id={id}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            style={{ minHeight }}
            className="w-full resize-y bg-bg px-4 py-3 text-textDefault placeholder-text3 focus:outline-none"
            required={required}
          />
        </div>
      ) : (
        <div className="rounded-xl border border-soft bg-bg px-4 py-5 sm:px-6">
          {value.trim() ? (
            <ArticleBody markdown={value} />
          ) : (
            <p className="text-text3">Nothing to preview yet — write something first.</p>
          )}
        </div>
      )}

      {hint ? <p className="mt-1.5 text-xs text-text3">{hint}</p> : null}
    </div>
  );
}
