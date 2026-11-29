"use client";

import { useEffect, useRef, useState } from "react";
import { ExternalLink, Minus, Navigation, X } from "lucide-react";
import {
  directionsEmbedUrl,
  googleMapsDirectionsUrl,
  navigatorDirectionsUrl,
  type DirectionsWindowRequest,
} from "@/lib/directions";

const LOAD_TIMEOUT_MS = 12000;

type DirectionsWindowProps = {
  request: DirectionsWindowRequest;
  onClose: () => void;
};

/**
 * Floating directions window: the chosen service loads embedded in a
 * draggable panel over the page, so the visitor keeps browsing the site
 * while following directions. No backdrop — the page behind stays fully
 * usable (scrolling, tapping, navigating) while the window is open or
 * minimized. Minimize collapses it to a small floating "Directions"
 * pill (draggable; tap to restore). The header carries the defect
 * title, the service name, and an "Open in new tab" link for full
 * turn-by-turn/voice in the Google Maps app or the full Navigator.
 */
export default function DirectionsWindow({ request, onClose }: DirectionsWindowProps) {
  const { choice, lat, lng, label } = request;
  const [minimized, setMinimized] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [frameKey, setFrameKey] = useState(0);
  const loadedRef = useRef(false);
  const movedRef = useRef(false);

  const serviceName = choice === "google" ? "Google Maps" : "FUTA Navigator";
  const embedUrl = directionsEmbedUrl(choice, lat, lng, label);
  const newTabUrl =
    choice === "google"
      ? googleMapsDirectionsUrl(lat, lng)
      : navigatorDirectionsUrl(lat, lng, label);

  // An iframe's onError rarely fires for a blocked or stalled frame, so
  // a load timeout is the fallback trigger. Google Maps never renders an
  // iframe at all (Google blocks framing of the no-key embed), so there
  // is nothing to time out — its panel shows immediately instead.
  useEffect(() => {
    if (choice === "google") return;
    loadedRef.current = false;
    setLoaded(false);
    setFailed(false);
    const timer = window.setTimeout(() => {
      if (!loadedRef.current) setFailed(true);
    }, LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [frameKey, embedUrl, choice]);

  const onDragStart = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const el = e.currentTarget as HTMLElement;
    const rect = el.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const startLeft = rect.left;
    const startTop = rect.top;
    movedRef.current = false;
    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (Math.abs(dx) + Math.abs(dy) > 6) movedRef.current = true;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const x = Math.min(Math.max(startLeft + dx, 8), Math.max(8, vw - Math.min(rect.width, 120)));
      const y = Math.min(Math.max(startTop + dy, 8), Math.max(8, vh - 56));
      setPos({ x, y });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const panelStyle: React.CSSProperties = pos
    ? { left: pos.x, top: pos.y }
    : { right: 16, bottom: 16 };

  if (minimized) {
    return (
      <button
        type="button"
        onPointerDown={onDragStart}
        onClick={() => {
          // A drag ending on the pill must not restore the window.
          if (movedRef.current) {
            movedRef.current = false;
            return;
          }
          setMinimized(false);
        }}
        aria-label="Restore directions window"
        className="fixed z-[60] inline-flex touch-none select-none items-center gap-2 rounded-full bg-primary px-4 py-2.5 text-sm font-bold text-white shadow-xl shadow-black/30 transition hover:brightness-110"
        style={panelStyle}
      >
        <Navigation size={15} />
        Directions
        <span
          role="button"
          aria-label="Close directions"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          className="ml-1 inline-flex h-5 w-5 items-center justify-center rounded-full bg-white/20 transition-colors hover:bg-white/30"
        >
          <X size={12} />
        </span>
      </button>
    );
  }

  return (
    <section
      aria-label={`Directions to ${label ?? "defect"}`}
      className="fixed z-[60] flex w-[min(480px,calc(100vw-2rem))] flex-col overflow-hidden rounded-xl border border-soft bg-bg2 shadow-2xl shadow-black/40"
      style={{ ...panelStyle, height: "min(560px, 72vh)" }}
    >
      <header
        onPointerDown={onDragStart}
        className="flex shrink-0 cursor-grab touch-none select-none items-center gap-2 border-b border-soft bg-surfaceStrong px-3 py-2.5 active:cursor-grabbing"
      >
        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary/15 text-primary">
          <Navigation size={14} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-bold text-textDefault">
            {label ?? "Directions"}
          </span>
          <span className="block text-[11px] font-semibold text-text3">{serviceName}</span>
        </span>
        <a
          href={newTabUrl}
          target="_blank"
          rel="noreferrer"
          onPointerDown={(e) => e.stopPropagation()}
          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-soft px-2 py-1 text-[11px] font-semibold text-text2 transition-colors hover:border-primary hover:text-primary"
        >
          <ExternalLink size={11} />
          New tab
        </a>
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => setMinimized(true)}
          aria-label="Minimize directions window"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-soft text-text3 transition-colors hover:border-text3 hover:text-textDefault"
        >
          <Minus size={14} />
        </button>
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={onClose}
          aria-label="Close directions window"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-soft text-text3 transition-colors hover:border-text3 hover:text-textDefault"
        >
          <X size={14} />
        </button>
      </header>

      <div className="relative min-h-0 flex-1">
        {choice === "google" ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 bg-bg2 p-6 text-center">
            <p className="font-bold text-textDefault">
              Directions to {label ?? "this defect"}
            </p>
            <p className="max-w-xs text-sm text-text2">
              Google Maps can&apos;t open inside this page, so the route opens in Google Maps
              instead — it works from anywhere, even outside the school.
            </p>
            <a
              href={newTabUrl}
              target="_blank"
              rel="noreferrer"
              className="rounded-md bg-primary px-4 py-2 text-sm font-bold text-white"
            >
              Open in Google Maps →
            </a>
          </div>
        ) : failed ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 bg-bg2 p-6 text-center">
            <p className="font-bold text-textDefault">Directions didn&apos;t load here.</p>
            <p className="max-w-xs text-sm text-text2">
              Open it in FUTA Navigator instead — it shows the campus in 3D, with walking routes.
            </p>
            <a
              href={newTabUrl}
              target="_blank"
              rel="noreferrer"
              className="rounded-md bg-primary px-4 py-2 text-sm font-bold text-white"
            >
              Open in FUTA Navigator →
            </a>
            <button
              type="button"
              onClick={() => setFrameKey((k) => k + 1)}
              className="rounded-md border border-soft px-4 py-2 text-sm font-semibold text-text2 transition-colors hover:border-text3 hover:text-textDefault"
            >
              Try again
            </button>
          </div>
        ) : (
          <>
            <iframe
              key={frameKey}
              src={embedUrl}
              title={`Directions to ${label ?? "defect"} via ${serviceName}`}
              allow="geolocation"
              onLoad={() => {
                loadedRef.current = true;
                setLoaded(true);
              }}
              onError={() => setFailed(true)}
              className="absolute inset-0 h-full w-full border-0"
            />
            {!loaded && (
              <div className="absolute inset-0 flex items-center justify-center bg-bg2 font-mono text-sm text-text3">
                Loading directions…
              </div>
            )}
          </>
        )}
      </div>

      {choice === "navigator" && (
        <p className="shrink-0 border-t border-soft px-3 py-2 text-[11px] leading-relaxed text-text3">
          3D campus map by AgbejoyeEzekiel · Its live location only works while you are on
          campus.
        </p>
      )}
    </section>
  );
}
