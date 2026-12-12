"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

import {
  EmptyState,
  Feedback,
  Field,
  PageHeading,
  PrimaryButton,
  SecondaryButton,
} from "@/components/finance/finance-shell";
import { LoadingPanel, useFinanceApi } from "@/components/finance/use-finance-api";
import { formatAccountType, formatMoney, type Account, type Page } from "@/lib/api/finance";
import { useAuth } from "@/providers/auth-provider";

const accountTypes = ["checking", "savings", "cash", "credit_card", "other"] as const;

function DeleteIcon() {
  return <svg aria-hidden="true" className="size-3.5" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" viewBox="0 0 24 24"><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="m19 6-1 14H6L5 6" /><path d="M10 11v6M14 11v6" /></svg>;
}

function MoreIcon() {
  return <svg aria-hidden="true" className="size-4" fill="currentColor" viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="19" cy="12" r="1.7" /></svg>;
}

export default function AccountsPage() {
  const { accessToken, isReady } = useAuth();
  const request = useFinanceApi();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState("");
  const [name, setName] = useState("");
  const [accountType, setAccountType] = useState<Account["account_type"]>("checking");
  const [openingBalance, setOpeningBalance] = useState("0.00");
  const [deleteCandidate, setDeleteCandidate] = useState<Account | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const formAccountTypes: Account["account_type"][] = accountTypes.includes(
    accountType as (typeof accountTypes)[number],
  )
    ? [...accountTypes]
    : [accountType, ...accountTypes];
  const activeAccounts = accounts.filter((account) => !account.is_archived);
  const activeAccountTypes = Array.from(new Set(activeAccounts.map((account) => formatAccountType(account.account_type))));
  const totalBalances = activeAccounts.reduce((balances, account) => {
    balances.set(account.currency, (balances.get(account.currency) ?? 0) + Number(account.current_balance));
    return balances;
  }, new Map<string, number>());

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError("");
    try {
      const result = await request<Page<Account>>("/accounts?include_archived=true&limit=100&offset=0", { signal });
      setAccounts(result.items);
    } catch (reason) {
      if (!signal?.aborted) setError(reason instanceof Error ? reason.message : "Could not load accounts.");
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

  async function createAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (editingId) {
        await request<Account>(`/accounts/${editingId}`, {
          method: "PATCH",
          body: { name, account_type: accountType, opening_balance: openingBalance },
        });
      } else {
        await request<Account>("/accounts", {
          method: "POST",
          body: { name, account_type: accountType, opening_balance: openingBalance },
        });
      }
      setName("");
      setOpeningBalance("0.00");
      setEditingId("");
      setShowForm(false);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create this account.");
    } finally {
      setBusy(false);
    }
  }

  function openCreateForm() {
    setEditingId("");
    setName("");
    setAccountType("checking");
    setOpeningBalance("0.00");
    setShowForm(true);
  }

  function openEditForm(account: Account) {
    setEditingId(account.id);
    setName(account.name);
    setAccountType(account.account_type);
    setOpeningBalance(account.opening_balance);
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function deleteAccount(account: Account) {
    setBusy(true);
    setDeleteError("");
    try {
      await request<void>(`/accounts/${account.id}`, { method: "DELETE" });
      setDeleteCandidate(null);
      await load();
    } catch (reason) {
      setDeleteError(reason instanceof Error ? reason.message : "Could not delete this account.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeading
        eyebrow="Your money"
        title="Accounts"
        description="Add the places you keep money—bank, cash, card, or savings. PennyWise tracks balances you enter; it does not connect to your bank."
        action={<PrimaryButton className="w-full sm:w-auto" onClick={showForm ? () => {setShowForm(false); setEditingId("");} : openCreateForm}>{showForm ? "Close" : "+ Add account"}</PrimaryButton>}
      />

      {error && <div className="mb-5"><Feedback message={error} retry={() => void load()} /></div>}

      {!loading && <section aria-label="Account overview" className="mb-5 grid grid-cols-2 gap-2.5 sm:mb-6 sm:gap-3 md:grid-cols-3">
        <article className="rounded-2xl border border-line bg-white p-3.5 sm:p-4"><p className="text-[11px] font-medium text-muted sm:text-xs">Active accounts</p><p className="mt-1 text-xl font-semibold tracking-tight sm:text-2xl">{activeAccounts.length}</p></article>
        <article className="rounded-2xl border border-line bg-white p-3.5 sm:p-4"><p className="text-[11px] font-medium text-muted md:hidden">Types</p><p className="hidden text-xs font-medium text-muted md:block">Account types</p><p className="mt-1 truncate text-sm font-semibold md:hidden">{activeAccountTypes.map((type) => type.replace(/ account$/i, "")).join(", ") || "None"}</p><p className="mt-1 hidden text-xl font-semibold tracking-tight sm:text-2xl md:block">{activeAccountTypes.length}</p><p className="mt-0.5 hidden truncate text-xs text-muted md:block">{activeAccountTypes.join(", ") || "No account types yet"}</p></article>
        <article aria-label="Total balance" className="hidden rounded-2xl bg-ink p-4 text-white shadow-[0_5px_16px_rgba(17,18,20,0.12)] md:block"><p className="text-[10px] font-medium text-white/65">Total balance</p>{totalBalances.size === 0 ? <p className="mt-1 text-xl font-semibold">{formatMoney(0, "INR")}</p> : <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">{Array.from(totalBalances.entries()).map(([currency, balance]) => <p className="text-xl font-semibold tracking-tight" key={currency}>{formatMoney(balance, currency)}</p>)}</div>}</article>
      </section>}

      {showForm && (
        <form onSubmit={createAccount} className="mb-6 rounded-2xl border border-line bg-white p-4 sm:p-6">
            <div className="mb-5 flex items-start justify-between gap-4">
            <div><h2 className="font-semibold">{editingId ? "Edit account" : "Add an account to track"}</h2><p className="mt-1 text-sm text-muted">{editingId ? "Update the account details. New accounts use your default currency." : "This is manual tracking—no bank sign-in or connection is involved. New accounts use your default currency."}</p></div>
            <SecondaryButton onClick={() => {setShowForm(false); setEditingId("");}} type="button">Cancel</SecondaryButton>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Account name" autoComplete="off" maxLength={80} onChange={(event) => setName(event.target.value)} placeholder="Everyday checking" required value={name} />
            <label className="block text-sm font-medium">Account type<select className="mt-2 min-h-12 w-full rounded-xl border border-line bg-white px-3.5 text-base outline-none focus:border-ink" onChange={(event) => setAccountType(event.target.value as Account["account_type"])} value={accountType}>{formAccountTypes.map((type) => <option key={type} value={type}>{formatAccountType(type)}</option>)}</select></label>
            <Field label="Starting balance" inputMode="decimal" min="-9999999999999999.99" onChange={(event) => setOpeningBalance(event.target.value)} step="0.01" type="number" value={openingBalance} />
          </div>
          <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center"><PrimaryButton disabled={busy}>{busy ? "Saving…" : editingId ? "Save changes" : "Save account"}</PrimaryButton><p className="text-xs leading-5 text-muted">Enter the amount already in this account. It sets the starting point and does not create a transaction; future activity updates it.</p></div>
        </form>
      )}

      <section aria-label="Account list">
        <div className="mb-4 flex items-center justify-between gap-4">
          <p className="text-sm text-muted">{accounts.length} {accounts.length === 1 ? "account" : "accounts"}</p>
        </div>
        {loading ? <LoadingPanel label="Loading accounts" /> : accounts.length === 0 ? (
          <EmptyState title="Choose what you want to track" text="Add a bank balance, cash wallet, credit card, or savings account. This does not link to your bank; you enter balances and transactions yourself." action={!showForm && <PrimaryButton onClick={openCreateForm}>＋ Add your first account</PrimaryButton>} />
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {accounts.map((account) => (
              <article className="overflow-hidden rounded-2xl border border-line bg-white shadow-[0_2px_12px_rgba(17,18,20,0.025)]" key={account.id}>
                <div className="p-4 sm:p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-3"><span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl bg-cloud text-xs font-bold uppercase text-ink">{account.account_type.slice(0, 2)}</span><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h2 className="truncate font-semibold">{account.name}</h2>{account.is_archived && <span className="rounded-full bg-cloud px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted">Archived</span>}</div><p className="mt-1 text-sm text-muted">{formatAccountType(account.account_type)} · {account.currency}</p></div></div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button className="hidden min-h-10 items-center justify-center rounded-lg border border-line px-3 text-xs font-semibold text-ink hover:bg-cloud sm:inline-flex" disabled={busy} onClick={() => openEditForm(account)} type="button">Edit</button>
                      <details className="relative">
                        <summary aria-label={`More actions for ${account.name}`} className="grid size-10 cursor-pointer list-none place-items-center rounded-lg text-muted transition-colors hover:bg-cloud hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink [&::-webkit-details-marker]:hidden"><MoreIcon /></summary>
                        <div className="absolute right-0 top-full z-20 mt-1 w-40 rounded-xl border border-line bg-white p-1.5 shadow-lg">
                          <button className="flex min-h-10 w-full items-center gap-2 rounded-lg px-3 text-left text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50" disabled={busy} onClick={(event) => {event.currentTarget.closest("details")?.removeAttribute("open"); setDeleteError(""); setDeleteCandidate(account);}} type="button"><DeleteIcon /> Delete account</button>
                        </div>
                      </details>
                    </div>
                  </div>
                  <div className="mt-4 rounded-xl bg-cloud/55 p-3.5 sm:p-4"><p className="text-xs font-medium text-muted">Current balance</p><p className="mt-1 break-words text-2xl font-semibold tracking-tight">{formatMoney(account.current_balance, account.currency)}</p><div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line/80 pt-3 text-xs"><span className="text-muted">Starting balance</span><span className="font-medium text-ink">{formatMoney(account.opening_balance, account.currency)}</span></div></div>
                  <button className="mt-3 min-h-10 w-full rounded-lg border border-line bg-white text-xs font-semibold text-ink transition hover:bg-cloud sm:hidden" disabled={busy} onClick={() => openEditForm(account)} type="button">Edit account</button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
      {deleteCandidate && <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 p-0 backdrop-blur-[2px] sm:items-center sm:p-5" onClick={(event) => {if (event.target === event.currentTarget && !busy) setDeleteCandidate(null);}} role="presentation">
        <section aria-labelledby="delete-account-title" aria-modal="true" className="w-full rounded-t-3xl bg-paper p-5 pb-[max(env(safe-area-inset-bottom),1.25rem)] shadow-2xl sm:max-w-md sm:rounded-3xl sm:p-6" role="alertdialog">
          <h2 className="text-lg font-semibold" id="delete-account-title">Delete this account?</h2>
          <p className="mt-2 text-sm leading-6 text-muted">“{deleteCandidate.name}” and its starting balance will be permanently removed. Accounts with transaction history can’t be deleted; delete those transactions first. This action can’t be undone.</p>
          {deleteError && <div className="mt-4"><Feedback message={deleteError} /></div>}
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><SecondaryButton disabled={busy} onClick={() => setDeleteCandidate(null)}>Cancel</SecondaryButton><button className="min-h-11 rounded-xl bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-60" disabled={busy} onClick={() => void deleteAccount(deleteCandidate)} type="button">{busy ? "Deleting…" : "Delete account"}</button></div>
        </section>
      </div>}
    </>
  );
}
