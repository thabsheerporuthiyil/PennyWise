"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";

import { AuthShell } from "@/components/auth-shell";
import { apiPost } from "@/lib/api/client";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [messageIsError, setMessageIsError] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setMessage("");
    setMessageIsError(false);
    try {
      const result = await apiPost<{ message: string }>("/auth/password/forgot", { email });
      setMessage(result.message);
    } catch (reason: unknown) {
      setMessageIsError(true);
      setMessage(reason instanceof Error ? reason.message : "Unable to request a reset email.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthShell
      eyebrow="Account recovery"
      title="Forgot your password?"
      description="Enter your email and we’ll send reset instructions if the account is eligible."
    >
      <form className="space-y-5" onSubmit={handleSubmit}>
        <label className="block text-sm font-medium text-ink">
          Email address
          <input
            autoComplete="email"
            className="mt-2 min-h-12 w-full rounded-xl border border-line bg-cloud/50 px-3.5 text-base text-ink outline-none transition placeholder:text-muted/70 focus:border-ink focus:bg-white focus:ring-2 focus:ring-ink/10 sm:px-4"
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@example.com"
            required
            type="email"
            value={email}
          />
        </label>
        {message && (
          <p
            aria-live="polite"
            className={`rounded-xl border px-3.5 py-3 text-sm ${messageIsError ? "border-red-200 bg-red-50 text-red-800" : "border-line bg-cloud text-ink"}`}
          >
            {message}
          </p>
        )}
        <button
          className="min-h-12 w-full rounded-xl bg-brand px-5 font-semibold text-white transition hover:bg-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-50"
          disabled={submitting}
          type="submit"
        >
          {submitting ? "Sending…" : "Send reset instructions"}
        </button>
      </form>
      <Link className="mt-5 inline-flex min-h-10 items-center text-sm font-medium text-ink underline-offset-4 hover:underline" href="/login">
        Back to sign in
      </Link>
    </AuthShell>
  );
}
