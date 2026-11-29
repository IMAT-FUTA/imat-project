import { createSupabaseClient } from "@/lib/supabase/client";

// Same cookie check the login page uses: @supabase/ssr stores the session
// in a cookie named sb-<project-ref>-auth-token (optionally suffixed .<n>).
export function hasSupabaseAuthCookie() {
  if (typeof document === "undefined") return false;
  return /(?:^|;\s*)sb-[^=;]+-auth-token(?:\.\d+)?=/i.test(document.cookie);
}

// Stable subscribe function for useSyncExternalStore: a single auth
// listener, shared while any component is subscribed. The snapshot is the
// cookie above, so a sign-in / sign-out is picked up without a reload.
let listenerCount = 0;
let unsubscribe: (() => void) | null = null;

export function subscribeToAuthCookieChange(onStoreChange: () => void) {
  if (listenerCount === 0) {
    const supabase = createSupabaseClient();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(() => {
      onStoreChange();
    });
    unsubscribe = () => subscription.unsubscribe();
  }
  listenerCount += 1;
  return () => {
    listenerCount -= 1;
    if (listenerCount === 0) {
      unsubscribe?.();
      unsubscribe = null;
    }
  };
}
