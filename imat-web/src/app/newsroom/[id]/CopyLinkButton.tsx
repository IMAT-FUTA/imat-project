"use client";

import { useState } from "react";
import { Check, Link2 } from "lucide-react";

/** Copy the canonical article link — the pill next to it is display-only. */
export default function CopyLinkButton({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable — the pill next to this button still shows
      // the link to copy by hand.
    }
  };

  return (
    <button
      type="button"
      onClick={copy}
      className="inline-flex items-center gap-1.5 rounded-full border border-soft bg-bg px-3 py-1 text-[10px] font-semibold text-textDefault transition-colors hover:border-primary hover:text-primary sm:text-xs"
    >
      {copied ? <Check size={12} /> : <Link2 size={12} />}
      {copied ? "Copied" : "Copy link"}
    </button>
  );
}
