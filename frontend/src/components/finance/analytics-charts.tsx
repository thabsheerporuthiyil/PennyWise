"use client";

import { useState } from "react";
import { formatMoney, type AnalyticsOverview } from "@/lib/api/finance";

function compactAmount(amount: number, currency: string) {
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(amount);
  } catch {
    return `${currency} ${new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(amount)}`;
  }
}

export function CashFlowChart({ data, currency }: { data: AnalyticsOverview["monthly_cash_flow"]; currency: string }) {
  const oldestFirst = data;
  const width = 760;
  const height = 286;
  const left = 60;
  const right = 14;
  const top = 18;
  const bottom = 48;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const values = oldestFirst.flatMap((item) => [Number(item.income), Number(item.expenses)]);
  const maximum = Math.max(...values, 1);
  const scaleMaximum = maximum * 1.12;
  const slot = plotWidth / Math.max(oldestFirst.length, 1);
  const barWidth = Math.min(22, slot * 0.28);

  return (
    <div className="w-full">
      <svg aria-label={`Income and expenses by month in ${currency}`} className="block h-auto w-full min-w-0" role="img" viewBox={`0 0 ${width} ${height}`}>
        {[0, 1, 2, 3].map((line) => {
          const y = top + (plotHeight / 3) * line;
          const tick = scaleMaximum * (1 - line / 3);
          return <g key={line}><line stroke="#e3e5e8" strokeDasharray={line === 3 ? undefined : "3 5"} x1={left} x2={width - right} y1={y} y2={y} /><text fill="#777b83" fontSize="10" textAnchor="end" x={left - 8} y={y + 3}>{compactAmount(tick, currency)}</text></g>;
        })}
        {oldestFirst.map((item, index) => {
          const income = Math.max(Number(item.income), 0);
          const expenses = Math.max(Number(item.expenses), 0);
          const center = left + slot * (index + 0.5);
          const incomeHeight = (income / scaleMaximum) * plotHeight;
          const expenseHeight = (expenses / scaleMaximum) * plotHeight;
          const xLabel = new Intl.DateTimeFormat(undefined, { month: "short" }).format(new Date(item.year, item.month - 1, 1));
          return <g key={`${item.year}-${item.month}`}><title>{`${xLabel} ${item.year}: income ${formatMoney(item.income, currency)}, expenses ${formatMoney(item.expenses, currency)}`}</title><rect fill="#111214" height={incomeHeight} rx="4" width={barWidth} x={center - barWidth - 2} y={top + plotHeight - incomeHeight} /><rect fill="#aeb1b7" height={expenseHeight} rx="4" width={barWidth} x={center + 2} y={top + plotHeight - expenseHeight} /><text fill="#656970" fontSize="11" textAnchor="middle" x={center} y={height - 16}>{xLabel}</text></g>;
        })}
      </svg>
      <div aria-label="Chart legend" className="mt-1 flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted"><span className="inline-flex items-center gap-2"><i className="size-2.5 rounded-sm bg-ink" />Income</span><span className="inline-flex items-center gap-2"><i className="size-2.5 rounded-sm bg-[#aeb1b7]" />Expenses</span></div>
    </div>
  );
}

export function ExpenseBreakdown({ data, currency }: { data: AnalyticsOverview["expenses_by_category"]; currency: string }) {
  const [showAll, setShowAll] = useState(false);
  const colors = ["bg-ink", "bg-[#686c74]", "bg-[#aeb1b7]", "bg-[#d2d4d8]"];
  const orderedData = [...data].sort((a, b) => Number(b.amount) - Number(a.amount));
  const visibleData = showAll ? orderedData : orderedData.slice(0, 4);
  const hasMore = orderedData.length > 4;

  return (
    <div>
      <ul aria-label={`Expenses by category in ${currency}`} className={`space-y-3 ${showAll && hasMore ? "max-h-64 overflow-y-auto pr-2" : ""}`}>
        {visibleData.map((item, index) => <li key={item.name}>
          <div className="mb-1 flex items-center justify-between gap-3 text-[11px]">
            <span className="min-w-0 truncate"><span className="font-medium">{item.name}</span><span className="ml-1.5 text-muted">{item.share_percent}%</span></span>
            <span className="shrink-0 font-semibold">{formatMoney(item.amount, currency)}</span>
          </div>
          <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-cloud"><div className={`h-full rounded-full ${colors[index % colors.length]}`} style={{ width: `${Math.max(0, Math.min(Number(item.share_percent), 100))}%` }} /></div>
        </li>)}
        {data.length === 0 && <li className="py-4 text-xs text-muted">No expenses in this period yet.</li>}
      </ul>
      {hasMore && <button
        aria-expanded={showAll}
        className="mt-3 rounded-md text-xs font-medium text-muted underline decoration-line/70 underline-offset-4 transition hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2"
        onClick={() => setShowAll((current) => !current)}
        type="button"
      >
        {showAll ? "Show top 4" : `Show all ${orderedData.length} categories`}
      </button>}
    </div>
  );
}
