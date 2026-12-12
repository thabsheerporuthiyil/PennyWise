"use client";

import dynamic from "next/dynamic";

type FinanceIllustrationProps = {
  className?: string;
  compact?: boolean;
};

const FinanceIllustrationScene = dynamic(
  () => import("@/components/finance/finance-illustration-scene").then((module) => module.FinanceIllustrationScene),
  {
    ssr: false,
    loading: () => (
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <span className="absolute bottom-[16%] right-[12%] h-[48%] w-[62%] rounded-2xl border border-white/20 bg-gradient-to-br from-white/20 to-white/5 shadow-[0_18px_28px_rgba(0,0,0,0.25)]" />
        <span className="absolute right-[23%] top-[12%] size-8 rounded-full border border-white/30 bg-gradient-to-br from-white/70 to-[#858993] shadow-lg" />
      </div>
    ),
  },
);

export function FinanceIllustration({ className = "", compact = false }: FinanceIllustrationProps) {
  return (
    <div aria-hidden="true" className={className}>
      <FinanceIllustrationScene compact={compact} />
    </div>
  );
}
