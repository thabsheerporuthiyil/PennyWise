"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { AuthShell } from "@/components/auth-shell";
import { apiPost } from "@/lib/api/client";

export default function RegisterPage() {
  const router = useRouter();
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password !== confirmPassword) {
      setError("Your passwords do not match.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const normalizedEmail = email.trim();
      const result = await apiPost<{ message: string; expires_in: number }>("/auth/register", {
        display_name: displayName,
        email: normalizedEmail,
        password,
      });
      const params = new URLSearchParams({
        email: normalizedEmail,
        expires_at: String(Date.now() + result.expires_in * 1000),
      });
      router.push(`/auth/verify-email?${params.toString()}`);
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : "Unable to create your account.");
    } finally {
      setSubmitting(false);
    }
  }

  const fieldClass =
    "mt-1.5 min-h-11 w-full rounded-lg border border-line bg-white px-3 text-sm text-ink outline-none transition placeholder:text-muted/70 focus:border-ink focus:ring-2 focus:ring-ink/10 sm:min-h-12 sm:px-3.5";

  return (
    <AuthShell
      mode="register"
      eyebrow="Get started"
      title="Create your account"
      description="Set up your private money space in a minute."
    >
      <form className="space-y-3" onSubmit={handleSubmit}>
        <label className="block text-xs font-medium text-ink">
          Name
          <input
            autoComplete="name"
            className={fieldClass}
            maxLength={128}
            onChange={(event) => setDisplayName(event.target.value)}
            placeholder="Your name"
            required
            value={displayName}
          />
        </label>
        <label className="block text-xs font-medium text-ink">
          Email address
          <input
            autoComplete="email"
            className={fieldClass}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@example.com"
            required
            type="email"
            value={email}
          />
        </label>
        <label className="block text-xs font-medium text-ink">
          Password
          <span className="relative block">
            <input autoComplete="new-password" className={`${fieldClass} pr-14`} maxLength={128} minLength={8} onChange={(event) => setPassword(event.target.value)} placeholder="Create a password" required type={showPassword ? "text" : "password"} value={password} />
            <button aria-label={showPassword ? "Hide password" : "Show password"} className="absolute inset-y-0 right-2 my-auto min-h-8 rounded-md px-2 text-[10px] font-semibold text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-ink" onClick={() => setShowPassword((value) => !value)} type="button">{showPassword ? "Hide" : "Show"}</button>
          </span>
          <span className="mt-1 block text-[10px] font-normal text-muted">At least 8 characters.</span>
        </label>
        <label className="block text-xs font-medium text-ink">
          Confirm password
          <span className="relative block">
            <input autoComplete="new-password" className={`${fieldClass} pr-14`} maxLength={128} minLength={8} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Repeat your password" required type={showConfirmPassword ? "text" : "password"} value={confirmPassword} />
            <button aria-label={showConfirmPassword ? "Hide confirmation password" : "Show confirmation password"} className="absolute inset-y-0 right-2 my-auto min-h-8 rounded-md px-2 text-[10px] font-semibold text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-ink" onClick={() => setShowConfirmPassword((value) => !value)} type="button">{showConfirmPassword ? "Hide" : "Show"}</button>
          </span>
        </label>
        {error && (
          <p
            aria-live="polite"
            className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-800"
          >
            {error}
          </p>
        )}
        <button
          className="min-h-11 w-full rounded-lg bg-ink px-5 text-sm font-semibold text-white transition hover:bg-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-12"
          disabled={submitting}
          type="submit"
        >
          {submitting ? "Creating account…" : "Create account"}
        </button>
      </form>
      <p className="mt-6 border-t border-line pt-5 text-center text-sm text-muted">
        Already have an account?{" "}
        <Link className="font-semibold text-ink underline-offset-4 hover:underline" href="/login">
          Sign in
        </Link>
      </p>
    </AuthShell>
  );
}
