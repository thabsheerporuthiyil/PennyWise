"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";

import {
  EmptyState,
  Feedback,
  PrimaryButton,
  SecondaryButton,
} from "@/components/finance/finance-shell";
import { LoadingPanel, useFinanceApi, useFinanceDownload } from "@/components/finance/use-finance-api";
import {
  formatFinanceDate,
  formatMoney,
  newIdempotencyKey,
  type Account,
  type Category,
  type Page,
  type Transaction,
} from "@/lib/api/finance";
import { useAuth } from "@/providers/auth-provider";

type Kind = Transaction["transaction_type"] | "all";

const kinds: { value: Kind; label: string }[] = [
  { value: "all", label: "All" },
  { value: "expense", label: "Expense" },
  { value: "income", label: "Income" },
  { value: "transfer", label: "Transfer" },
];

function todayLocal() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function shortDate(date: string) {
  const parsed = new Date(`${date}T12:00:00`);
  return new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" }).format(parsed).toUpperCase();
}

function dailySummary(transactions: Transaction[]) {
  const totals = new Map<string, number>();
  for (const transaction of transactions) {
    if (transaction.transaction_type === "transfer") continue;
    const signedAmount = Number(transaction.amount) * (transaction.transaction_type === "income" ? 1 : -1);
    totals.set(transaction.currency, (totals.get(transaction.currency) ?? 0) + signedAmount);
  }
  if (totals.size === 0) return "Transfers";
  return [...totals.entries()].map(([currency, amount]) => `${amount > 0 ? "+" : amount < 0 ? "-" : ""}${formatMoney(Math.abs(amount), currency)}`).join(" · ");
}

function SearchIcon() {
  return <svg aria-hidden="true" className="size-4" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>;
}

function MoreIcon() {
  return <svg aria-hidden="true" className="size-4" fill="currentColor" viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="19" cy="12" r="1.7" /></svg>;
}

function FilterIcon() {
  return <svg aria-hidden="true" className="size-4" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" viewBox="0 0 24 24"><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></svg>;
}

