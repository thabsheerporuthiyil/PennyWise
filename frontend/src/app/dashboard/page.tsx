"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import { CashFlowChart, ExpenseBreakdown } from "@/components/finance/analytics-charts";
import { CategoryIcon } from "@/components/finance/category-icon";
import { EmptyState, Feedback } from "@/components/finance/finance-shell";
import { LoadingPanel, useFinanceApi } from "@/components/finance/use-finance-api";
import {
  formatAccountType,
  formatFinanceDate,
  formatMoney,
  type Account,
  type AnalyticsOverview,
  type Category,
  type Page,
  type Transaction,
} from "@/lib/api/finance";
import { useAuth } from "@/providers/auth-provider";

const periods = [3, 6, 12] as const;

function amountLabel(value: string | number | undefined, currency: string) {
  return value === undefined ? "--" : formatMoney(value, currency);
}

export default function DashboardPage() {
  const { accessToken, isReady } = useAuth();
  const request = useFinanceApi();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsOverview | null>(null);
  const [period, setPeriod] = useState<(typeof periods)[number]>(6);
  const [loading, setLoading] = useState(true);
  const [analyticsLoading, setAnalyticsLoading] = useState(true);
  const [analyticsRefresh, setAnalyticsRefresh] = useState(0);
  const [error, setError] = useState("");
  const [analyticsError, setAnalyticsError] = useState("");

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError("");
    try {
      const [accountPage, categoryPage, transactionPage] = await Promise.all([
        request<Page<Account>>("/accounts?include_archived=true&limit=100&offset=0", { signal }),
        request<Page<Category>>("/categories?include_archived=true&limit=100&offset=0", { signal }),
        request<Page<Transaction>>("/transactions?limit=3&offset=0", { signal }),
      ]);
      setAccounts(accountPage.items);
      setCategories(categoryPage.items);
      setTransactions(transactionPage.items);
    } catch (reason) {
      if (!signal?.aborted) setError(reason instanceof Error ? reason.message : "Could not load your overview.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [request]);

  useEffect(() => {
    if (!isReady || !accessToken) return;
    const controller = new AbortController();
    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) void load(controller.signal);
    });
    return () => controller.abort();
  }, [accessToken, isReady, load]);

  useEffect(() => {
    if (!isReady || !accessToken) return;
    const controller = new AbortController();
    void Promise.resolve().then(async () => {
      if (controller.signal.aborted) return;
      setAnalyticsLoading(true);
      setAnalyticsError("");
      const params = new URLSearchParams({ months: String(period) });
      try {
        const result = await request<AnalyticsOverview>(`/analytics/overview?${params.toString()}`, { signal: controller.signal });
        setAnalytics(result);
      } catch (reason) {
        if (!controller.signal.aborted) setAnalyticsError(reason instanceof Error ? reason.message : "Could not load analytics.");
      } finally {
        if (!controller.signal.aborted) setAnalyticsLoading(false);
      }
    });
    return () => controller.abort();
  }, [accessToken, analyticsRefresh, isReady, period, request]);

  const categoryNames = useMemo(() => new Map(categories.map((category) => [category.id, category.name])), [categories]);
  const activeAccounts = useMemo(() => accounts.filter((account) => !account.is_archived), [accounts]);
  const accountTotals = useMemo(() => {
    const totals = new Map<string, number>();
    for (const account of activeAccounts) totals.set(account.currency, (totals.get(account.currency) ?? 0) + Number(account.current_balance));
    return [...totals.entries()];
  }, [activeAccounts]);
  const balanceCurrency = accountTotals[0]?.[0] ?? analytics?.currency ?? "INR";

  return (
    <>
      {error && <div className="mb-4 sm:mb-5"><Feedback message={error} retry={() => void load()} /></div>}

      <section aria-label="Financial summary and accounts" className="mb-5 grid items-stretch gap-3 md:mb-6 md:grid-cols-3 md:gap-4">
        <article className="relative overflow-hidden rounded-[1.35rem] bg-ink p-4 text-white shadow-[0_8px_24px_rgba(17,18,20,0.10)] sm:p-5 md:col-span-2 md:p-6">
          <div className="flex h-full flex-col justify-between gap-4">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/65">Total balance</p>
              {accountTotals.length <= 1 ? <p className="mt-1 text-3xl font-semibold leading-none tracking-[-0.05em] sm:text-4xl">{formatMoney(accountTotals[0]?.[1] ?? 0, balanceCurrency)}</p> : (
                <div className="mt-2 grid grid-cols-2 gap-2 sm:max-w-lg">{accountTotals.slice(0, 4).map(([currency, total]) => <p className="truncate text-xl font-semibold tracking-tight sm:text-2xl" key={currency}>{formatMoney(total, currency)}</p>)}</div>
              )}
              {accountTotals.length > 4 && <p className="mt-1 text-[10px] text-white/55">Across {accountTotals.length} currencies</p>}
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div className="grid grid-cols-3 gap-2 sm:max-w-[460px] sm:flex-1">
                {([ ["Income", analytics?.income_total], ["Expenses", analytics?.expense_total], ["Net", analytics?.net_total] ] as const).map(([label, value]) => (
                  <div className="min-w-0 rounded-xl bg-white/[0.08] px-2.5 py-2 sm:px-3" key={label}>
                    <p className="truncate text-[9px] font-medium text-white/60">{label} &middot; {period} mo</p>
                    <p className="mt-0.5 truncate text-xs font-semibold sm:text-sm">{analyticsLoading ? "--" : amountLabel(value, analytics?.currency ?? balanceCurrency)}</p>
                  </div>
                ))}
              </div>
              <Link className="inline-flex min-h-10 w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-white px-4 text-xs font-semibold text-ink transition hover:bg-cloud sm:w-auto sm:text-sm" href="/dashboard/transactions"><span aria-hidden="true">+</span> Add transaction <span aria-hidden="true">&rarr;</span></Link>
            </div>
          </div>
        </article>

        <section aria-label="Accounts" className="rounded-[1.35rem] border border-line bg-white p-4 shadow-[0_2px_12px_rgba(17,18,20,0.025)] sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-3"><h2 className="text-sm font-semibold">Accounts</h2><Link className="text-xs font-semibold text-muted underline-offset-4 hover:text-ink hover:underline" href="/dashboard/accounts">Manage</Link></div>
          {loading ? <div aria-busy="true" className="space-y-3"><div className="h-10 animate-pulse rounded-xl bg-cloud" /><div className="h-8 animate-pulse rounded-xl bg-cloud" /></div> : activeAccounts.length === 0 ? (
            <div className="flex min-h-24 flex-col items-start justify-center"><p className="text-sm text-muted">No accounts yet.</p><Link className="mt-2 text-xs font-semibold underline underline-offset-4" href="/dashboard/accounts">Add an account</Link></div>
          ) : (
            <div className="divide-y divide-line">{activeAccounts.slice(0, 2).map((account) => (
              <article className="flex min-w-0 items-center gap-2.5 py-2.5 first:pt-0 last:pb-0" key={account.id}>
                <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-lg bg-ink text-[10px] font-bold text-white">{account.name.trim().slice(0, 2).toUpperCase()}</span>
                <div className="min-w-0 flex-1"><h3 className="truncate text-xs font-semibold">{account.name}</h3><p className="truncate text-[10px] text-muted">{formatAccountType(account.account_type)} &middot; {account.currency}</p></div>
                <p className="shrink-0 text-sm font-semibold">{formatMoney(account.current_balance, account.currency)}</p>
              </article>
            ))}{activeAccounts.length > 2 && <Link className="mt-2 inline-block text-[10px] font-semibold text-muted underline-offset-4 hover:text-ink hover:underline" href="/dashboard/accounts">View all {activeAccounts.length} accounts</Link>}</div>
          )}
        </section>
      </section>

      {analyticsError && <div className="mb-4"><Feedback message={analyticsError} retry={() => setAnalyticsRefresh((value) => value + 1)} /></div>}

      <section aria-label="Cash flow and expenses" className="mb-5 grid items-stretch gap-3 md:mb-6 md:grid-cols-3 md:gap-4">
        <article className="min-w-0 rounded-[1.35rem] border border-line bg-white p-4 shadow-[0_2px_12px_rgba(17,18,20,0.025)] sm:p-5 md:col-span-2">
          <div className="mb-2 flex items-start justify-between gap-3"><div className="min-w-0"><h2 className="text-sm font-semibold">Monthly cash flow</h2><p className="mt-1 truncate text-[10px] text-muted sm:text-xs">{analytics ? `Net ${formatMoney(analytics.net_total, analytics.currency)} · oldest to newest` : "Income and expenses by month"}</p></div>
            <label className="shrink-0"><span className="sr-only">Cash flow period</span><select aria-label="Cash flow period" className="min-h-8 rounded-lg border border-line bg-white px-2 text-[10px] font-medium text-ink sm:min-h-9 sm:text-xs" onChange={(event) => setPeriod(Number(event.target.value) as (typeof periods)[number])} value={period}>{periods.map((value) => <option key={value} value={value}>Last {value} months</option>)}</select></label>
          </div>
          {analyticsLoading ? <div aria-busy="true" className="h-36 animate-pulse rounded-xl bg-cloud/70 sm:h-52" /> : analytics && analytics.months === period ? (Number(analytics.income_total) === 0 && Number(analytics.expense_total) === 0 ? <div className="grid min-h-32 place-items-center text-center sm:min-h-48"><div><p className="text-xs font-medium">No income or expenses for {analytics.currency}</p><p className="mt-1 text-[10px] text-muted">Add activity to see your cash flow.</p></div></div> : <CashFlowChart currency={analytics.currency} data={analytics.monthly_cash_flow} />) : <div className="grid min-h-32 place-items-center text-center text-xs text-muted">Analytics are unavailable right now.</div>}
        </article>

        <article className="min-w-0 rounded-[1.35rem] border border-line bg-white p-4 shadow-[0_2px_12px_rgba(17,18,20,0.025)] sm:p-5">
          <div className="mb-3"><h2 className="text-sm font-semibold">Where expenses go</h2></div>
          {analyticsLoading ? <div aria-busy="true" className="space-y-4 py-2"><div className="h-6 animate-pulse rounded-lg bg-cloud" /><div className="h-6 animate-pulse rounded-lg bg-cloud" /><div className="h-6 animate-pulse rounded-lg bg-cloud" /></div> : analytics && analytics.months === period ? <ExpenseBreakdown currency={analytics.currency} data={analytics.expenses_by_category} /> : <p className="py-5 text-xs text-muted">Expense data is unavailable right now.</p>}
        </article>
      </section>

      <section aria-labelledby="recent-activity-title" className="mb-8">
        <div className="mb-2 flex items-center justify-between gap-3"><h2 className="text-sm font-semibold" id="recent-activity-title">Recent activity</h2><Link className="text-xs font-semibold text-muted underline-offset-4 hover:text-ink hover:underline" href="/dashboard/transactions">View all</Link></div>
        {loading ? <LoadingPanel label="Loading recent activity" /> : transactions.length === 0 ? <EmptyState title="Your activity will show up here" text="Once you add your first transaction, review it here." action={activeAccounts.length > 0 && <Link className="inline-flex min-h-10 items-center justify-center rounded-xl bg-ink px-4 text-xs font-semibold text-white" href="/dashboard/transactions">+ Add transaction</Link>} /> : (
          <div className="divide-y divide-line overflow-hidden rounded-[1.2rem] border border-line bg-white px-3 sm:px-4">{transactions.map((transaction) => {
            const categoryName = categoryNames.get(transaction.category_id ?? "");
            const fallbackTitle = transaction.transaction_type === "transfer" ? "Transfer" : transaction.transaction_type === "income" ? "Income" : "Expense";
            return <article className="flex items-center justify-between gap-3 py-2.5 sm:py-3" key={transaction.id}>
              <div className="flex min-w-0 items-center gap-2.5">{transaction.category_id && categoryName ? <CategoryIcon categoryType={transaction.transaction_type === "income" ? "income" : "expense"} className="!size-8 !rounded-lg" name={categoryName} /> : <span aria-hidden="true" className={`grid size-8 shrink-0 place-items-center rounded-lg text-xs font-semibold ${transaction.transaction_type === "income" ? "bg-ink text-white" : "bg-cloud text-ink"}`}>{transaction.transaction_type === "income" ? "+" : transaction.transaction_type === "expense" ? "-" : "="}</span>}
                <div className="min-w-0"><p className="truncate text-xs font-semibold">{transaction.description || categoryName || fallbackTitle}</p><p className="mt-0.5 truncate text-[10px] text-muted">{categoryName ? `${categoryName} ? ` : ""}{formatFinanceDate(transaction.transaction_date)}</p></div>
              </div><p className="shrink-0 text-xs font-semibold">{transaction.transaction_type === "expense" ? "-" : transaction.transaction_type === "income" ? "+" : ""}{formatMoney(transaction.amount, transaction.currency)}</p>
            </article>;
          })}</div>
        )}
      </section>

      <footer className="flex flex-col gap-2 border-t border-line pt-4 text-[10px] text-muted sm:flex-row sm:items-center sm:justify-between"><span>Your financial data stays private to your account.</span><div className="inline-flex items-center gap-2"><Link className="font-semibold text-ink underline decoration-line underline-offset-4" href="/dashboard/categories">Manage categories</Link><span aria-label={`${loading ? "Loading" : categories.filter((category) => !category.is_archived).length} active categories`} className="rounded-full bg-cloud px-2 py-1 text-[9px] font-medium text-muted">{loading ? "…" : `${categories.filter((category) => !category.is_archived).length} active`}</span></div></footer>
    </>
  );
}
