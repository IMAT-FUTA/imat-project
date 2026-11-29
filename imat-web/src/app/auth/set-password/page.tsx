"use client";

import { useEffect, useMemo, useState } from "react";
import { KeyRound } from "lucide-react";
import Link from "next/link";
import { createSupabaseClient } from "@/lib/supabase/client";
import { toast } from "react-hot-toast";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import { PasswordField } from "@/components/PasswordField";

export default function SetPasswordPage() {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isReady, setIsReady] = useState(false);
  const [tokenError, setTokenError] = useState("");
  const [formError, setFormError] = useState("");
  const supabase = useMemo(() => createSupabaseClient(), []);

  useEffect(() => {
    const establishSession = async () => {
      try {
        // Supabase invite/recovery links arrive as a URL hash:
        // #access_token=...&refresh_token=...&type=invite
        const hash = window.location.hash.startsWith("#")
          ? window.location.hash.slice(1)
          : "";
        const hashParams = new URLSearchParams(hash);
        const accessToken = hashParams.get("access_token");
        const refreshToken = hashParams.get("refresh_token");

        if (accessToken && refreshToken) {
          const { error } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });

          if (error) {
            throw error;
          }

          // Remove the tokens from the URL so they are not left in history.
          window.history.replaceState(null, "", window.location.pathname);
        }

        const {
          data: { session },
        } = await supabase.auth.getSession();

        if (!session) {
          setTokenError(
            "This invite link is missing or has expired. Request a new one from the resend-invite page — enter your email there and a fresh link will be sent to you."
          );
          return;
        }

        setIsReady(true);
      } catch {
        console.error("Set-password session failed.");
        setTokenError(
          "This invite link is missing or has expired. Request a new one from the resend-invite page — enter your email there and a fresh link will be sent to you."
        );
      }
    };

    establishSession();
  }, [supabase]);

  const handleSetPassword = async (e: React.FormEvent) => {
    e.preventDefault();

    // Validation failures show inline on the form (and as a toast),
    // not only as a transient toast.
    if (password.length < 8) {
      setFormError("Password must be at least 8 characters.");
      return;
    }

    if (password !== confirmPassword) {
      setFormError("Passwords do not match.");
      return;
    }

    setFormError("");

    setIsLoading(true);

    try {
      const { error } = await supabase.auth.updateUser({ password });

      if (error) {
        throw error;
      }

      // Setting the password confirms the membership: flip a pending
      // member to active. Only redirect once that succeeds — if it
      // fails, stay here so the member can retry instead of being
      // locked out at login as an unconfirmed member.
      const confirmRes = await fetch("/api/auth/confirm-member", {
        method: "POST",
      });
      if (!confirmRes.ok) {
        throw new Error(
          "Password set, but your membership could not be confirmed. Please try again."
        );
      }

      toast.success("Password set successfully! Please sign in.");
      window.location.assign("/login");
    } catch (error) {
      console.error("Set password failed.");
      toast.error((error as Error).message || "Could not set your password. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center px-4 py-20 sm:px-6">
      <div className="pointer-events-none absolute left-[12%] top-[10%] h-40 w-40 rounded-full bg-primary/20 blur-3xl" />
      <div className="pointer-events-none absolute right-[10%] bottom-[12%] h-40 w-40 rounded-full bg-success/20 blur-3xl" />

      <div className="absolute top-8 left-8">
        <Breadcrumbs className="mb-4" />
      </div>

      <div className="relative z-10 w-full max-w-md">
        <div className="text-center mb-10">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-primary/10 text-primary mb-6">
            <KeyRound size={32} />
          </div>
          <h1 className="text-3xl font-bold text-textDefault mb-2">Set Your Password</h1>
          <p className="text-text2">Choose a password to activate your IMAT-FUTA account.</p>
        </div>

        {tokenError ? (
          <div className="glass-panel rounded-xl p-8 space-y-6 text-center">
            <p className="text-sm text-textDefault">{tokenError}</p>
            <div className="space-y-3">
              <Link href="/auth/resend-invite" className="block px-8 py-4 bg-primary text-white font-bold rounded-lg hover:brightness-110 transition-colors">
                Request a new invite link
              </Link>
              <Link href="/login" className="block text-sm text-primary hover:underline">
                Go to Login
              </Link>
            </div>
          </div>
        ) : !isReady ? (
          <div className="glass-panel rounded-xl p-8 text-center">
            <p className="text-sm text-text2 animate-pulse">Checking your invite link...</p>
          </div>
        ) : (
          <form onSubmit={handleSetPassword} className="glass-panel rounded-xl p-8 space-y-6">
            {formError ? (
              <p role="alert" className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2.5 text-sm text-danger">
                {formError}
              </p>
            ) : null}
            <p className="text-xs text-text3">Your password must be at least 8 characters. Both fields must match.</p>
            <PasswordField
              id="password"
              label="New Password"
              value={password}
              onChange={setPassword}
              placeholder="At least 8 characters"
              required
              minLength={8}
              autoComplete="new-password"
            />

            <PasswordField
              id="confirm-password"
              label="Confirm Password"
              value={confirmPassword}
              onChange={setConfirmPassword}
              placeholder="Repeat your new password"
              required
              minLength={8}
              autoComplete="new-password"
            />

            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-4 bg-primary hover:brightness-110 text-white font-bold rounded-lg transition-colors flex items-center justify-center gap-2"
            >
              {isLoading ? <span className="animate-pulse">Setting password...</span> : "Set Password"}
            </button>
          </form>
        )}

        <div className="mt-8 text-center text-sm text-text3">
          <p>Already have a password? <Link href="/login" className="text-primary hover:underline">Sign in</Link></p>
        </div>
      </div>
    </div>
  );
}