export default function TransactionsPage() {
  const { accessToken, isReady } = useAuth();
  const request = useFinanceApi();
  const download = useFinanceDownload();
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [total, setTotal] = useState(0);
  const [kind, setKind] = useState<Kind>("all");
  const [accountFilter, setAccountFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [search, setSearch] = useState("");
  const [actionTransaction, setActionTransaction] = useState<Transaction | null>(null);
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState<"csv" | "pdf" | "">("");
  const [error, setError] = useState("");
  const [exportError, setExportError] = useState("");
  const [failedExportType, setFailedExportType] = useState<"csv" | "pdf">("pdf");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState("");
  const [transactionType, setTransactionType] = useState<Exclude<Kind, "all">>("expense");
  const [accountId, setAccountId] = useState("");
  const [toAccountId, setToAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [amount, setAmount] = useState("");
  const [transactionDate, setTransactionDate] = useState(todayLocal);
  const [description, setDescription] = useState("");
  const [deletingId, setDeletingId] = useState("");
  const pendingCreate = useRef<{ payload: string; key: string } | null>(null);

  const accountNames = useMemo(() => new Map(accounts.map((account) => [account.id, account.name])), [accounts]);
  const categoryNames = useMemo(() => new Map(categories.map((category) => [category.id, category.name])), [categories]);
  const availableCategories = categories.filter(
    (category) => category.category_type === transactionType && (!category.is_archived || category.id === categoryId),
  );
  const visibleTransactions = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    if (!query) return transactions;
    return transactions.filter((transaction) => [
      transaction.description ?? "",
      categoryNames.get(transaction.category_id ?? "") ?? "",
      accountNames.get(transaction.account_id) ?? "",
      transaction.transaction_type,
    ].some((value) => value.toLocaleLowerCase().includes(query)));
  }, [accountNames, categoryNames, search, transactions]);
  const transactionGroups = useMemo(() => {
    const groups = new Map<string, Transaction[]>();
    for (const transaction of visibleTransactions) {
      const group = groups.get(transaction.transaction_date) ?? [];
      group.push(transaction);
      groups.set(transaction.transaction_date, group);
    }
    return [...groups.entries()];
  }, [visibleTransactions]);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ limit: "100", offset: "0" });
      if (kind !== "all") params.set("transaction_type", kind);
      if (accountFilter) params.set("account_id", accountFilter);
      if (categoryFilter) params.set("category_id", categoryFilter);
      if (fromDate) params.set("start_date", fromDate);
      if (toDate) params.set("end_date", toDate);
      const [page, accountPage, categoryPage] = await Promise.all([
        request<Page<Transaction>>(`/transactions?${params.toString()}`, { signal }),
        request<Page<Account>>("/accounts?include_archived=true&limit=100&offset=0", { signal }),
        request<Page<Category>>("/categories?include_archived=true&limit=100&offset=0", { signal }),
      ]);
      setTransactions(page.items);
      setTotal(page.total);
      setAccounts(accountPage.items);
      setCategories(categoryPage.items);
      const firstActiveAccount = accountPage.items.find((account) => !account.is_archived);
      setAccountId((current) => current || firstActiveAccount?.id || "");
      setToAccountId((current) => current || accountPage.items.find((account) => !account.is_archived && account.id !== firstActiveAccount?.id)?.id || "");
    } catch (reason) {
      if (!signal?.aborted) setError(reason instanceof Error ? reason.message : "Could not load transactions.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [accountFilter, categoryFilter, fromDate, kind, request, toDate]);

  useEffect(() => {
    if (!isReady || !accessToken) return;
    const controller = new AbortController();
    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) void load(controller.signal);
    });
    return () => controller.abort();
  }, [accessToken, isReady, load]);

  async function createTransaction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const payload = {
      transaction_type: transactionType,
      account_id: accountId,
      to_account_id: transactionType === "transfer" ? toAccountId : null,
      category_id: transactionType === "transfer" || !categoryId ? null : categoryId,
      amount,
      transaction_date: transactionDate,
      description: description.trim() || null,
    };
    try {
      if (editingId) {
        await request<Transaction>(`/transactions/${editingId}`, {
          method: "PATCH",
          body: {
            amount: payload.amount,
            transaction_date: payload.transaction_date,
            description: payload.description,
            ...(transactionType === "transfer" ? {} : { category_id: payload.category_id }),
          },
        });
        setEditingId("");
      } else {
        const serialized = JSON.stringify(payload);
        if (!pendingCreate.current || pendingCreate.current.payload !== serialized) {
          pendingCreate.current = { payload: serialized, key: newIdempotencyKey() };
        }
        await request<Transaction>("/transactions", {
          method: "POST",
          body: payload,
          idempotencyKey: pendingCreate.current.key,
        });
        pendingCreate.current = null;
      }
      setAmount("");
      setDescription("");
      setShowForm(false);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save this transaction.");
    } finally {
      setBusy(false);
    }
  }

  function openEdit(transaction: Transaction) {
    setActionTransaction(null);
    setEditingId(transaction.id);
    setTransactionType(transaction.transaction_type);
    setAccountId(transaction.account_id);
    setToAccountId(transaction.to_account_id ?? "");
    setCategoryId(transaction.category_id ?? "");
    setAmount(transaction.amount);
    setTransactionDate(transaction.transaction_date);
    setDescription(transaction.description ?? "");
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function startNewTransaction() {
    if (showForm) {
      setShowForm(false);
      setEditingId("");
      return;
    }
    setEditingId("");
    setTransactionType("expense");
    setShowForm(true);
  }

  async function deleteTransaction(transactionId: string) {
    setBusy(true);
    setError("");
    try {
      await request<void>(`/transactions/${transactionId}`, { method: "DELETE" });
      setDeletingId("");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not delete this transaction.");
    } finally {
      setBusy(false);
    }
  }

  async function loadMore() {
    setLoadingMore(true);
    setError("");
    try {
      const params = new URLSearchParams({ limit: "100", offset: String(transactions.length) });
      if (kind !== "all") params.set("transaction_type", kind);
      if (accountFilter) params.set("account_id", accountFilter);
      if (categoryFilter) params.set("category_id", categoryFilter);
      if (fromDate) params.set("start_date", fromDate);
      if (toDate) params.set("end_date", toDate);
      const page = await request<Page<Transaction>>(`/transactions?${params.toString()}`);
      setTransactions((current) => [...current, ...page.items]);
      setTotal(page.total);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load more transactions.");
    } finally {
      setLoadingMore(false);
    }
  }

  async function exportTransactions(fileType: "csv" | "pdf") {
    setDownloading(fileType);
    setExportError("");
    try {
      const params = new URLSearchParams();
      if (kind !== "all") params.set("transaction_type", kind);
      if (accountFilter) params.set("account_id", accountFilter);
      if (categoryFilter) params.set("category_id", categoryFilter);
      if (fromDate) params.set("start_date", fromDate);
      if (toDate) params.set("end_date", toDate);
      if (search.trim()) params.set("search", search.trim());
      const query = params.size ? `?${params.toString()}` : "";
      await download(`/exports/transactions.${fileType}${query}`);
    } catch (reason) {
      setFailedExportType(fileType);
      setExportError(reason instanceof Error ? reason.message : `Could not download the ${fileType.toUpperCase()} export.`);
    } finally {
      setDownloading("");
    }
  }

  const activeFilterCount = [kind !== "all", Boolean(accountFilter), Boolean(categoryFilter), Boolean(fromDate), Boolean(toDate)].filter(Boolean).length;
  const filters = (
    <div className="grid gap-3 rounded-2xl border border-line bg-white p-3 sm:grid-cols-2 sm:p-4 lg:grid-cols-5">
      <label className="text-xs font-semibold text-muted">Type<select className="mt-1.5 min-h-11 w-full rounded-xl border border-line bg-white px-3 text-sm text-ink" onChange={(event) => setKind(event.target.value as Kind)} value={kind}><option value="all">All activity</option><option value="expense">Expenses</option><option value="income">Income</option><option value="transfer">Transfers</option></select></label>
      <label className="text-xs font-semibold text-muted">Account<select className="mt-1.5 min-h-11 w-full rounded-xl border border-line bg-white px-3 text-sm text-ink" onChange={(event) => setAccountFilter(event.target.value)} value={accountFilter}><option value="">All accounts</option>{accounts.map((account) => <option key={account.id} value={account.id}>{account.name}{account.is_archived ? " (archived)" : ""}</option>)}</select></label>
      <label className="text-xs font-semibold text-muted">Category<select className="mt-1.5 min-h-11 w-full rounded-xl border border-line bg-white px-3 text-sm text-ink" onChange={(event) => setCategoryFilter(event.target.value)} value={categoryFilter}><option value="">All categories</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}{category.is_archived ? " (archived)" : ""}</option>)}</select></label>
      <label className="text-xs font-semibold text-muted">Start date (optional)<input className="mt-1.5 min-h-11 w-full rounded-xl border border-line bg-white px-3 text-sm text-ink" max={toDate || undefined} onChange={(event) => setFromDate(event.target.value)} type="date" value={fromDate} /></label>
      <label className="text-xs font-semibold text-muted">End date (optional)<input className="mt-1.5 min-h-11 w-full rounded-xl border border-line bg-white px-3 text-sm text-ink" min={fromDate || undefined} onChange={(event) => setToDate(event.target.value)} type="date" value={toDate} /></label>
    </div>
  );

  return (
    <>
      <header className="mb-4 flex items-end justify-between gap-4 md:mb-5">
        <div className="w-full min-w-0 md:w-auto">
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted md:text-[11px]">Your money, in motion</p>
          <div className="mt-1 flex items-center justify-between gap-2 md:block">
            <h1 className="text-2xl font-semibold tracking-[-0.04em] sm:text-3xl">Transactions</h1>
            <div className="flex shrink-0 items-center gap-1.5 md:hidden">
              <button aria-label="Download transactions as CSV" className="inline-flex min-h-10 items-center justify-center gap-1 rounded-xl border border-line bg-white px-2.5 text-xs font-semibold text-ink transition hover:bg-cloud disabled:cursor-wait disabled:opacity-60" disabled={Boolean(downloading)} onClick={() => void exportTransactions("csv")} title="Download CSV" type="button">
                <span aria-hidden="true" className="text-muted">↓</span>{downloading === "csv" ? "…" : "CSV"}
              </button>
              <button aria-label="Download transactions as PDF" className="inline-flex min-h-10 items-center justify-center gap-1 rounded-xl bg-ink px-2.5 text-xs font-semibold text-white transition hover:bg-ink/90 disabled:cursor-wait disabled:opacity-60" disabled={Boolean(downloading)} onClick={() => void exportTransactions("pdf")} title="Download PDF" type="button">
                <span aria-hidden="true">↓</span>{downloading === "pdf" ? "…" : "PDF"}
              </button>
            </div>
          </div>
          <p className="mt-1 hidden max-w-2xl text-sm leading-6 text-muted md:block">Income, expenses and transfers in one place. Filter by date, account or category.</p>
        </div>
        <div className="hidden shrink-0 md:block">
          {accounts.some((account) => !account.is_archived) ? <PrimaryButton onClick={startNewTransaction}>{showForm ? "Close" : "+ Add transaction"}</PrimaryButton> : <Link className="inline-flex min-h-11 items-center justify-center rounded-xl bg-ink px-4 text-sm font-semibold text-white" href="/dashboard/accounts">+ Add an account</Link>}
        </div>
      </header>
      {error && <div className="mb-5"><Feedback message={error} retry={() => void load()} /></div>}
      {exportError && <div className="mb-5"><Feedback message={exportError} retry={() => void exportTransactions(failedExportType)} /></div>}

      {showForm && <form onSubmit={createTransaction} className="mb-6 rounded-2xl border border-line bg-white p-4 sm:p-6">
        <div className="mb-5 flex items-start justify-between gap-4"><div><h2 className="font-semibold">{editingId ? "Edit transaction" : "Add a transaction"}</h2><p className="mt-1 text-sm text-muted">Account balances update as soon as it’s saved.</p></div><SecondaryButton onClick={() => {setShowForm(false); setEditingId("");}} type="button">Cancel</SecondaryButton></div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <label className="text-sm font-medium">Type<select className="mt-2 min-h-12 w-full rounded-xl border border-line bg-white px-3.5 text-base disabled:bg-cloud" disabled={Boolean(editingId)} onChange={(event) => {setTransactionType(event.target.value as Exclude<Kind, "all">); setCategoryId("");}} value={transactionType}><option value="expense">Expense</option><option value="income">Income</option><option value="transfer">Transfer</option></select></label>
          <label className="text-sm font-medium">{transactionType === "transfer" ? "From account" : "Account"}<select className="mt-2 min-h-12 w-full rounded-xl border border-line bg-white px-3.5 text-base disabled:bg-cloud" disabled={Boolean(editingId)} onChange={(event) => setAccountId(event.target.value)} required value={accountId}>{accounts.filter((account) => !account.is_archived || account.id === accountId).map((account) => <option key={account.id} value={account.id}>{account.name} · {account.currency}{account.is_archived ? " (archived)" : ""}</option>)}</select></label>
          {transactionType === "transfer" ? <label className="text-sm font-medium">To account<select className="mt-2 min-h-12 w-full rounded-xl border border-line bg-white px-3.5 text-base disabled:bg-cloud" disabled={Boolean(editingId)} onChange={(event) => setToAccountId(event.target.value)} required value={toAccountId}>{accounts.filter((account) => (!account.is_archived || account.id === toAccountId) && account.id !== accountId && account.currency === accounts.find((item) => item.id === accountId)?.currency).map((account) => <option key={account.id} value={account.id}>{account.name} · {account.currency}</option>)}</select></label> : <label className="text-sm font-medium">Category <span className="font-normal text-muted">(optional)</span><select className="mt-2 min-h-12 w-full rounded-xl border border-line bg-white px-3.5 text-base" onChange={(event) => setCategoryId(event.target.value)} value={categoryId}><option value="">Uncategorized</option>{availableCategories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>}
          <label className="text-sm font-medium">Amount<input className="mt-2 min-h-12 w-full rounded-xl border border-line bg-white px-3.5 text-base" inputMode="decimal" min="0.01" onChange={(event) => setAmount(event.target.value)} placeholder="0.00" required step="0.01" type="number" value={amount} /></label>
          <label className="text-sm font-medium">Date<input className="mt-2 min-h-12 w-full rounded-xl border border-line bg-white px-3.5 text-base" onChange={(event) => setTransactionDate(event.target.value)} required type="date" value={transactionDate} /></label>
          <label className="text-sm font-medium">Note <span className="font-normal text-muted">(optional)</span><input className="mt-2 min-h-12 w-full rounded-xl border border-line bg-white px-3.5 text-base" maxLength={240} onChange={(event) => setDescription(event.target.value)} placeholder="What was this for?" value={description} /></label>
        </div>
        {transactionType === "transfer" && accountId && toAccountId && accounts.find((item) => item.id === accountId)?.currency !== accounts.find((item) => item.id === toAccountId)?.currency && <p className="mt-3 text-sm text-muted">Transfers need accounts that use the same currency.</p>}
        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center"><PrimaryButton disabled={busy || !accountId || (transactionType === "transfer" && (!toAccountId || toAccountId === accountId))}>{busy ? "Saving…" : editingId ? "Save changes" : "Save transaction"}</PrimaryButton><p className="text-xs leading-5 text-muted">You can edit or delete this entry later.</p></div>
      </form>}

      <section aria-label="Transaction filters" className="mb-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="hidden items-center gap-2 md:flex"><h2 className="text-sm font-semibold">Activity</h2><span className="text-xs text-muted">{search ? visibleTransactions.length : total} {(search ? visibleTransactions.length : total) === 1 ? "result" : "results"}</span></div>
          <p className="hidden text-xs text-muted md:block">Downloads include the selected filters and search.</p>
          <div className="ml-auto hidden items-center gap-2 md:flex">
            <button aria-label="Download transactions as CSV" className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-line bg-white px-3 text-xs font-semibold text-ink transition hover:bg-cloud disabled:cursor-wait disabled:opacity-60" disabled={Boolean(downloading)} onClick={() => void exportTransactions("csv")} title="Download CSV" type="button">
              <span aria-hidden="true" className="text-muted">↓</span>{downloading === "csv" ? "Preparing…" : "CSV"}
            </button>
            <button aria-label="Download transactions as PDF" className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-ink px-3 text-xs font-semibold text-white transition hover:bg-ink/90 disabled:cursor-wait disabled:opacity-60" disabled={Boolean(downloading)} onClick={() => void exportTransactions("pdf")} title="Download PDF" type="button">
              <span aria-hidden="true">↓</span>{downloading === "pdf" ? "Preparing…" : "PDF"}
            </button>
          </div>
        </div>
        <div className="mb-2 flex items-center gap-2 md:hidden">
          <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-full bg-cloud px-3.5 text-muted focus-within:ring-2 focus-within:ring-ink/10"><SearchIcon /><input aria-label="Search transactions" className="min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-muted" onChange={(event) => setSearch(event.target.value)} placeholder="Search or filter" type="search" value={search} /></label>
          {accounts.some((account) => !account.is_archived) ? <button aria-label={showForm ? "Close transaction form" : "Add transaction"} className="grid size-11 shrink-0 place-items-center rounded-xl bg-ink text-xl font-medium text-white transition hover:bg-ink/90" onClick={startNewTransaction} type="button">{showForm ? "×" : "+"}</button> : <Link aria-label="Add an account" className="grid size-11 shrink-0 place-items-center rounded-xl bg-ink text-xl text-white" href="/dashboard/accounts">+</Link>}
        </div>
        <div className="mb-3 flex items-center gap-1 overflow-x-auto md:hidden">
          {kinds.map((item) => <button aria-pressed={kind === item.value} className={`min-h-10 shrink-0 rounded-full px-3 text-xs font-semibold transition-colors ${kind === item.value ? "bg-ink text-white" : "text-ink hover:bg-cloud"}`} key={item.value} onClick={() => setKind(item.value)} type="button">{item.label}</button>)}
          <button aria-label="More transaction filters" aria-expanded={showFilters} className={`ml-auto grid size-10 shrink-0 place-items-center rounded-full transition-colors ${showFilters ? "bg-cloud text-ink" : "text-muted hover:bg-cloud"}`} onClick={() => setShowFilters((open) => !open)} type="button"><FilterIcon /></button>
        </div>
        <div className="hidden md:block">{filters}</div>
        {showFilters && <div className="mb-3 md:hidden">{filters}</div>}
        {activeFilterCount > 0 && <div className="mb-2 flex justify-end md:hidden"><button className="min-h-8 px-2 text-[11px] font-semibold text-muted underline underline-offset-4" onClick={() => {setKind("all"); setAccountFilter(""); setCategoryFilter(""); setFromDate(""); setToDate("");}} type="button">Clear filters</button></div>}
      </section>
      {loading ? <LoadingPanel label="Loading transactions" /> : visibleTransactions.length === 0 ? <EmptyState title={search || total > 0 ? "No transactions match" : "No transactions yet"} text={search || total > 0 ? "Try another search or change your filters." : "Add your first transaction to start tracking your activity."} action={!showForm && total === 0 && accounts.some((account) => !account.is_archived) && <PrimaryButton onClick={startNewTransaction}>+ Add your first transaction</PrimaryButton>} /> : (
        <>
          <div className="space-y-3 md:hidden">
            {transactionGroups.map(([date, dayTransactions]) => <section aria-label={`Transactions for ${formatFinanceDate(date)}`} className="space-y-1.5" key={date}>
              <div className="flex items-center justify-between px-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted"><h2>{shortDate(date)}</h2><p>{dailySummary(dayTransactions)}</p></div>
              <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white px-3">
                {dayTransactions.map((transaction) => {
                  const categoryName = categoryNames.get(transaction.category_id ?? "");
                  const title = transaction.description || categoryName || (transaction.transaction_type === "transfer" ? "Transfer" : transaction.transaction_type === "income" ? "Income" : "Expense");
                  const meta = transaction.transaction_type === "transfer" ? "Transfer" : transaction.transaction_type === "income" ? "Income" : categoryName || "Expense";
                  return <div key={transaction.id}>
                    <button className="flex min-h-[3.65rem] w-full items-center justify-between gap-3 py-2 text-left" onClick={() => setActionTransaction(transaction)} type="button">
                      <span className="flex min-w-0 items-center gap-2.5"><span aria-hidden="true" className={`grid size-9 shrink-0 place-items-center rounded-xl text-xs font-semibold ${transaction.transaction_type === "income" ? "bg-cloud text-ink" : "bg-cloud text-muted"}`}>{transaction.transaction_type === "income" ? "+" : title.slice(0, 1).toUpperCase()}</span><span className="min-w-0"><span className="block truncate text-xs font-semibold text-ink">{title}</span><span className="mt-0.5 block truncate text-[10px] text-muted">{meta} · {accountNames.get(transaction.account_id) ?? "Account"}{transaction.to_account_id ? ` → ${accountNames.get(transaction.to_account_id) ?? "Account"}` : ""}</span></span></span>
                      <span className="shrink-0 text-xs font-semibold">{transaction.transaction_type === "expense" ? "-" : transaction.transaction_type === "income" ? "+" : ""}{formatMoney(transaction.amount, transaction.currency)}</span>
                    </button>
                    {deletingId === transaction.id && <div className="flex items-center justify-end gap-2 border-t border-line py-2"><span className="mr-auto text-[10px] text-muted">Delete this transaction?</span><SecondaryButton className="min-h-8 px-2 text-[10px]" onClick={() => setDeletingId("")} type="button">Cancel</SecondaryButton><button className="min-h-8 rounded-lg bg-red-700 px-2 text-[10px] font-semibold text-white disabled:opacity-50" disabled={busy} onClick={() => void deleteTransaction(transaction.id)} type="button">Delete</button></div>}
                  </div>;
                })}
              </div>
            </section>)}
            <p className="pt-1 text-center text-[10px] text-muted">Tap a transaction to edit or delete</p>
          </div>

          <div className="hidden overflow-hidden rounded-2xl border border-line bg-white md:block">
            <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-left text-xs"><thead className="bg-cloud/60 text-[10px] uppercase tracking-wide text-muted"><tr><th className="px-4 py-2.5 font-semibold">Transaction</th><th className="px-4 py-2.5 font-semibold">Account</th><th className="px-4 py-2.5 font-semibold">Date</th><th className="px-4 py-2.5 text-right font-semibold">Amount</th><th className="w-12 px-2 py-2.5" /></tr></thead><tbody className="divide-y divide-line">{visibleTransactions.map((transaction) => {
              const categoryName = categoryNames.get(transaction.category_id ?? "");
              const title = transaction.description || categoryName || (transaction.transaction_type === "transfer" ? "Transfer" : transaction.transaction_type === "income" ? "Income" : "Expense");
              return <tr className="transition-colors hover:bg-cloud/30" key={transaction.id}>
                <td className="px-4 py-2.5"><div className="flex items-center gap-2.5"><span aria-hidden="true" className={`grid size-8 shrink-0 place-items-center rounded-lg text-[10px] font-semibold ${transaction.transaction_type === "income" ? "bg-cloud text-ink" : "bg-cloud text-muted"}`}>{transaction.transaction_type === "income" ? "+" : title.slice(0, 1).toUpperCase()}</span><div className="min-w-0"><p className="truncate font-semibold">{title}</p><p className="mt-0.5 truncate text-[10px] text-muted">{transaction.transaction_type === "income" ? "Income" : transaction.transaction_type === "transfer" ? "Transfer" : categoryName || "Expense"}{transaction.category_id && categoryName ? ` · ${categoryName}` : ""}</p></div></div></td>
                <td className="px-4 py-2.5 text-muted">{accountNames.get(transaction.account_id) ?? "Account"}{transaction.to_account_id ? ` → ${accountNames.get(transaction.to_account_id) ?? "Account"}` : ""}</td>
                <td className="px-4 py-2.5 text-muted">{formatFinanceDate(transaction.transaction_date)}</td>
                <td className="px-4 py-2.5 text-right font-semibold">{transaction.transaction_type === "expense" ? "-" : transaction.transaction_type === "income" ? "+" : ""}{formatMoney(transaction.amount, transaction.currency)}</td>
                <td className="px-2 py-2.5 text-right">{deletingId === transaction.id ? <span className="inline-flex items-center gap-2"><button className="font-semibold text-muted" onClick={() => setDeletingId("")} type="button">Cancel</button><button className="font-semibold text-red-700" disabled={busy} onClick={() => void deleteTransaction(transaction.id)} type="button">Confirm</button></span> : <details className="relative inline-block text-left"><summary aria-label={`More actions for ${title}`} className="inline-grid size-9 cursor-pointer list-none place-items-center rounded-lg text-muted hover:bg-cloud hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink [&::-webkit-details-marker]:hidden"><MoreIcon /></summary><div className="absolute right-0 top-full z-20 mt-1 w-32 rounded-xl border border-line bg-white p-1 shadow-lg"><button className="block min-h-9 w-full rounded-lg px-3 text-left text-xs font-medium hover:bg-cloud" onClick={(event) => {event.currentTarget.closest("details")?.removeAttribute("open"); openEdit(transaction);}} type="button">Edit</button><button className="block min-h-9 w-full rounded-lg px-3 text-left text-xs font-medium text-red-700 hover:bg-red-50" onClick={(event) => {event.currentTarget.closest("details")?.removeAttribute("open"); setDeletingId(transaction.id);}} type="button">Delete</button></div></details>}</td>
              </tr>;
            })}</tbody></table></div>
          </div>
        </>
      )}
      {actionTransaction && <div className="fixed inset-0 z-50 flex items-end bg-ink/45 p-0 backdrop-blur-sm sm:items-center sm:justify-center sm:p-5" onClick={() => setActionTransaction(null)} role="presentation">
        <section aria-labelledby="transaction-actions-title" aria-modal="true" className="w-full rounded-t-3xl border border-line bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:max-w-md sm:rounded-3xl sm:p-6" onClick={(event) => event.stopPropagation()} role="dialog">
          <div className="mb-5 flex items-start justify-between gap-4"><div className="min-w-0"><p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">{actionTransaction.transaction_type}</p><h2 className="mt-1 truncate text-lg font-semibold" id="transaction-actions-title">{actionTransaction.description || categoryNames.get(actionTransaction.category_id ?? "") || "Transaction"}</h2><p className="mt-1 text-sm text-muted">{formatFinanceDate(actionTransaction.transaction_date)} · {formatMoney(actionTransaction.amount, actionTransaction.currency)}</p></div><button aria-label="Close transaction actions" className="grid size-10 shrink-0 place-items-center rounded-xl border border-line text-muted hover:bg-cloud" onClick={() => setActionTransaction(null)} type="button">×</button></div>
          <div className="grid gap-2"><PrimaryButton onClick={() => openEdit(actionTransaction)}>Edit transaction</PrimaryButton><button className="min-h-11 rounded-xl border border-red-200 bg-red-50 px-4 text-sm font-semibold text-red-700 hover:bg-red-100" onClick={() => {setDeletingId(actionTransaction.id); setActionTransaction(null);}} type="button">Delete transaction</button></div>
        </section>
      </div>}
      {!loading && transactions.length < total && <div className="mt-5 text-center"><SecondaryButton disabled={loadingMore} onClick={() => void loadMore()}>{loadingMore ? "Loading…" : `Load more (${total - transactions.length} remaining)`}</SecondaryButton></div>}
    </>
  );
}
