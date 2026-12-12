"use client";

import Link from "next/link";
import { Suspense, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";

import { AuthShell } from "@/components/auth-shell";
import { apiPost } from "@/lib/api/client";

function ResetPasswordContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [complete, setComplete] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) {
      setMessage("This reset link is missing its token. Request a new email.");
      return;
    }
    setSubmitting(true);
    setMessage("");
    try {
      await apiPost<{ message: string }>("/auth/password/reset", {
        token,
        new_password: password,
      });
      setComplete(true);
      setMessage("Your password has been reset. Sign in with your new password.");
    } catch (reason: unknown) {
      setMessage(reason instanceof Error ? reason.message : "Password reset failed.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthShell
      eyebrow="Account recovery"
      title="Choose a new password"
      description="Set a new password for your PennyWise account."
    >
      {complete ? (
        <>
          <p aria-live="polite" className="text-sm leading-6 text-muted">{message}</p>
          <Link
            className="mt-6 flex min-h-12 w-full items-center justify-center rounded-xl bg-brand px-5 font-semibold text-white transition hover:bg-brand-dark"
            href="/login"
          >
            Continue to sign in
          </Link>
        </>
      ) : (
        <form className="space-y-5" onSubmit={handleSubmit}>
          <label className="block text-sm font-medium text-ink">
            New password
            <input
              autoComplete="new-password"
              className="mt-2 min-h-12 w-full rounded-xl border border-line bg-cloud/50 px-3.5 text-base text-ink outline-none transition placeholder:text-muted/70 focus:border-ink focus:bg-white focus:ring-2 focus:ring-ink/10 sm:px-4"
              minLength={8}
              maxLength={128}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="At least 8 characters"
              required
              type="password"
              value={password}
            />
            <span className="mt-2 block text-xs font-normal text-muted">Use at least 8 characters.</span>
          </label>
          {message && (
            <p aria-live="polite" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-800">
              {message}
            </p>
          )}
          <button
            className="min-h-12 w-full rounded-xl bg-brand px-5 font-semibold text-white transition hover:bg-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-50"
            disabled={submitting}
            type="submit"
          >
            {submitting ? "Updating password…" : "Update password"}
          </button>
        </form>
      )}
    </AuthShell>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<main className="p-6 text-sm text-muted">Loading password reset…</main>}>
      <ResetPasswordContent />
    </Suspense>
  );
}
