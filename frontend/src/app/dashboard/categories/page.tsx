"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

import {
  Feedback,
  PrimaryButton,
  SecondaryButton,
} from "@/components/finance/finance-shell";
import { LoadingPanel, useFinanceApi } from "@/components/finance/use-finance-api";
import { CategoryIcon } from "@/components/finance/category-icon";
import { type Category, type Page } from "@/lib/api/finance";
import { useAuth } from "@/providers/auth-provider";

function EditIcon() {
  return <svg aria-hidden="true" className="size-3.5" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" viewBox="0 0 24 24"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z" /></svg>;
}

function DeleteIcon() {
  return <svg aria-hidden="true" className="size-3.5" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" viewBox="0 0 24 24"><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="m19 6-1 14H6L5 6" /><path d="M10 11v6M14 11v6" /></svg>;
}

function MoreIcon() {
  return <svg aria-hidden="true" className="size-4" fill="currentColor" viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></svg>;
}

export default function CategoriesPage() {
  const { accessToken, isReady } = useAuth();
  const request = useFinanceApi();
  const [categories, setCategories] = useState<Category[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [categoryType, setCategoryType] = useState<"expense" | "income">("expense");
  const [activeCategoryType, setActiveCategoryType] = useState<"expense" | "income">("expense");
  const [editingId, setEditingId] = useState("");
  const [editingName, setEditingName] = useState("");
  const [deleteCandidate, setDeleteCandidate] = useState<Category | null>(null);
  const [deleteError, setDeleteError] = useState("");

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError("");
    try {
      const result = await request<Page<Category>>("/categories?include_archived=true&limit=100&offset=0", { signal });
      setCategories(result.items);
      setTotal(result.total);
    } catch (reason) {
      if (!signal?.aborted) setError(reason instanceof Error ? reason.message : "Could not load categories.");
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

  async function createCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await request<Category>("/categories", { method: "POST", body: { name, category_type: categoryType } });
      setName("");
      setShowForm(false);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create this category.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteCategory(category: Category) {
    setBusy(true);
    setDeleteError("");
    try {
      await request<void>(`/categories/${category.id}`, { method: "DELETE" });
      setDeleteCandidate(null);
      if (editingId === category.id) setEditingId("");
      await load();
    } catch (reason) {
      setDeleteError(reason instanceof Error ? reason.message : "Could not delete this category.");
    } finally {
      setBusy(false);
    }
  }

  async function saveCategoryName(category: Category) {
    setBusy(true);
    setError("");
    try {
      await request<Category>(`/categories/${category.id}`, {
        method: "PATCH",
        body: { name: editingName },
      });
      setEditingId("");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not rename this category.");
    } finally {
      setBusy(false);
    }
  }

  const expenses = categories.filter((category) => category.category_type === "expense");
  const incomes = categories.filter((category) => category.category_type === "income");

  function startEdit(category: Category) {
    setEditingId(category.id);
    setEditingName(category.name);
  }

  function renderCategoryRows(items: Category[]) {
    if (items.length === 0) return null;
    return <ul className="divide-y divide-line">{items.map((category) => <li className="flex min-h-14 items-center justify-between gap-2 py-1.5" key={category.id}>
      <div className="flex min-w-0 flex-1 items-center gap-2.5"><CategoryIcon categoryType={category.category_type} name={category.name} />{editingId === category.id ? <input aria-label="Category name" autoFocus className="min-h-9 min-w-0 flex-1 rounded-lg border border-line px-2 text-sm" maxLength={64} onChange={(event) => setEditingName(event.target.value)} value={editingName} /> : <span className="truncate text-sm font-medium">{category.name}</span>}{category.is_archived && <span className="shrink-0 rounded-full bg-cloud px-2 py-1 text-[9px] font-semibold uppercase text-muted">Archived</span>}</div>
      {editingId === category.id ? <div className="flex shrink-0 items-center gap-1"><button className="min-h-9 rounded-lg px-2 text-xs font-semibold text-ink hover:bg-cloud disabled:opacity-50" disabled={busy || !editingName.trim()} onClick={() => void saveCategoryName(category)} type="button">Save</button><button className="min-h-9 rounded-lg px-2 text-xs font-semibold text-muted hover:bg-cloud" onClick={() => setEditingId("")} type="button">Cancel</button></div> : <>
        <div className="hidden shrink-0 items-center gap-1 md:flex"><button aria-label={`Edit ${category.name}`} className="grid size-9 place-items-center rounded-lg border border-line text-muted hover:bg-cloud hover:text-ink disabled:opacity-50" disabled={busy} onClick={() => startEdit(category)} title="Edit category" type="button"><EditIcon /></button><button aria-label={`Delete ${category.name}`} className="grid size-9 place-items-center rounded-lg border border-transparent text-red-700 hover:border-red-100 hover:bg-red-50 disabled:opacity-50" disabled={busy} onClick={() => {setDeleteError(""); setDeleteCandidate(category);}} title="Delete category" type="button"><DeleteIcon /></button></div>
        <details className="relative shrink-0 md:hidden"><summary aria-label={`More actions for ${category.name}`} className="grid size-9 cursor-pointer list-none place-items-center rounded-xl bg-cloud/60 text-muted hover:bg-cloud [&::-webkit-details-marker]:hidden"><MoreIcon /></summary><div className="absolute right-0 top-full z-20 mt-1 w-36 rounded-xl border border-line bg-white p-1 shadow-lg"><button className="flex min-h-9 w-full items-center gap-2 rounded-lg px-2.5 text-left text-xs font-medium hover:bg-cloud" onClick={(event) => {event.currentTarget.closest("details")?.removeAttribute("open"); startEdit(category);}} type="button"><EditIcon /> Edit</button><button className="flex min-h-9 w-full items-center gap-2 rounded-lg px-2.5 text-left text-xs font-medium text-red-700 hover:bg-red-50" onClick={(event) => {event.currentTarget.closest("details")?.removeAttribute("open"); setDeleteError(""); setDeleteCandidate(category);}} type="button"><DeleteIcon /> Delete</button></div></details>
      </>}
    </li>)}</ul>;
  }

  return (
    <>
      <header className="mb-4 flex items-end justify-between gap-4 md:mb-5">
        <div className="min-w-0"><p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted md:text-[11px]">Make sense of it</p><h1 className="mt-1 text-2xl font-semibold tracking-[-0.04em] sm:text-3xl">Categories</h1><p className="mt-1 hidden text-sm leading-6 text-muted md:block">Create labels for income and spending to keep your activity organized.</p><p className="mt-1 text-xs text-muted md:hidden">Labels for income and spending.</p></div>
        <div className="hidden shrink-0 md:block"><PrimaryButton onClick={() => setShowForm((value) => !value)}>{showForm ? "Close" : "+ Add category"}</PrimaryButton></div>
      </header>
      {error && <div className="mb-4"><Feedback message={error} retry={() => void load()} /></div>}
      <div className="mb-4 md:hidden"><PrimaryButton className="w-full" onClick={() => setShowForm((value) => !value)}>{showForm ? "Close form" : "+ Add category"}</PrimaryButton></div>

      {showForm && <form onSubmit={createCategory} className="mb-6 rounded-2xl border border-line bg-white p-4 sm:p-6">
        <div className="mb-5 flex items-start justify-between gap-4"><div><h2 className="font-semibold">Create a category</h2><p className="mt-1 text-sm text-muted">Names are unique within each type, ignoring letter case.</p></div><SecondaryButton onClick={() => setShowForm(false)} type="button">Cancel</SecondaryButton></div>
        <div className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <label className="block text-sm font-medium">Category name<input autoComplete="off" className="mt-2 min-h-12 w-full rounded-xl border border-line bg-white px-3.5 text-base outline-none focus:border-ink" maxLength={64} onChange={(event) => setName(event.target.value)} placeholder="Groceries" required value={name} /></label>
          <label className="block text-sm font-medium">Type<select className="mt-2 min-h-12 w-full rounded-xl border border-line bg-white px-3.5 text-base outline-none focus:border-ink" onChange={(event) => setCategoryType(event.target.value as "income" | "expense")} value={categoryType}><option value="expense">Expense</option><option value="income">Income</option></select></label>
          <PrimaryButton disabled={busy}>{busy ? "Saving…" : "Save category"}</PrimaryButton>
        </div>
      </form>}

      <div className="mb-3 text-[11px] text-muted">{total} {total === 1 ? "category" : "categories"}</div>
      {loading ? <LoadingPanel label="Loading categories" /> : <>
        <div aria-label="Category type" className="mb-3 grid grid-cols-2 rounded-2xl border border-line bg-white p-1 md:hidden">
          {([{ type: "expense", label: "Expenses", count: expenses.length }, { type: "income", label: "Income", count: incomes.length }] as const).map(({ type, label, count }) => <button aria-pressed={activeCategoryType === type} className={`min-h-10 rounded-xl px-3 text-xs font-semibold transition-colors ${activeCategoryType === type ? "bg-ink text-white" : "text-muted hover:bg-cloud"}`} key={type} onClick={() => setActiveCategoryType(type)} type="button">{label} <span className={activeCategoryType === type ? "text-white/65" : "text-muted"}>{count}</span></button>)}
        </div>
        <div className="grid items-start gap-3 md:grid-cols-2">
          {([ ["Expenses", expenses, "expense"], ["Income", incomes, "income"] ] as const).map(([title, items, type]) => (
            <section aria-label={`${title} categories`} className={`${title === (activeCategoryType === "expense" ? "Expenses" : "Income") ? "block" : "hidden"} min-w-0 rounded-2xl border border-line bg-white p-3.5 sm:p-4 md:block`} key={title}>
              <div className="mb-2 flex items-center justify-between"><h2 className="text-sm font-semibold">{title}</h2><span className="rounded-full bg-cloud px-2.5 py-1 text-[10px] font-semibold text-muted">{items.length}</span></div>
              {items.length > 0 ? renderCategoryRows(items) : <div className="rounded-xl border border-dashed border-line bg-cloud/30 px-4 py-5 text-center"><p className="text-xs font-semibold text-ink">No {title.toLowerCase()} categories yet</p><p className="mt-1 text-[10px] leading-4 text-muted">Add one to label {type === "income" ? "money coming in" : "your spending"}.</p><button className="mt-3 min-h-9 rounded-lg bg-ink px-3 text-xs font-semibold text-white hover:bg-ink/90" onClick={() => {setCategoryType(type); setName(""); setShowForm(true);}} type="button">+ Add {type} category</button></div>}
            </section>
          ))}
        </div>
      </>}
      {deleteCandidate && <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 p-0 backdrop-blur-[2px] sm:items-center sm:p-5" onClick={(event) => {if (event.target === event.currentTarget && !busy) setDeleteCandidate(null);}} role="presentation">
        <section aria-labelledby="delete-category-title" aria-modal="true" className="w-full rounded-t-3xl bg-paper p-5 pb-[max(env(safe-area-inset-bottom),1.25rem)] shadow-2xl sm:max-w-md sm:rounded-3xl sm:p-6" role="alertdialog">
          <h2 className="text-lg font-semibold" id="delete-category-title">Delete this category?</h2>
          <p className="mt-2 text-sm leading-6 text-muted">&quot;{deleteCandidate.name}&quot; will be permanently removed. Categories used by transactions cannot be deleted; change or remove those transaction assignments first. This action cannot be undone.</p>
          {deleteError && <div className="mt-4"><Feedback message={deleteError} /></div>}
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><SecondaryButton disabled={busy} onClick={() => setDeleteCandidate(null)}>Cancel</SecondaryButton><button className="min-h-11 rounded-xl bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-60" disabled={busy} onClick={() => void deleteCategory(deleteCandidate)} type="button">{busy ? "Deleting..." : "Delete category"}</button></div>
        </section>
      </div>}
    </>
  );
}
