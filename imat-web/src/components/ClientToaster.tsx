"use client";

import { Toaster } from "react-hot-toast";

export default function ClientToaster() {
  return (
    <Toaster
      position="bottom-center"
      toastOptions={{
        // NOTE: no inline style here. The style used to reference CSS
        // variables --color-bg2 / --color-text / --color-border-dark that
        // do not exist (real names: --bg2 / --textDefault / --borderDark),
        // so the invalid inline background overrode this className and
        // every toast rendered transparent. The className below is the
        // whole styling now.
        className:
          "bg-bg2 text-textDefault border border-borderDark font-mono text-sm shadow-xl shadow-black/25",
        duration: 4000,
      }}
    />
  );
}
