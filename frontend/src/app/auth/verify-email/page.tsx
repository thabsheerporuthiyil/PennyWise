"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState, type FormEvent } from "react";

import { AuthShell } from "@/components/auth-shell";
import { ApiError, apiPost } from "@/lib/api/client";

type VerifiedUser = { email_verified: boolean };
type VerificationCodeResponse = { message: string; expires_in: number };

function formatDuration(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${minutes}:${String(remainingSeconds).padStart(2, "0")}`;
}

function VerificationFallback() {
  return (
    <AuthShell eyebrow="One more step" title="Verify your email" description="Loading verification…">
      <div aria-hidden="true" className="space-y-4">
        <div className="h-12 animate-pulse rounded-xl bg-cloud" />
        <div className="h-12 animate-pulse rounded-xl bg-cloud" />
        <div className="h-12 animate-pulse rounded-xl bg-ink/10" />
      </div>
    </AuthShell>
  );
}

function VerifyEmailForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const emailInputRef = useRef<HTMLInputElement>(null);
  const initialExpiry = Number(searchParams.get("expires_at"));
  const [email, setEmail] = useState(() => searchParams.get("email") ?? "");
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("");
  const [messageIsError, setMessageIsError] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [verified, setVerified] = useState(false);
  const [now, setNow] = useState<number | null>(null);
  const [codeExpiresAt, setCodeExpiresAt] = useState<number | null>(() =>
    Number.isSafeInteger(initialExpiry) &&
    initialExpiry > 0 &&
    initialExpiry <= Date.now() + 3_600_000
      ? initialExpiry
      : null,
  );
  const [resendAvailableAt, setResendAvailableAt] = useState<number | null>(null);
  const [verifyRetryAt, setVerifyRetryAt] = useState<number | null>(null);

  useEffect(() => {
    const initializeTimer = window.setTimeout(() => setNow(Date.now()), 0);
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      window.clearTimeout(initializeTimer);
      window.clearInterval(timer);
    };
  }, []);

  const secondsRemaining =
    codeExpiresAt === null || now === null
      ? null
      : Math.max(0, Math.ceil((codeExpiresAt - now) / 1000));
  const resendWait =
    resendAvailableAt === null || now === null
      ? 0
      : Math.max(0, Math.ceil((resendAvailableAt - now) / 1000));
  const verifyWait =
    verifyRetryAt === null || now === null
      ? 0
      : Math.max(0, Math.ceil((verifyRetryAt - now) / 1000));

  function showError(reason: unknown, action: "verify" | "resend") {
    setMessageIsError(true);
    if (reason instanceof ApiError) {
      if (reason.code === "verification_code_rejected") setCode("");
      if (reason.retryAfterSeconds) {
        const retryAt = Date.now() + reason.retryAfterSeconds * 1000;
        if (action === "verify") setVerifyRetryAt(retryAt);
        else setResendAvailableAt(retryAt);
        setMessage(`${reason.message} You can try again in ${formatDuration(reason.retryAfterSeconds)}.`);
        return;
      }
      setMessage(reason.message);
      return;
    }
    setMessage(reason instanceof Error ? reason.message : "The request could not be completed.");
  }

  async function handleVerify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || resending || verifyWait > 0) return;
    setSubmitting(true);
    setMessage("");
    setMessageIsError(false);
    try {
      const result = await apiPost<VerifiedUser>("/auth/verify-email", {
        email: email.trim(),
        code,
      });
      setVerified(result.email_verified);
      setMessage("Your email is verified. You can now sign in to PennyWise.");
    } catch (reason: unknown) {
      showError(reason, "verify");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResend() {
    if (submitting || resending || resendWait > 0) return;
    if (!emailInputRef.current?.reportValidity()) return;
    setResending(true);
    setMessage("");
    setMessageIsError(false);
    try {
      const result = await apiPost<VerificationCodeResponse>("/auth/resend-verification", {
        email: email.trim(),
      });
      const expiresAt = Date.now() + result.expires_in * 1000;
      setCode("");
      setCodeExpiresAt(expiresAt);
      setResendAvailableAt(Date.now() + 30_000);
      const params = new URLSearchParams(searchParams.toString());
      params.set("email", email.trim());
      params.set("expires_at", String(expiresAt));
      router.replace(`/auth/verify-email?${params.toString()}`, { scroll: false });
      setMessage(result.message);
    } catch (reason: unknown) {
      showError(reason, "resend");
    } finally {
      setResending(false);
    }
  }

  const fieldClass =
    "mt-2 min-h-12 w-full rounded-xl border border-line bg-cloud/50 px-3.5 text-base text-ink outline-none transition placeholder:text-muted/70 focus:border-ink focus:bg-white focus:ring-2 focus:ring-ink/10 disabled:opacity-60 sm:px-4";
  const busy = submitting || resending;

  return (
    <AuthShell
      eyebrow="One more step"
      title={verified ? "Email confirmed" : "Verify your email"}
      description={
        verified
          ? undefined
          : email
            ? `Enter the six-digit code sent to ${email}.`
            : "Enter the six-digit code sent to your inbox."
      }
    >
      {verified ? (
        <>
          <p aria-live="polite" className="text-sm leading-6 text-muted" role="status">
            {message}
          </p>
          <Link
            className="mt-6 flex min-h-12 w-full items-center justify-center rounded-xl bg-ink px-5 font-semibold text-white transition hover:bg-brand-dark"
            href="/login"
          >
            Continue to sign in
          </Link>
        </>
      ) : (
        <>
          <form className="space-y-5" onSubmit={handleVerify}>
            <label className="block text-sm font-medium text-ink">
              Email address
              <input
                autoComplete="email"
                className={fieldClass}
                disabled={busy}
                onChange={(event) => {
                  setEmail(event.target.value);
                  setCode("");
                  setMessage("");
                  setCodeExpiresAt(null);
                }}
                placeholder="you@example.com"
                ref={emailInputRef}
                required
                type="email"
                value={email}
              />
            </label>
            <label className="block text-sm font-medium text-ink">
              Six-digit code
              <input
                autoComplete="one-time-code"
                className={`${fieldClass} text-center text-xl font-semibold tracking-[0.45em]`}
                disabled={busy}
                inputMode="numeric"
                maxLength={6}
                minLength={6}
                onChange={(event) => {
                  setCode(event.target.value.replace(/\D/g, "").slice(0, 6));
                  setMessage("");
                }}
                pattern="[0-9]{6}"
                placeholder="••••••"
                required
                value={code}
              />
              <span
                className={`mt-2 block text-xs font-normal ${secondsRemaining === 0 ? "text-red-700" : "text-muted"}`}
              >
                {secondsRemaining === 0
                  ? "This code may have expired. Request a new one to continue."
                  : secondsRemaining !== null
                    ? `Code expires in ${formatDuration(secondsRemaining)}.`
                    : "Codes expire after a limited time. You can request a new code if needed."}
              </span>
            </label>
            {message && (
              <p
                aria-live={messageIsError ? "assertive" : "polite"}
                className={`rounded-xl border px-3.5 py-3 text-sm ${messageIsError ? "border-red-200 bg-red-50 text-red-800" : "border-line bg-cloud text-ink"}`}
                role={messageIsError ? "alert" : "status"}
              >
                {message}
              </p>
            )}
            <button
              className="min-h-12 w-full rounded-xl bg-ink px-5 font-semibold text-white transition hover:bg-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-50"
              disabled={busy || code.length !== 6 || verifyWait > 0}
              type="submit"
            >
              {submitting
                ? "Verifying…"
                : verifyWait > 0
                  ? `Try again in ${formatDuration(verifyWait)}`
                  : "Verify email"}
            </button>
          </form>
          <button
            className="mt-5 min-h-11 w-full text-sm font-medium text-ink underline-offset-4 hover:underline disabled:cursor-not-allowed disabled:text-muted"
            disabled={busy || !email.trim() || resendWait > 0}
            onClick={handleResend}
            type="button"
          >
            {resending
              ? "Sending a new code…"
              : resendWait > 0
                ? `Request another code in ${formatDuration(resendWait)}`
                : "Didn’t receive a code? Resend"}
          </button>
        </>
      )}
    </AuthShell>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={<VerificationFallback />}>
      <VerifyEmailForm />
    </Suspense>
  );
}
