"use client";

import { Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import { Lock } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { createSupabaseClient } from "@/lib/supabase/client";
import { toast } from "react-hot-toast";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import { PasswordField } from "@/components/PasswordField";
import { AuthSkeleton } from "@/components/ui/skeleton";

function hasSupabaseAuthCookie() {
  return /(?:^|;\s*)sb-[^=;]+-auth-token(?:\.\d+)?=/i.test(document.cookie);
}

async function waitForAuthCookie(timeoutMs = 2000) {
  const startedAt = Date.now();

  while (Date.now() - startedAt < timeoutMs) {
    if (hasSupabaseAuthCookie()) {
      return true;
    }

    await new Promise((resolve) => window.setTimeout(resolve, 50));
  }

  return hasSupabaseAuthCookie();
}

async function waitForStoredSession(supabase: ReturnType<typeof createSupabaseClient>, timeoutMs = 2000) {
  const startedAt = Date.now();

  while (Date.now() - startedAt < timeoutMs) {
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (session) {
      return session;
    }

    await new Promise((resolve) => window.setTimeout(resolve, 50));
  }

  return null;
}

/**
 * The post-login destination, from ?next=. Only a same-site path is ever
 * honoured: it must start with a single "/" (never "//", which would be
 * an open redirect to another host) and must not be the login page
 * itself (which would loop). Anything else falls back to the dashboard.
 */
function resolveNext(raw: string | null): string {
  if (
    !raw ||
    !raw.startsWith("/") ||
    raw.startsWith("//") ||
    raw === "/login" ||
    raw.startsWith("/login?") ||
    raw.startsWith("/login#")
  ) {
    return "/dashboard";
  }
  return raw;
}

function LoginForm() {
  const searchParams = useSearchParams();
  // Where the user was going when the proxy sent them here (?next=) —
  // after a successful sign-in they land back there, not on dashboard
  // home. Defaults to /dashboard when no destination was preserved.
  const next = resolveNext(searchParams.get("next"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [formError, setFormError] = useState<ReactNode>(null);
  const [signedInEmail, setSignedInEmail] = useState<string | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const supabase = useMemo(() => createSupabaseClient(), []);

  // Prefill the last email this device signed in with — members sign in
  // repeatedly and should not retype their address every time.
  useEffect(() => {
    try {
      const last = window.localStorage.getItem("imat_last_login_email");
      if (last) setEmail(last);
    } catch {
      // Storage unavailable — the form simply starts empty.
    }
  }, []);

  // A member who is already signed in gets a "you're already signed in"
  // panel instead of a blank sign-in form.
  useEffect(() => {
    let cancelled = false;
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (cancelled) return;
        setSignedInEmail(data.session?.user.email ?? null);
        setCheckingSession(false);
      })
      .catch(() => {
        if (!cancelled) setCheckingSession(false);
      });
    return () => {
      cancelled = true;
    };
  }, [supabase]);

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    setSignedInEmail(null);
    toast.success("Signed out.");
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setFormError("");

    try {
      const { data: loginData, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) {
        throw error;
      }

      const session = loginData.session ?? (await supabase.auth.getSession()).data.session;
      if (!session) {
        throw new Error("Login succeeded but the session was not established.");
      }

      await supabase.auth.setSession({
        access_token: session.access_token,
        refresh_token: session.refresh_token,
      });

      const storedSession = await waitForStoredSession(supabase);
      if (!storedSession) {
        throw new Error("Login succeeded but the browser could not store the session.");
      }

      await waitForAuthCookie();

      // Deactivated, graduated and unconfirmed members cannot sign in.
      // The check runs server-side: the users RLS policy only exposes
      // active rows to the browser client, so the browser could not see
      // its own status. Each error carries the next step as a link —
      // a dead-end message is the worst place to stop a member.
      const statusRes = await fetch("/api/auth/member-status");
      const statusPayload = await statusRes.json().catch(() => ({}));
      if (statusRes.ok && statusPayload.status === "inactive") {
        await supabase.auth.signOut();
        setFormError(
          <>
            This account has been deactivated, so it can no longer sign in. If you think this is a mistake,{" "}
            <Link href="/about#contact" className="font-semibold underline underline-offset-2">
              contact the team
            </Link>{" "}
            — or{" "}
            <Link href="/apply" className="font-semibold underline underline-offset-2">
              apply again
            </Link>{" "}
            for a new cycle.
          </>,
        );
        toast.error("This account has been deactivated.");
        return;
      }
      if (statusRes.ok && statusPayload.status === "graduated") {
        await supabase.auth.signOut();
        setFormError(
          <>
            This account was marked as graduated, so it can no longer sign in. You can{" "}
            <Link href="/apply" className="font-semibold underline underline-offset-2">
              apply again
            </Link>{" "}
            for a new cycle.
          </>,
        );
        toast.error("This account was marked as graduated.");
        return;
      }
      if (statusRes.ok && statusPayload.status === "pending") {
        await supabase.auth.signOut();
        setFormError(
          <>
            Your membership is not confirmed yet. Set your password using your invite link first — if it
            has expired,{" "}
            <Link href="/auth/resend-invite" className="font-semibold underline underline-offset-2">
              request a new one
            </Link>
            .
          </>,
        );
        toast.error("Your membership is not confirmed yet.");
        return;
      }

      // Remember this email for next time — the form prefills it.
      try {
        window.localStorage.setItem("imat_last_login_email", email);
      } catch {
        // Storage unavailable — sign-in still succeeds.
      }

      toast.success("Login successful!");
      // First view after sign-in opens the sidebar wide, so a new member
      // sees the labels — and the collapse toggle — before it settles to
      // the collapsed icon rail. The shell reads and clears this flag.
      try {
        window.sessionStorage.setItem("imat:sidebar-intro", "1");
      } catch {
        // Storage unavailable — the sidebar just stays collapsed.
      }
      // Back to where the user was going (or the dashboard by default).
      window.location.assign(next);
    } catch (error) {
      console.error("Login failed.");
      // A failed login used to show only a transient toast (with the raw
      // Supabase error text). Keep an inline error on the form too, in
      // plain words, so it stays visible until the next attempt.
      const raw = (error as Error).message || "Invalid login credentials. Please try again.";
      setFormError(
        /invalid login credentials/i.test(raw)
          ? "That email and password do not match any member account. Check them and try again — or use “Forgot password?” to reset it."
          : raw
      );
      toast.error(raw);
    } finally {
      setIsLoading(false);
    }
  };

   return (
     <div className="relative flex min-h-screen items-center justify-center px-4 py-12 sm:px-6">
       <div className="pointer-events-none absolute left-[12%] top-[10%] h-40 w-40 rounded-full bg-primary/20 blur-3xl" />
       <div className="pointer-events-none absolute right-[10%] bottom-[12%] h-40 w-40 rounded-full bg-success/20 blur-3xl" />

       <div className="absolute top-8 left-8">
         <Breadcrumbs className="mb-4" />
       </div>

      <div className="relative z-10 w-full max-w-md">
        {checkingSession ? (
          <AuthSkeleton />
        ) : signedInEmail ? (
          <>
            <div className="text-center mb-10">
              <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-primary/10 text-primary mb-6">
                <Lock size={32} />
              </div>
              <h1 className="text-3xl font-black text-textDefault mb-2">You&apos;re already signed in</h1>
              <p className="text-text2">
                Signed in as <span className="font-bold text-textDefault">{signedInEmail}</span>.
              </p>
            </div>

            <div className="glass-panel rounded-xl p-8 space-y-4 text-center">
              <Link
                href={next}
                className="block w-full py-4 bg-primary hover:brightness-110 text-white font-bold rounded-lg transition-colors"
              >
                {next === "/dashboard" ? "Go to dashboard" : "Continue"}
              </Link>
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full py-4 bg-bg3 hover:bg-bg2 text-textDefault font-bold rounded-lg transition-colors"
              >
                Sign out
              </button>
              <p className="text-sm text-text3">
                Signed in with the wrong account? Sign out, then sign in again.
              </p>
            </div>
          </>
        ) : (
          <>
            <div className="text-center mb-10">
              <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-primary/10 text-primary mb-6">
                <Lock size={32} />
              </div>
              <h1 className="text-3xl font-black text-textDefault mb-2">Member Portal</h1>
              <p className="text-text2">Sign in to access your member dashboard.</p>
            </div>

            <form onSubmit={handleLogin} className="glass-panel rounded-xl p-8 space-y-6">
              {formError ? (
                <p role="alert" className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2.5 text-sm text-danger">
                  {formError}
                </p>
              ) : null}
              <div>
                {/* Accounts are created from the email the member applied
                    with (a personal address) — not a school address. */}
                <label htmlFor="login-email" className="block text-sm font-bold text-textDefault mb-2">Email Address</label>
                <input
                  id="login-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="The email address you applied with"
                  required
                  className="field"
                />
              </div>

              <div>
                <PasswordField
                  id="password"
                  label="Password"
                  value={password}
                  onChange={setPassword}
                  placeholder="••••••••"
                  required
                />
                <div className="mt-2 text-right">
                  <Link href="/auth/forgot-password" className="text-sm text-primary hover:underline">Forgot password?</Link>
                </div>
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-4 bg-primary hover:brightness-110 text-white font-bold rounded-lg transition-colors flex items-center justify-center gap-2"
              >
                {isLoading ? <span className="animate-pulse">Authenticating...</span> : "Member Login"}
              </button>
            </form>

            <div className="mt-8 space-y-2 text-center text-sm text-text3">
              <p>Don&apos;t have an account? <Link href="/apply" className="text-primary hover:underline">Apply to join</Link></p>
              <p>Accepted but never set a password? <Link href="/auth/resend-invite" className="text-primary hover:underline">Resend your invite link</Link></p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function LoginPage() {
  // useSearchParams() needs a Suspense boundary (Next.js App Router).
  return (
    <Suspense fallback={<AuthSkeleton />}>
      <LoginForm />
    </Suspense>
  );
}
