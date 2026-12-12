"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";

import {
  EmptyState,
  Feedback,
  Field,
  PrimaryButton,
  SecondaryButton,
} from "@/components/finance/finance-shell";
import { LoadingPanel, useFinanceApi } from "@/components/finance/use-finance-api";
import { type Debt, type DebtDetail, type DebtDirection, type DebtPage, type DebtStatus, type DebtSummary } from "@/lib/api/debts";
import { formatFinanceDate, formatMoney, newIdempotencyKey } from "@/lib/api/finance";

type DirectionFilter = "all" | DebtDirection;
type StatusFilter = "all" | DebtStatus;

function localToday() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

const directionLabel: Record<DebtDirection, string> = {
  owed_to_me: "Owed to me",
  i_owe: "I owe",
};

const statusLabel: Record<DebtStatus, string> = {
  open: "Open",
  partially_settled: "Partially settled",
  settled: "Settled",
};

const inputClass = "mt-2 min-h-12 w-full rounded-xl border border-line bg-white px-3.5 text-base text-ink outline-none focus:border-ink focus:ring-2 focus:ring-ink/10";

function TrashIcon({ className = "size-5" }: { className?: string }) {
  return <svg aria-hidden="true" className={className} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24">
    <path d="M3 6h18" />
    <path d="M8 6V4h8v2" />
    <path d="M19 6l-1 14H6L5 6" />
    <path d="M10 11v6M14 11v6" />
  </svg>;
}

