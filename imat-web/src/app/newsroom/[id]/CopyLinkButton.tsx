"use client";

import ShareButton from "@/components/ui/ShareButton";

/**
 * Share the canonical article link — native share sheet where the device
 * supports it, clipboard copy with a toast otherwise. The pill next to
 * this button is display-only.
 */
export default function CopyLinkButton({ url }: { url: string }) {
  return <ShareButton url={url} />;
}
