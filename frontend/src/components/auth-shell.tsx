import type { ReactNode } from "react";
import Link from "next/link";

import { BrandMark, BrandWordmark } from "@/components/brand";

type AuthShellProps = {
  mode?: "login" | "register";
  eyebrow: string;
  title: string;
  description?: string;
  children: ReactNode;
};

const assurances = ["Private by design. Your data belongs to you.", "Does not connect to your bank.", "Built for INR · Asia/Kolkata."];

export function AuthShell({ mode, eyebrow, title, description, children }: AuthShellProps) {
  return (
    <main className="min-h-dvh bg-paper text-ink">
      <div className="grid min-h-dvh w-full overflow-hidden bg-paper sm:grid-cols-[40%_60%]">
        <aside aria-label="PennyWise information" className="relative hidden flex-col overflow-hidden bg-[#111214] p-8 text-white sm:flex lg:p-11">
          <Link href="/" aria-label="PennyWise home" className="inline-flex w-fit items-center gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">
            <BrandMark className="bg-[#27282b]" size="small" />
            <BrandWordmark className="text-sm [&_span:first-child]:text-white [&_span:last-child]:text-white/65" />
          </Link>
          <div className="relative z-10 my-auto max-w-md py-12">
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/55">Personal finance, clearly</p>
            <h2 className="mt-6 text-3xl font-semibold leading-[1.04] tracking-[-0.05em] md:text-4xl lg:text-5xl">Feel more in control of your money.</h2>
            <ul className="mt-8 divide-y divide-white/10 text-xs text-white/75 md:text-sm">
              {assurances.map((item) => <li className="py-4 first:pt-0" key={item}><span className="mr-2 text-white">•</span>{item}</li>)}
            </ul>
          </div>
        </aside>

        <section className="flex min-w-0 flex-col justify-start px-4 py-4 sm:justify-center sm:px-8 sm:py-10 lg:px-16">
          <div className="mb-5 flex items-center justify-between sm:hidden">
            <Link href="/" aria-label="PennyWise home" className="inline-flex items-center gap-2 rounded-lg">
              <BrandMark size="small" />
              <BrandWordmark className="text-xs" />
            </Link>
          </div>

          <div className="mx-auto w-full max-w-xl">
            {mode && <nav aria-label="Account access" className="mb-6 grid grid-cols-2 rounded-xl border border-line bg-white p-1 sm:mb-8">
              <Link aria-current={mode === "login" ? "page" : undefined} className={`grid min-h-9 place-items-center rounded-lg px-3 text-xs font-semibold transition ${mode === "login" ? "bg-ink text-white" : "text-muted hover:bg-cloud"}`} href="/login">Sign in</Link>
              <Link aria-current={mode === "register" ? "page" : undefined} className={`grid min-h-9 place-items-center rounded-lg px-3 text-xs font-semibold transition ${mode === "register" ? "bg-ink text-white" : "text-muted hover:bg-cloud"}`} href="/register">Create account</Link>
            </nav>}
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted">{eyebrow}</p>
            <h1 className="mt-2 text-2xl font-semibold leading-tight tracking-[-0.045em] sm:text-3xl">{title}</h1>
            {description && <p className="mt-1 text-xs leading-5 text-muted sm:text-sm">{description}</p>}
            <div className="mt-5 sm:mt-7">{children}</div>
            <p className="mt-5 text-center text-[10px] leading-5 text-muted">Private by design. Your financial data belongs to you.</p>
          </div>
        </section>
      </div>
    </main>
  );
}