export default function DebtsPage() {
  const request = useFinanceApi();
  const [debts, setDebts] = useState<Debt[]>([]);
  const [summary, setSummary] = useState<DebtSummary>({ currencies: [] });
  const [total, setTotal] = useState(0);
  const [direction, setDirection] = useState<DirectionFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState("");
  const [personName, setPersonName] = useState("");
  const [debtDirection, setDebtDirection] = useState<DebtDirection>("owed_to_me");
  const [amount, setAmount] = useState("");
  const [defaultCurrency, setDefaultCurrency] = useState("INR");
  const [currency, setCurrency] = useState("INR");
  const [profileReady, setProfileReady] = useState(false);
  const [debtDate, setDebtDate] = useState(localToday);
  const [dueDate, setDueDate] = useState("");
  const [description, setDescription] = useState("");
  const [notes, setNotes] = useState("");
  const [detail, setDetail] = useState<DebtDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [showPaymentForm, setShowPaymentForm] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentDate, setPaymentDate] = useState(localToday);
  const [paymentNote, setPaymentNote] = useState("");
  const [paymentRequestKey, setPaymentRequestKey] = useState("");
  const [confirmVoidId, setConfirmVoidId] = useState("");
  const [personSearch, setPersonSearch] = useState("");
  const [selectedPerson, setSelectedPerson] = useState("");
  const [personHistory, setPersonHistory] = useState<DebtDetail[]>([]);
  const [personHistoryLoading, setPersonHistoryLoading] = useState(false);
  const [personHistoryError, setPersonHistoryError] = useState("");
  const [deleteCandidate, setDeleteCandidate] = useState<Debt | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const detailController = useRef<AbortController | null>(null);
  const personHistoryController = useRef<AbortController | null>(null);

  const loadData = useCallback(async (signal?: AbortSignal, silent = false) => {
    if (!silent) setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ include_archived: "true", limit: "100", offset: "0" });
      const [firstPage, totals] = await Promise.all([
        request<DebtPage>(`/debts?${params.toString()}`, { signal }),
        request<DebtSummary>("/debts/summary", { signal }),
      ]);
      const allDebts = [...firstPage.items];
      const offsets = Array.from({ length: Math.ceil((firstPage.total - firstPage.items.length) / 100) }, (_, index) => firstPage.items.length + index * 100);
      for (let index = 0; index < offsets.length; index += 5) {
        const pages = await Promise.all(offsets.slice(index, index + 5).map((offset) => {
          const nextParams = new URLSearchParams({ include_archived: "true", limit: "100", offset: String(offset) });
          return request<DebtPage>(`/debts?${nextParams.toString()}`, { signal });
        }));
        for (const nextPage of pages) allDebts.push(...nextPage.items);
      }
      setDebts(allDebts);
      setTotal(firstPage.total);
      setSummary(totals);
    } catch (reason) {
      if (!signal?.aborted) setError(reason instanceof Error ? reason.message : "Could not load debts.");
    } finally {
      if (!signal?.aborted && !silent) setLoading(false);
    }
  }, [request]);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) void loadData(controller.signal);
    });
    return () => controller.abort();
  }, [loadData]);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve()
      .then(() => request<{ default_currency: string }>("/auth/me", { signal: controller.signal }))
      .then((profile) => {
        if (controller.signal.aborted) return;
        setDefaultCurrency(profile.default_currency);
        setCurrency(profile.default_currency);
        setProfileReady(true);
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        setError(reason instanceof Error ? reason.message : "Could not load your profile currency.");
        setProfileReady(true);
      });
    return () => controller.abort();
  }, [request]);

  async function refreshAfterChange(debtId?: string) {
    await loadData(undefined, true);
    if (debtId) {
      const updated = await request<DebtDetail>(`/debts/${debtId}`).catch(() => null);
      setDetail(updated);
      if (updated) setPersonHistory((current) => current.map((item) => item.id === updated.id ? updated : item));
    }
  }

  function closeDetail() {
    detailController.current?.abort();
    detailController.current = null;
    setDetail(null);
    setDetailLoading(false);
    setShowPaymentForm(false);
    setConfirmVoidId("");
  }

  function resetForm() {
    setShowForm(false);
    setEditingId("");
    setPersonName("");
    setDebtDirection("owed_to_me");
    setAmount("");
    setCurrency(defaultCurrency);
    setDebtDate(localToday());
    setDueDate("");
    setDescription("");
    setNotes("");
  }

  function openCreateForm() {
    closeDetail();
    closePerson();
    resetForm();
    setShowForm(true);
  }

  function openCreateForPerson(name: string) {
    closePerson();
    resetForm();
    setPersonName(name);
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function openEditForm(debt: Debt) {
    closeDetail();
    closePerson();
    setEditingId(debt.id);
    setPersonName(debt.person_name);
    setDebtDirection(debt.direction);
    setAmount(debt.amount);
    setCurrency(debt.currency);
    setDebtDate(debt.debt_date);
    setDueDate(debt.due_date ?? "");
    setDescription(debt.description ?? "");
    setNotes(debt.notes ?? "");
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function saveDebt(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const payload = {
        person_name: personName,
        direction: debtDirection,
        amount,
        currency,
        debt_date: debtDate,
        due_date: dueDate || null,
        description: description || null,
        notes: notes || null,
      };
      if (editingId) {
        await request<Debt>(`/debts/${editingId}`, { method: "PATCH", body: payload });
      } else {
        await request<Debt>("/debts", { method: "POST", body: payload });
      }
      resetForm();
      await loadData(undefined, true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save this debt.");
    } finally {
      setBusy(false);
    }
  }

  async function openDetail(debt: Debt) {
    detailController.current?.abort();
    const controller = new AbortController();
    detailController.current = controller;
    setDetailLoading(true);
    setDetail(null);
    setShowPaymentForm(false);
    setError("");
    try {
      const result = await request<DebtDetail>(`/debts/${debt.id}`, { signal: controller.signal });
      setDetail(result);
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(reason instanceof Error ? reason.message : "Could not load debt details.");
      }
    } finally {
      if (!controller.signal.aborted) setDetailLoading(false);
    }
  }

  async function openPerson(name: string) {
    personHistoryController.current?.abort();
    const controller = new AbortController();
    personHistoryController.current = controller;
    setSelectedPerson(name);
    setPersonHistory([]);
    setPersonHistoryError("");
    setPersonHistoryLoading(true);
    try {
      const matching = debts.filter((debt) => debt.person_name.trim().toLocaleLowerCase() === name.trim().toLocaleLowerCase());
      const records: DebtDetail[] = [];
      for (let index = 0; index < matching.length; index += 8) {
        const batch = await Promise.all(matching.slice(index, index + 8).map((debt) => request<DebtDetail>(`/debts/${debt.id}`, { signal: controller.signal })));
        if (controller.signal.aborted) return;
        records.push(...batch);
      }
      if (!controller.signal.aborted) setPersonHistory(records);
    } catch (reason) {
      if (!controller.signal.aborted) setPersonHistoryError(reason instanceof Error ? reason.message : "Could not load this person’s debt history.");
    } finally {
      if (!controller.signal.aborted) setPersonHistoryLoading(false);
    }
  }

  function closePerson() {
    personHistoryController.current?.abort();
    personHistoryController.current = null;
    setSelectedPerson("");
    setPersonHistoryLoading(false);
  }

  async function savePayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail) return;
    setBusy(true);
    setError("");
    try {
      await request(`/debts/${detail.id}/payments`, {
        method: "POST",
        idempotencyKey: paymentRequestKey || newIdempotencyKey(),
        body: { amount: paymentAmount, payment_date: paymentDate, note: paymentNote || null },
      });
      setPaymentAmount("");
      setPaymentNote("");
      setPaymentDate(localToday());
      setPaymentRequestKey("");
      setShowPaymentForm(false);
      await refreshAfterChange(detail.id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not record this settlement.");
    } finally {
      setBusy(false);
    }
  }

  async function voidPayment(paymentId: string) {
    if (!detail) return;
    setBusy(true);
    setError("");
    try {
      const updated = await request<DebtDetail>(
        `/debts/${detail.id}/payments/${paymentId}`,
        { method: "DELETE" },
      );
      setDetail(updated);
      setConfirmVoidId("");
      setPersonHistory((current) => current.map((item) => item.id === updated.id ? updated : item));
      await loadData(undefined, true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not correct this settlement.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteDebt(debt: Debt) {
    setBusy(true);
    setDeleteError("");
    try {
      await request<void>(`/debts/${debt.id}`, { method: "DELETE" });
      setDeleteCandidate(null);
      if (detail?.id === debt.id) closeDetail();
      const remainingForPerson = personHistory.filter((record) => record.id !== debt.id);
      setPersonHistory(remainingForPerson);
      if (selectedPerson && remainingForPerson.length === 0) closePerson();
      await loadData(undefined, true);
    } catch (reason) {
      setDeleteError(reason instanceof Error ? reason.message : "Could not delete this debt.");
    } finally {
      setBusy(false);
    }
  }

  const people = useMemo(() => {
    const grouped = new Map<string, { name: string; debts: Debt[] }>();
    for (const debt of debts) {
      const key = debt.person_name.trim().toLocaleLowerCase();
      const group = grouped.get(key) ?? { name: debt.person_name.trim(), debts: [] };
      group.debts.push(debt);
      grouped.set(key, group);
    }
    return [...grouped.values()].map((person) => {
      const balances = new Map<string, { owedToMe: number; iOwe: number }>();
      for (const debt of person.debts) {
        if (debt.is_archived) continue;
        const balance = balances.get(debt.currency) ?? { owedToMe: 0, iOwe: 0 };
        const remaining = Math.max(0, Number(debt.remaining_amount));
        if (debt.direction === "owed_to_me") balance.owedToMe += remaining;
        else balance.iOwe += remaining;
        balances.set(debt.currency, balance);
      }
      return { ...person, key: person.name.toLocaleLowerCase(), balances: [...balances.entries()] };
    }).sort((a, b) => a.name.localeCompare(b.name));
  }, [debts]);

  const visiblePeople = people.filter((person) => {
    if (personSearch.trim() && !person.name.toLocaleLowerCase().includes(personSearch.trim().toLocaleLowerCase())) return false;
    return person.debts.some((debt) => (direction === "all" || debt.direction === direction)
      && (statusFilter === "all" || debt.status === statusFilter));
  });

  return (
    <>
      <header className="mb-5 flex items-end justify-between gap-4 md:mb-6">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted md:text-[11px]">Personal finances, kept separate</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-[-0.04em] sm:text-3xl">Debts</h1>
          <p className="mt-1 hidden max-w-2xl text-sm leading-6 text-muted md:block">Track money you owe or are owed, separately from your accounts and transactions.</p>
        </div>
        <div className="hidden shrink-0 md:block"><PrimaryButton disabled={!showForm && !profileReady} onClick={showForm ? resetForm : openCreateForm}>{showForm ? "Close" : "+ Add debt"}</PrimaryButton></div>
      </header>

      {error && !detail && <div className="mb-5"><Feedback message={error} retry={() => void loadData()} /></div>}

      {summary.currencies.length > 0 && <section aria-label="Debt position summary" className="mb-6 space-y-3 md:mb-7">
        {summary.currencies.map((item) => {
          const owedToMe = Number(item.owed_to_me);
          const iOwe = Number(item.i_owe);
          const net = iOwe - owedToMe;
          const position = net > 0 ? `You owe ${formatMoney(net, item.currency)}` : net < 0 ? `You are owed ${formatMoney(Math.abs(net), item.currency)}` : `Settled up in ${item.currency}`;
          return <div className="grid gap-2.5 md:grid-cols-3" key={item.currency}>
            <article className="rounded-2xl bg-ink p-4 text-white shadow-[0_8px_24px_rgba(17,18,20,0.08)] md:p-5">
              <p className="text-[11px] font-medium text-white/65">Net position <span className="md:hidden">&middot; {item.currency}</span></p>
              <p className="mt-1 text-xl font-semibold tracking-tight sm:text-2xl">{position}</p>
            </article>
            <div className="grid grid-cols-2 gap-2.5 rounded-2xl bg-ink p-3 md:contents md:bg-transparent md:p-0">
              <article className="rounded-xl bg-[#1b1c1f] p-3 text-white shadow-sm md:rounded-2xl md:border md:border-line md:bg-white md:p-4 md:text-ink md:shadow-[0_2px_12px_rgba(17,18,20,0.025)]"><p className="text-[10px] text-white/65 md:text-xs md:text-muted">Owed to you</p><p className="mt-1 text-base font-semibold tracking-tight md:text-xl">{formatMoney(owedToMe, item.currency)}</p></article>
              <article className="rounded-xl bg-[#1b1c1f] p-3 text-white shadow-sm md:rounded-2xl md:border md:border-line md:bg-white md:p-4 md:text-ink md:shadow-[0_2px_12px_rgba(17,18,20,0.025)]"><p className="text-[10px] text-white/65 md:text-xs md:text-muted">You owe</p><p className="mt-1 text-base font-semibold tracking-tight md:text-xl">{formatMoney(iOwe, item.currency)}</p></article>
            </div>
          </div>;
        })}
      </section>}

      {showForm && <form onSubmit={saveDebt} className="mb-7 rounded-2xl border border-line bg-white p-4 shadow-[0_2px_12px_rgba(17,18,20,0.025)] sm:p-6">
        <div className="mb-5 flex items-start justify-between gap-4"><div><h2 className="font-semibold">{editingId ? "Edit debt" : "Add a debt"}</h2><p className="mt-1 text-sm leading-5 text-muted">This record stays separate from your tracked accounts and transactions.</p></div><SecondaryButton className="hidden sm:inline-flex" onClick={resetForm} type="button">Cancel</SecondaryButton></div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field autoComplete="name" label="Person" maxLength={120} onChange={(event) => setPersonName(event.target.value)} placeholder="Alex" required value={personName} />
          <label className="block text-sm font-medium">Direction<select className={inputClass} onChange={(event) => setDebtDirection(event.target.value as DebtDirection)} value={debtDirection}><option value="owed_to_me">They owe me</option><option value="i_owe">I owe them</option></select></label>
          <Field inputMode="decimal" label="Amount" min="0.01" onChange={(event) => setAmount(event.target.value)} placeholder="0.00" required step="0.01" type="number" value={amount} />
          <label className="block text-sm font-medium">Date<input className={inputClass} onChange={(event) => setDebtDate(event.target.value)} required type="date" value={debtDate} /></label>
          <label className="block text-sm font-medium">Due date <span className="font-normal text-muted">(optional)</span><input className={inputClass} onChange={(event) => setDueDate(event.target.value)} type="date" value={dueDate} /></label>
          <Field autoComplete="off" label="What is it for? (optional)" maxLength={240} onChange={(event) => setDescription(event.target.value)} placeholder="Shared trip costs" value={description} />
          <label className="block text-sm font-medium sm:col-span-2 lg:col-span-3">Notes <span className="font-normal text-muted">(optional)</span><textarea className="mt-2 min-h-24 w-full resize-y rounded-xl border border-line bg-white px-3.5 py-3 text-base text-ink outline-none focus:border-ink focus:ring-2 focus:ring-ink/10" maxLength={1000} onChange={(event) => setNotes(event.target.value)} placeholder="Add a detail you may want to remember" value={notes} /></label>
        </div>
        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center"><PrimaryButton disabled={busy}>{busy ? "Saving…" : editingId ? "Save changes" : "Save debt"}</PrimaryButton><SecondaryButton className="sm:hidden" onClick={resetForm} type="button">Cancel</SecondaryButton><p className="text-xs leading-5 text-muted">Totals stay separate for each currency.</p></div>
      </form>}

      <section aria-label="People and debts">
        <div className="mb-3 grid gap-2.5 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center">
          <label className="sr-only" htmlFor="debt-person-search">Search by name</label>
          <input className={`${inputClass} mt-0 min-h-11`} id="debt-person-search" onChange={(event) => setPersonSearch(event.target.value)} placeholder="Search by name" type="search" value={personSearch} />
          <div className="grid grid-cols-3 rounded-full border border-line bg-white p-1 sm:min-w-[17rem]">
            {([{ key: "all", label: "All" }, { key: "owed_to_me", label: "Owed to me" }, { key: "i_owe", label: "I owe" }] as const).map((item) => <button aria-pressed={direction === item.key} className={`min-h-9 rounded-full px-2.5 text-[11px] font-semibold transition-colors sm:text-xs ${direction === item.key ? "bg-ink text-white" : "text-muted hover:bg-cloud"}`} key={item.key} onClick={() => setDirection(item.key)} type="button">{item.label}</button>)}
          </div>
          <select aria-label="Filter people by debt status" className="min-h-11 rounded-xl border border-line bg-white px-3 text-sm text-ink" onChange={(event) => setStatusFilter(event.target.value as StatusFilter)} value={statusFilter}><option value="all">All statuses</option><option value="open">Open</option><option value="partially_settled">Partially settled</option><option value="settled">Settled</option></select>
        </div>
        <p className="mb-2.5 text-[11px] text-muted">{visiblePeople.length} {visiblePeople.length === 1 ? "person" : "people"} &middot; {total} {total === 1 ? "debt" : "debts"}</p>
        {loading ? <LoadingPanel label="Loading debts" /> : visiblePeople.length === 0 ? <EmptyState title={people.length === 0 ? "Keep track of money between you and others" : "No people match these filters"} text={people.length === 0 ? "Add a debt when you lend money or borrow from someone. Their full history will stay together here." : "Try another name or change your filters."} action={people.length === 0 && !showForm && <PrimaryButton onClick={openCreateForm}>+ Add your first debt</PrimaryButton>} /> : (
          <div className="grid items-start gap-2.5 md:grid-cols-2">
            {visiblePeople.map((person) => {
              const activeDebts = person.debts.filter((debt) => !debt.is_archived && debt.status !== "settled");
              const activeDebtCount = activeDebts.length;
              const historyCount = person.debts.length;
              const listedDebts = person.debts
                .filter((debt) => (direction === "all" || debt.direction === direction)
                  && (statusFilter === "all" || debt.status === statusFilter))
                .sort((a, b) => b.debt_date.localeCompare(a.debt_date) || b.created_at.localeCompare(a.created_at));
              const latestRecord = listedDebts.find((debt) => !debt.is_archived) ?? person.debts[0];
              const primaryBalance = person.balances[0];
              const directionPill = primaryBalance && primaryBalance[1].owedToMe !== primaryBalance[1].iOwe
                ? primaryBalance[1].owedToMe > primaryBalance[1].iOwe ? "Owed to you" : "You owe"
                : null;
              return <article className="min-w-0 rounded-2xl border border-line bg-white p-3.5 shadow-[0_2px_12px_rgba(17,18,20,0.025)] sm:p-4" key={person.key}>
                <div className="flex items-center justify-between gap-3">
                  <button className="flex min-w-0 flex-1 items-center gap-2.5 text-left" onClick={() => void openPerson(person.name)} type="button">
                    <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl bg-ink text-sm font-bold text-white">{person.name.slice(0, 1).toUpperCase()}</span>
                    <span className="min-w-0"><span className="block truncate text-sm font-semibold">{person.name}</span><span className="mt-0.5 block truncate text-[10px] text-muted">{activeDebtCount} active &middot; {latestRecord?.description || `${historyCount} ${historyCount === 1 ? "record" : "records"}`}</span></span>
                  </button>
                  {directionPill && <span className="shrink-0 rounded-full bg-cloud px-2.5 py-1 text-[10px] font-semibold text-ink">{directionPill}</span>}
                  <details className="relative hidden shrink-0 md:block"><summary aria-label={`More actions for ${person.name}`} className="grid size-9 cursor-pointer list-none place-items-center rounded-xl border border-line text-lg leading-none text-muted hover:bg-cloud [&::-webkit-details-marker]:hidden">&middot;&middot;&middot;</summary><div className="absolute right-0 top-full z-20 mt-1 w-40 rounded-xl border border-line bg-white p-1 shadow-lg"><button className="min-h-9 w-full rounded-lg px-3 text-left text-xs font-medium hover:bg-cloud" onClick={() => {void openPerson(person.name);}} type="button">View records ({historyCount})</button><button className="min-h-9 w-full rounded-lg px-3 text-left text-xs font-medium hover:bg-cloud" onClick={() => openCreateForPerson(person.name)} type="button">Add amount</button></div></details>
                </div>
                <button className="mt-3 flex w-full flex-wrap items-baseline gap-x-2 gap-y-0.5 text-left" onClick={() => void openPerson(person.name)} type="button">
                  {person.balances.length > 0 ? person.balances.map(([code, balance]) => {
                    const net = balance.iOwe - balance.owedToMe;
                    const label = net > 0 ? "You owe them" : net < 0 ? "They owe you" : "Settled";
                    return <span className="flex items-baseline gap-2" key={code}><span className="text-[10px] text-muted">{person.balances.length > 1 ? `${label} (${code})` : label}</span><span className="text-lg font-semibold tracking-tight">{formatMoney(Math.abs(net), code)}</span></span>;
                  }) : <span className="text-sm text-muted">No outstanding balance</span>}
                </button>
                <div className="mt-3 flex items-center gap-2 border-t border-line pt-2.5">
                  <button className="min-h-10 flex-1 rounded-xl px-2 text-xs font-semibold text-ink hover:bg-cloud" onClick={() => void openPerson(person.name)} type="button">View records <span className="text-muted">({historyCount})</span></button>
                  <button className="min-h-10 flex-1 rounded-xl bg-ink px-3 text-xs font-semibold text-white hover:bg-ink/90" onClick={() => openCreateForPerson(person.name)} type="button">+ Add amount</button>
                </div>
              </article>;
            })}
          </div>
        )}
      </section>

      {!showForm && <div className="mt-4 md:hidden"><PrimaryButton className="w-full" disabled={!profileReady} onClick={openCreateForm}>+ Add debt</PrimaryButton></div>}

      {selectedPerson && <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-5" onClick={(event) => { if (event.target === event.currentTarget) closePerson(); }} onKeyDown={(event) => { if (event.key === "Escape") closePerson(); }} role="presentation">
        <section aria-label={`${selectedPerson} debt history`} aria-modal="true" className="max-h-[92dvh] w-full overscroll-contain rounded-t-3xl bg-paper p-4 pb-[calc(5rem+env(safe-area-inset-bottom))] shadow-2xl sm:max-w-2xl sm:rounded-3xl sm:p-6" role="dialog">
          <div className="sticky top-0 z-10 -mx-4 -mt-4 mb-3 flex items-start justify-between gap-4 border-b border-line bg-paper px-4 pb-3 pt-4 sm:static sm:m-0 sm:border-0 sm:bg-transparent sm:p-0"><div className="flex min-w-0 items-center gap-3"><span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-xl bg-ink text-sm font-bold text-white">{selectedPerson.slice(0, 1).toUpperCase()}</span><div className="min-w-0"><p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Person history</p><h2 className="mt-1 truncate text-xl font-semibold tracking-tight">{selectedPerson}</h2></div></div><button aria-label="Close person history" className="grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-white text-xl hover:bg-cloud" onClick={closePerson} type="button">×</button></div>
          <p className="mt-3 text-sm leading-5 text-muted">Each amount and settlement stays linked to its own record.</p>
          <PrimaryButton className="mt-4 w-full" onClick={() => openCreateForPerson(selectedPerson)}>+ Add another amount</PrimaryButton>
          {personHistoryError && <div className="mt-4"><Feedback message={personHistoryError} retry={() => void openPerson(selectedPerson)} /></div>}
          {personHistoryLoading ? <div aria-busy="true" className="mt-5 space-y-3"><div className="h-28 animate-pulse rounded-2xl bg-cloud" /><div className="h-36 animate-pulse rounded-2xl bg-cloud" /></div> : personHistory.length === 0 ? <div className="mt-5 rounded-2xl border border-dashed border-line bg-white p-6 text-center text-sm text-muted">No debt records found for this person.</div> : <div className="mt-5 space-y-3">{personHistory.slice().sort((a, b) => b.debt_date.localeCompare(a.debt_date) || b.created_at.localeCompare(a.created_at)).map((record) => <article className="rounded-2xl border border-line bg-white p-4 sm:p-5" key={record.id}>
            <div className="flex items-start justify-between gap-3"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${record.direction === "owed_to_me" ? "bg-ink text-white" : "bg-cloud text-ink"}`}>{record.direction === "owed_to_me" ? "They owe you" : "You owe them"}</span><span className="text-xs text-muted">{statusLabel[record.status]}{record.is_archived ? " · Archived" : ""}</span></div><p className="mt-2 truncate font-semibold">{record.description || "Personal debt"}</p><p className="mt-1 text-xs text-muted">Added {formatFinanceDate(record.debt_date)}</p></div><div className="shrink-0 text-right"><p className="text-[11px] text-muted">Remaining</p><p className="mt-1 text-lg font-semibold">{formatMoney(record.remaining_amount, record.currency)}</p></div></div>
            <div className="mt-3 grid grid-cols-2 gap-3 rounded-xl bg-cloud/55 p-3 text-xs"><div><p className="text-muted">Original amount</p><p className="mt-1 font-semibold">{formatMoney(record.amount, record.currency)}</p></div><div><p className="text-muted">Settled</p><p className="mt-1 font-semibold">{formatMoney(record.paid_amount, record.currency)}</p></div></div>
            <div className="mt-3 border-t border-line pt-3"><h3 className="text-xs font-semibold">Settlement history <span className="font-normal text-muted">· {record.payments.filter((payment) => !payment.is_voided).length} active</span></h3>{record.payments.length === 0 ? <p className="mt-2 text-xs text-muted">No settlements recorded.</p> : <ul className="mt-2 space-y-2">{record.payments.map((payment) => <li className="flex items-center justify-between gap-3 text-xs" key={payment.id}><span className={`min-w-0 truncate ${payment.is_voided ? "text-muted line-through" : "text-ink"}`}>{payment.note || (record.direction === "owed_to_me" ? "Payment received" : "Payment made")} · {formatFinanceDate(payment.payment_date)}{payment.is_voided ? " · Corrected" : ""}</span><span className={`shrink-0 font-semibold ${payment.is_voided ? "text-muted line-through" : ""}`}>{formatMoney(payment.amount, record.currency)}</span></li>)}</ul>}</div>
             <div className="mt-3 grid grid-cols-3 gap-1 border-t border-line pt-3 sm:flex sm:justify-end sm:gap-2"><button className="min-h-11 rounded-lg px-1 text-xs font-semibold leading-tight text-ink hover:bg-cloud sm:px-3 sm:text-sm" onClick={() => void openDetail(record)} type="button"><span className="sm:hidden">Payments</span><span className="hidden sm:inline">Manage settlement</span></button><button className="min-h-11 rounded-lg px-1 text-xs font-semibold text-muted hover:bg-cloud hover:text-ink sm:px-3 sm:text-sm" onClick={() => openEditForm(record)} type="button">Edit</button><button aria-label={`Delete ${record.description || "debt"} for ${record.person_name}`} className="inline-flex min-h-11 items-center justify-center gap-1 rounded-lg px-1 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50 sm:gap-2 sm:px-3 sm:text-sm" disabled={busy} onClick={() => { setDeleteError(""); setDeleteCandidate(record); }} title="Delete debt" type="button"><TrashIcon /><span>Delete</span></button></div>
          </article>)}</div>}
        </section>
      </div>}

      {deleteCandidate && <div className="fixed inset-0 z-[60] flex items-end justify-center bg-ink/50 p-0 backdrop-blur-[2px] sm:items-center sm:p-5" onClick={(event) => { if (event.target === event.currentTarget && !busy) setDeleteCandidate(null); }} role="presentation">
        <section aria-labelledby="delete-debt-title" aria-modal="true" className="w-full rounded-t-3xl bg-paper p-5 pb-[max(env(safe-area-inset-bottom),1.25rem)] shadow-2xl sm:max-w-md sm:rounded-3xl sm:p-6" role="alertdialog">
          <h2 className="text-lg font-semibold" id="delete-debt-title">Delete this debt?</h2>
          <p className="mt-2 text-sm leading-6 text-muted">“{deleteCandidate.person_name}” · {deleteCandidate.description || directionLabel[deleteCandidate.direction]} · {formatMoney(deleteCandidate.amount, deleteCandidate.currency)} will be permanently deleted, along with all its settlement history. This can’t be undone.</p>
          {deleteError && <div className="mt-4"><Feedback message={deleteError} /></div>}
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><SecondaryButton disabled={busy} onClick={() => setDeleteCandidate(null)}>Cancel</SecondaryButton><button className="min-h-11 rounded-xl bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-60" disabled={busy} onClick={() => void deleteDebt(deleteCandidate)} type="button">{busy ? "Deleting…" : "Delete debt and history"}</button></div>
        </section>
      </div>}

      {(detailLoading || detail) && <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-5" onClick={(event) => {if (event.target === event.currentTarget) closeDetail();}} onKeyDown={(event) => {if (event.key === "Escape") closeDetail();}} role="presentation">
        <section aria-labelledby="debt-detail-title" aria-modal="true" className="max-h-[92dvh] w-full overscroll-contain rounded-t-3xl bg-paper p-4 pb-[calc(5rem+env(safe-area-inset-bottom))] shadow-2xl sm:max-w-2xl sm:rounded-3xl sm:p-6" role="dialog">
          {detailLoading || !detail ? <div aria-busy="true" className="space-y-3 py-5"><p id="debt-detail-title" role="status" className="text-sm text-muted">Loading debt details…</p><div className="h-24 animate-pulse rounded-2xl bg-cloud" /><div className="h-40 animate-pulse rounded-2xl bg-cloud" /></div> : <>
            <div className="flex items-start justify-between gap-4"><div className="min-w-0"><p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">{directionLabel[detail.direction]} · {statusLabel[detail.status]}</p><h2 className="mt-1 truncate text-xl font-semibold tracking-tight" id="debt-detail-title">{detail.person_name}</h2><p className="mt-1 text-sm text-muted">{detail.description || "Personal debt"}</p></div><button aria-label="Close debt details" className="grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-white text-xl hover:bg-cloud" onClick={closeDetail} type="button">×</button></div>
            {error && <div className="mt-4"><Feedback message={error} /></div>}
            <div className="mt-5 rounded-2xl bg-ink p-4 text-white sm:p-5"><p className="text-xs text-white/65">Remaining balance</p><p className="mt-1 break-words text-3xl font-semibold tracking-tight">{formatMoney(detail.remaining_amount, detail.currency)}</p><div className="mt-4 grid grid-cols-2 gap-3 border-t border-white/15 pt-3 text-sm"><div><p className="text-xs text-white/60">Original amount</p><p className="mt-1 font-medium">{formatMoney(detail.amount, detail.currency)}</p></div><div><p className="text-xs text-white/60">Settled so far</p><p className="mt-1 font-medium">{formatMoney(detail.paid_amount, detail.currency)}</p></div></div></div>
            <div className="mt-4 grid grid-cols-2 gap-3 rounded-2xl border border-line bg-white p-4 text-sm"><div><p className="text-xs text-muted">Recorded</p><p className="mt-1 font-medium">{formatFinanceDate(detail.debt_date)}</p></div><div><p className="text-xs text-muted">Due date</p><p className="mt-1 font-medium">{detail.due_date ? formatFinanceDate(detail.due_date) : "Not set"}</p></div></div>
            {detail.notes && <p className="mt-4 whitespace-pre-wrap rounded-2xl border border-line bg-white p-4 text-sm leading-6 text-muted">{detail.notes}</p>}

            {detail.status !== "settled" && !detail.is_archived && <div className="mt-5">{!showPaymentForm ? <PrimaryButton className="w-full" onClick={() => {setPaymentAmount(detail.remaining_amount); setPaymentDate(localToday()); setPaymentRequestKey(newIdempotencyKey()); setShowPaymentForm(true);}}>+ Record a settlement</PrimaryButton> : <form className="rounded-2xl border border-line bg-white p-4" onSubmit={savePayment}><div className="mb-4 flex items-start justify-between gap-3"><div><h3 className="font-semibold">Record a settlement</h3><p className="mt-1 text-xs leading-5 text-muted">This only updates this debt’s history.</p></div><button aria-label="Close settlement form" className="min-h-9 rounded-lg px-2 text-sm text-muted hover:bg-cloud" onClick={() => {setShowPaymentForm(false); setPaymentRequestKey("");}} type="button">Cancel</button></div><div className="grid gap-3 sm:grid-cols-2"><Field inputMode="decimal" label="Amount" max={detail.remaining_amount} min="0.01" onChange={(event) => {setPaymentAmount(event.target.value); setPaymentRequestKey(newIdempotencyKey());}} required step="0.01" type="number" value={paymentAmount} /><label className="block text-sm font-medium">Date<input className={inputClass} onChange={(event) => {setPaymentDate(event.target.value); setPaymentRequestKey(newIdempotencyKey());}} required type="date" value={paymentDate} /></label><Field className="sm:col-span-2" label="Note (optional)" maxLength={240} onChange={(event) => {setPaymentNote(event.target.value); setPaymentRequestKey(newIdempotencyKey());}} placeholder="Paid in cash" value={paymentNote} /></div><PrimaryButton className="mt-4 w-full sm:w-auto" disabled={busy}>{busy ? "Saving…" : "Save settlement"}</PrimaryButton></form>}</div>}

            <section className="mt-6"><div className="mb-3 flex items-center justify-between gap-3"><h3 className="font-semibold">Settlement history</h3><span className="text-xs text-muted">{detail.payments.filter((payment) => !payment.is_voided).length} recorded</span></div>{detail.payments.length === 0 ? <div className="rounded-2xl border border-dashed border-line bg-white p-5 text-center"><p className="text-sm font-medium">No settlements yet</p><p className="mt-1 text-xs text-muted">Partial and full payments will appear here.</p></div> : <div className="divide-y divide-line rounded-2xl border border-line bg-white px-4">{detail.payments.map((payment) => <div className="py-3" key={payment.id}><div className="flex items-center justify-between gap-3"><div className="flex min-w-0 items-center gap-3"><span aria-hidden="true" className={`grid size-9 shrink-0 place-items-center rounded-xl text-sm font-semibold ${payment.is_voided ? "bg-cloud text-muted" : "bg-ink text-white"}`}>{payment.is_voided ? "×" : "✓"}</span><div className="min-w-0"><p className={`truncate text-sm font-semibold ${payment.is_voided ? "text-muted line-through" : ""}`}>{payment.note || (detail.direction === "owed_to_me" ? "Payment received" : "Payment made")}</p><p className="mt-1 text-xs text-muted">{formatFinanceDate(payment.payment_date)}{payment.is_voided ? " · Corrected" : ""}</p></div></div><div className="flex shrink-0 items-center gap-2"><span className={`text-sm font-semibold ${payment.is_voided ? "text-muted line-through" : ""}`}>{formatMoney(payment.amount, detail.currency)}</span>{!payment.is_voided && <button aria-label={`Correct settlement of ${formatMoney(payment.amount, detail.currency)}`} className="min-h-9 rounded-lg px-2 text-xs font-medium text-muted hover:bg-cloud hover:text-ink disabled:opacity-50" disabled={busy} onClick={() => setConfirmVoidId(confirmVoidId === payment.id ? "" : payment.id)} title="Correct settlement" type="button">Correct</button>}</div></div>{confirmVoidId === payment.id && <div className="mt-3 rounded-xl border border-line bg-cloud/70 p-3"><p className="text-xs leading-5 text-muted">This settlement will stay in the history as corrected and will no longer affect the outstanding balance.</p><div className="mt-3 flex justify-end gap-2"><SecondaryButton className="min-h-9 px-3 py-1.5 text-xs" disabled={busy} onClick={() => setConfirmVoidId("")}>Keep payment</SecondaryButton><PrimaryButton className="min-h-9 px-3 py-1.5 text-xs" disabled={busy} onClick={() => void voidPayment(payment.id)}>{busy ? "Saving…" : "Confirm correction"}</PrimaryButton></div></div>}</div>)}</div>}</section>
          </>}
        </section>
      </div>}
    </>
  );
}
