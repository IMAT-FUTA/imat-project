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
        //
        // react-hot-toast ALSO paints its own default inline background
        // (#fff) and text colour, which beat the className and made every
        // toast a white pill in dark mode. The style below overrides those
        // defaults with CSS-variable references, so the toast follows the
        // active theme (the variables resolve per .dark).
        style: {
          background: "var(--bg2)",
          color: "var(--textDefault)",
          border: "1px solid var(--borderDark)",
        },
        className:
          "bg-bg2 text-textDefault border border-borderDark font-mono text-sm shadow-xl shadow-black/25",
        duration: 4000,
      }}
    />
  );
}
