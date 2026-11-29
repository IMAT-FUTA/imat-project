/**
 * "Skip to main content" — the first element on public pages, so keyboard
 * users (and the Accessibility page's promise) can jump past the navbar.
 * Visually hidden until focused.
 */
export function SkipLink() {
  return (
    <a
      href="#main-content"
      className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[70] focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-white"
    >
      Skip to main content
    </a>
  );
}
