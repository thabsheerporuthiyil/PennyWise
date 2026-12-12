"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";

import { apiPost } from "@/lib/api/client";
import { useAuth } from "@/providers/auth-provider";
import { BrandMark, BrandWordmark } from "@/components/brand";
import { FinanceIllustration } from "@/components/finance/finance-illustration";

const navItems = [
  { href: "/dashboard", label: "Overview", icon: "⌂" },
  { href: "/dashboard/accounts", label: "Accounts", icon: "▤" },
  { href: "/dashboard/transactions", label: "Activity", icon: "↕" },
  { href: "/dashboard/debts", label: "Debts", icon: "↔" },
  { href: "/dashboard/categories", label: "Categories", icon: "◈" },
];

function SignOutIcon() {
  return <svg aria-hidden="true" className="size-[18px]" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="M16 17l5-5-5-5" /><path d="M21 12H9" /></svg>;
}

export function FinanceShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { accessToken, clearAccessToken, isReady } = useAuth();
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    if (isReady && !accessToken) router.replace("/login");
  }, [accessToken, isReady, router]);

  async function signOut() {
    setSigningOut(true);
    await apiPost<void>("/auth/logout", {}).catch(() => undefined);
    clearAccessToken();
    router.replace("/login");
  }

  return (
    <main aria-busy={!isReady || !accessToken} className="min-h-dvh bg-paper pb-24 text-ink md:pb-8">
      <div className="mx-auto w-full max-w-6xl px-4 sm:px-7">
        <header className="flex min-h-[68px] items-center justify-between border-b border-line">
          <Link href="/dashboard" className="inline-flex min-h-11 items-center gap-3 rounded-xl">
            <BrandMark />
            <BrandWordmark className="text-base" />
          </Link>
          <div className="flex items-center gap-3">
            <span className="hidden text-xs text-muted sm:inline">Your private money space</span>
            <button
              aria-label={signingOut ? "Signing out" : "Sign out"}
              className="grid size-11 place-items-center rounded-xl text-red-700 transition-colors hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-700 disabled:opacity-60"
              disabled={signingOut}
              onClick={signOut}
              title="Sign out"
              type="button"
            >
              <SignOutIcon />
            </button>
          </div>
        </header>

        <nav aria-label="Main navigation" className="hidden border-b border-line md:block">
          <div className="flex gap-7">
            {navItems.map((item) => {
              const active = pathname === item.href || (item.href !== "/dashboard" && pathname.startsWith(item.href));
              return (
                <Link
                  aria-current={active ? "page" : undefined}
                  className={`flex min-h-12 items-center border-b-2 px-1 text-sm font-medium transition ${active ? "border-ink text-ink" : "border-transparent text-muted hover:text-ink"}`}
                  href={item.href}
                  key={item.href}
                >
                  {item.label}
                </Link>
              );
            })}
          </div>
        </nav>
      </div>

      <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-7 sm:py-9">{children}</div>

      <nav aria-label="Mobile navigation" className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-paper/95 px-2 pb-[max(env(safe-area-inset-bottom),0.5rem)] pt-2 backdrop-blur md:hidden">
        <div className="mx-auto grid max-w-lg grid-cols-5 gap-1">
          {navItems.map((item) => {
            const active = pathname === item.href || (item.href !== "/dashboard" && pathname.startsWith(item.href));
            return (
              <Link
                aria-current={active ? "page" : undefined}
                className={`flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-medium ${active ? "bg-ink text-white" : "text-muted hover:bg-cloud"}`}
                href={item.href}
                key={item.href}
              >
                <span aria-hidden="true" className="text-lg leading-5">{item.icon}</span>
                {item.label}
              </Link>
            );
          })}
        </div>
      </nav>
    </main>
  );
}

export function PageHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:mb-8 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {eyebrow && <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">{eyebrow}</p>}
        <h1 className="text-2xl font-semibold tracking-[-0.04em] sm:text-3xl">{title}</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">{description}</p>
      </div>
      {action}
    </div>
  );
}

export function Feedback({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col gap-3 rounded-2xl border border-line bg-white p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
      <p className="text-sm text-ink">{message}</p>
      {retry && <button className="min-h-10 self-start rounded-xl border border-line px-4 text-sm font-semibold hover:bg-cloud sm:self-auto" onClick={retry} type="button">Try again</button>}
    </div>
  );
}

export function EmptyState({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-line bg-white px-5 py-8 text-center shadow-[0_2px_12px_rgba(17,18,20,0.025)] sm:py-10">
      <FinanceIllustration className="relative mx-auto mb-4 h-20 w-36" compact />
      <h2 className="font-semibold">{title}</h2>
      <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-muted">{text}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function PrimaryButton({ children, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button {...props} className={`inline-flex min-h-11 items-center justify-center rounded-xl bg-ink px-4 text-sm font-semibold text-white transition hover:bg-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-50 ${props.className ?? ""}`}>{children}</button>;
}

export function SecondaryButton({ children, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button {...props} className={`inline-flex min-h-11 items-center justify-center rounded-xl border border-line bg-white px-4 text-sm font-semibold transition hover:bg-cloud focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-50 ${props.className ?? ""}`}>{children}</button>;
}

export function Field({ label, className = "", ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return <label className={`block text-sm font-medium ${className}`}>{label}<input {...props} className="mt-2 min-h-12 w-full rounded-xl border border-line bg-white px-3.5 text-base text-ink outline-none placeholder:text-muted/70 focus:border-ink focus:ring-2 focus:ring-ink/10 disabled:bg-cloud" /></label>;
}
