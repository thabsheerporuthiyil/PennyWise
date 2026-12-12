"use client";

import Link from "next/link";
import { useState } from "react";

import { apiPost } from "@/lib/api/client";
import { useAuth } from "@/providers/auth-provider";

export function HomeHeaderActions() {
  const { accessToken, clearAccessToken } = useAuth();
  const [signingOut, setSigningOut] = useState(false);

  async function signOut() {
    setSigningOut(true);
    await apiPost<void>("/auth/logout", {}).catch(() => undefined);
    clearAccessToken();
    setSigningOut(false);
  }

  if (accessToken) {
    return <div className="flex items-center gap-2">
      <button className="min-h-8 rounded-lg px-2 text-[9px] font-medium text-muted transition hover:bg-cloud hover:text-ink" disabled={signingOut} onClick={signOut} type="button">{signingOut ? "Signing out…" : "Sign out"}</button>
      <Link className="inline-flex min-h-8 items-center justify-center rounded-lg bg-ink px-3 text-[9px] font-semibold text-white transition hover:bg-brand-dark" href="/dashboard">Dashboard</Link>
    </div>;
  }

  return <div className="flex items-center gap-2">
    <Link className="inline-flex min-h-8 items-center justify-center rounded-lg px-2 text-[9px] font-medium text-muted transition hover:bg-cloud hover:text-ink" href="/login">Sign in</Link>
    <Link className="inline-flex min-h-8 items-center justify-center rounded-lg bg-ink px-3 text-[9px] font-semibold text-white transition hover:bg-brand-dark" href="/register">Create account</Link>
  </div>;
}

export function HomeHeroActions() {
  const { accessToken } = useAuth();

  if (accessToken) return <div className="mt-3 md:mt-5">
    <Link className="inline-flex min-h-9 w-full items-center justify-center rounded-lg bg-ink px-4 text-[10px] font-semibold text-white transition hover:bg-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink sm:w-auto" href="/dashboard">Continue to your dashboard <span aria-hidden="true" className="ml-1">&rarr;</span></Link>
  </div>;

  return <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center md:mt-5">
    <Link className="inline-flex min-h-9 w-full items-center justify-center rounded-lg bg-ink px-4 text-[10px] font-semibold text-white transition hover:bg-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink sm:w-auto" href="/register">Create your account <span aria-hidden="true" className="ml-1">&rarr;</span></Link>
    <Link className="inline-flex min-h-9 w-full items-center justify-center rounded-lg border border-line bg-white px-4 text-[10px] font-semibold text-ink transition hover:bg-cloud focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink sm:w-auto" href="/login">Sign in</Link>
  </div>;
}
