import Link from "next/link";

import { BrandMark, BrandWordmark } from "@/components/brand";
import { HomeHeaderActions, HomeHeroActions } from "@/components/home-auth-actions";

const features = [
  { title: "Track spending", description: "See where your money goes.", icon: "↘" },
  { title: "Plan with budgets", description: "Set limits that work for you.", icon: "▤" },
  { title: "Build better habits", description: "Use clear insights to move forward.", icon: "◉" },
];

const sampleActivity = [
  { title: "Tea", category: "Food", amount: "−₹30" },
  { title: "Petrol", category: "Fuel", amount: "−₹100" },
];

const steps = [
  ["Add an account", "Start with the balance you have."],
  ["Log transactions", "Track income, expenses and transfers."],
  ["See your month", "Cash flow and spending stay clear."],
];

export default function Home() {
  return (
    <main className="flex min-h-dvh flex-col bg-[#e7e8eb] text-ink">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-3 sm:px-7 sm:py-4">
        <Link href="/" aria-label="PennyWise home" className="inline-flex min-h-9 items-center gap-2 rounded-lg">
          <BrandMark size="small" />
          <BrandWordmark className="text-xs" />
        </Link>
        <HomeHeaderActions />
      </header>

      <div className="mx-auto flex w-full max-w-6xl flex-col px-4 pb-4 sm:px-7">
        <section className="grid items-start gap-5 pb-5 pt-2 md:grid-cols-[1.1fr_0.9fr] md:gap-10 md:py-8">
          <div className="min-w-0 lg:flex lg:h-full lg:flex-col lg:justify-between">
            <p className="inline-flex min-h-6 w-fit self-start items-center rounded-full border border-line bg-white/80 px-2.5 text-[9px] font-semibold uppercase tracking-[0.14em] text-muted">Personal finance, clearly</p>
            <h1 className="mt-2 max-w-xl text-[clamp(2.25rem,8vw,4rem)] font-semibold leading-[0.94] tracking-[-0.06em]">Feel more in control of your money.</h1>
            <p className="mt-2.5 max-w-sm text-xs leading-[1.65] text-muted sm:text-sm md:mt-4">Track spending, plan your budgets, and understand your finances in one private, straightforward place.</p>
            <HomeHeroActions />
            <p className="mt-2 text-[9px] text-muted md:mt-4">Private by design. Does not connect to your bank.</p>
          </div>

          <aside aria-label="Sample PennyWise dashboard" className="rounded-2xl bg-ink p-4 text-white shadow-[0_12px_28px_rgba(17,18,20,0.12)] sm:p-5 md:p-6">
            <div className="flex items-start justify-between gap-3">
              <div><p className="text-[9px] font-medium text-white/55">Total balance</p><p className="mt-1 text-2xl font-semibold tracking-[-0.04em] sm:text-[1.75rem]">₹16,110.00</p></div>
              <span className="rounded-full bg-white/10 px-2 py-1 text-[8px] font-medium text-white/70">Sample</span>
            </div>
            <div className="mt-3 grid max-w-[13rem] grid-cols-2 gap-1.5">
              <div className="rounded-md bg-white/[0.08] px-2 py-1"><p className="text-[8px] text-white/55">Income</p><p className="text-[10px] font-semibold">₹16,000</p></div>
              <div className="rounded-md bg-white/[0.08] px-2 py-1"><p className="text-[8px] text-white/55">Expenses</p><p className="text-[10px] font-semibold">₹350</p></div>
            </div>
            <div aria-hidden="true" className="mt-4 flex h-12 items-end gap-1.5 border-b border-white/10 pb-1 md:h-20">
              {[18, 23, 21, 29, 24, 75].map((height, index) => <span className={`flex-1 rounded-t-sm ${index === 5 ? "bg-white" : "bg-white/20"}`} key={index} style={{ height: `${height}%` }} />)}
            </div>
            <div className="mt-2 space-y-2 border-b border-white/10 pb-2.5 md:space-y-3">
              {[ ["Film", "51%", "₹180", "w-1/2"], ["Fuel", "29%", "₹100", "w-[29%]"], ["Food", "20%", "₹70", "w-1/5"] ].map(([label, share, value, width]) => <div key={label}>
                <div className="flex items-center justify-between text-[8px]"><span className="text-white/75">{label} <span className="text-white/40">{share}</span></span><span>{value}</span></div>
                <div className="mt-0.5 h-1 overflow-hidden rounded-full bg-white/15"><div className={`h-full rounded-full bg-white/80 ${width}`} /></div>
              </div>)}
            </div>
            <div className="mt-2.5 space-y-1.5 md:mt-5 md:space-y-3">
              {sampleActivity.map((item) => <div className="flex items-center justify-between gap-4 text-[9px]" key={item.title}><span className="min-w-0 truncate"><span className="font-semibold">{item.title}</span><span className="text-white/50"> · {item.category}</span></span><span className="shrink-0 font-semibold">{item.amount}</span></div>)}
            </div>
          </aside>
        </section>

        <section aria-label="What you can do with PennyWise" className="grid gap-2 md:grid-cols-3 md:gap-3">
          {features.map((feature) => <article className="flex min-h-[4.5rem] items-center gap-2.5 rounded-xl bg-white/75 p-3 sm:p-3.5 md:min-h-28 md:gap-3 md:p-4" key={feature.title}>
            <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-lg bg-ink text-[11px] font-semibold text-white md:size-8">{feature.icon}</span>
            <span className="min-w-0"><h2 className="text-[11px] font-semibold leading-4">{feature.title}</h2><p className="mt-0.5 text-[9px] leading-4 text-muted">{feature.description}</p></span>
          </article>)}
        </section>

        <section aria-label="How PennyWise works" className="mt-3 rounded-2xl bg-ink px-4 py-3.5 text-white sm:px-5 md:mt-5 md:px-6 md:py-9">
          <div className="grid gap-3 sm:grid-cols-[auto_1fr_1fr_1fr] sm:items-center sm:gap-4">
            <h2 className="text-xs font-semibold">How it works</h2>
            {steps.map(([title, description], index) => <div className="flex items-start gap-2" key={title}>
              <span className="grid size-5 shrink-0 place-items-center rounded-full bg-white text-[9px] font-bold text-ink">{index + 1}</span>
              <span><span className="block text-[10px] font-semibold">{title}</span><span className="mt-0.5 block text-[9px] leading-4 text-white/60">{description}</span></span>
            </div>)}
          </div>
        </section>
      </div>

      <footer className="mx-auto mt-10 flex w-full max-w-6xl flex-col gap-1.5 border-t border-line/80 px-4 py-3 text-[9px] text-muted sm:flex-row sm:items-center sm:justify-between sm:px-7">
        <span>Private by design. Your financial data belongs to you.</span>
        <span>INR <span aria-hidden="true">·</span> Asia/Kolkata</span>
      </footer>
    </main>
  );
}
