"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";

import { AuthShell } from "@/components/auth-shell";
import { apiPost } from "@/lib/api/client";
import { useAuth } from "@/providers/auth-provider";

type LoginResponse = { access_token: string };

export default function LoginPage() {
  const { setAccessToken } = useAuth();
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const email = String(formData.get("email") ?? "").trim();
    const password = String(formData.get("password") ?? "");
    const emailInput = form.elements.namedItem("email");

    if (!email || !password) {
      setError("Enter your email address and password.");
      return;
    }
    if (emailInput instanceof HTMLInputElement) {
      emailInput.value = email;
      if (!emailInput.checkValidity()) {
        setError("Enter a valid email address.");
        return;
      }
    }

    setSubmitting(true);
    setError("");
    try {
      const result = await apiPost<LoginResponse>("/auth/login", { email, password });
      setAccessToken(result.access_token);
      window.location.replace("/dashboard");
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : "Unable to sign in.");
    } finally {
      setSubmitting(false);
    }
  }

  const fieldClass =
    "mt-1.5 min-h-11 w-full rounded-lg border border-line bg-white px-3 text-sm text-ink outline-none transition placeholder:text-muted/70 focus:border-ink focus:ring-2 focus:ring-ink/10 sm:min-h-12 sm:px-3.5";

  return (
    <AuthShell
      mode="login"
      eyebrow="Welcome back"
      title="Welcome back"
      description="Sign in to see your accounts and activity."
    >
      <form className="space-y-3.5" method="post" noValidate onSubmit={handleSubmit}>
        <label className="block text-xs font-medium text-ink">
          Email address
          <input
            autoComplete="email"
            className={fieldClass}
            name="email"
            placeholder="you@example.com"
            required
            type="email"
          />
        </label>
        <label className="block text-xs font-medium text-ink">
          Password
          <span className="relative block">
            <input autoComplete="current-password" className={`${fieldClass} pr-14`} name="password" placeholder="Enter your password" required type={showPassword ? "text" : "password"} />
            <button aria-label={showPassword ? "Hide password" : "Show password"} className="absolute inset-y-0 right-2 my-auto min-h-8 rounded-md px-2 text-[10px] font-semibold text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-ink" onClick={() => setShowPassword((value) => !value)} type="button">{showPassword ? "Hide" : "Show"}</button>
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
          {submitting ? "Signing in…" : "Sign in"}
        </button>
      </form>
      <div className="mt-5 flex flex-row flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs sm:text-sm">
        <Link className="min-h-10 font-medium text-ink underline-offset-4 hover:underline" href="/auth/forgot-password">
          Forgot password?
        </Link>
        <Link className="min-h-10 font-medium text-muted underline-offset-4 hover:text-ink hover:underline" href="/auth/verify-email">
          Verify email
        </Link>
      </div>
      <div className="mt-5 border-t border-line pt-5 text-center text-sm text-muted">
        New to PennyWise?{" "}
        <Link className="font-semibold text-ink underline-offset-4 hover:underline" href="/register">
          Create an account
        </Link>
      </div>
    </AuthShell>
  );
}
