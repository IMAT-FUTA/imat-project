"use client";

import { useState } from "react";
import { Check, Share2 } from "lucide-react";
import { toast } from "react-hot-toast";

type ShareButtonProps = {
  /** Absolute canonical URL of the item being shared. */
  url: string;
  title?: string;
  text?: string;
  label?: string;
  className?: string;
};

/**
 * Share an item: native share sheet where the device supports it,
 * otherwise copy the link and confirm with a toast.
 */
export default function ShareButton({ url, title, text, label = "Share", className = "" }: ShareButtonProps) {
  const [copied, setCopied] = useState(false);

  const share = async () => {
    if (typeof navigator !== "undefined" && "share" in navigator) {
      try {
        await navigator.share({ url, title, text });
        return;
      } catch (error) {
        // The user dismissed the sheet — nothing to do. Any other
        // failure falls through to the clipboard copy below.
        if ((error as Error)?.name === "AbortError") return;
      }
    }

    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      toast.success("Link copied to clipboard.");
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Copy failed — copy the link from the address bar.");
    }
  };

  return (
    <button
      type="button"
      onClick={share}
      className={`inline-flex items-center gap-1.5 rounded-full border border-soft bg-bg px-3 py-1 text-[10px] font-semibold text-textDefault transition-colors hover:border-primary hover:text-primary sm:text-xs ${className}`.trim()}
    >
      {copied ? <Check size={12} /> : <Share2 size={12} />}
      {copied ? "Copied" : label}
    </button>
  );
}
