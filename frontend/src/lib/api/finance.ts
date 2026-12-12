import { ApiError } from "@/lib/api/client";

export type Page<T> = { items: T[]; total: number; limit: number; offset: number };
export type Account = {
  id: string;
  name: string;
  account_type: "checking" | "savings" | "cash" | "credit_card" | "investment" | "loan" | "other";
  currency: string;
  opening_balance: string;
  current_balance: string;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
};
export type Category = {
  id: string;
  name: string;
  category_type: "income" | "expense";
  is_archived: boolean;
  created_at: string;
  updated_at: string;
};
export type Transaction = {
  id: string;
  transaction_type: "income" | "expense" | "transfer";
  account_id: string;
  to_account_id: string | null;
  category_id: string | null;
  amount: string;
  currency: string;
  transaction_date: string;
  description: string | null;
  created_at: string;
  updated_at: string;
};
export type AnalyticsOverview = {
  currency: string;
  months: number;
  start_date: string;
  end_date: string;
  income_total: string;
  expense_total: string;
  net_total: string;
  transaction_count: number;
  monthly_cash_flow: { year: number; month: number; income: string; expenses: string; net: string }[];
  expenses_by_category: { name: string; amount: string; share_percent: string }[];
};

type RequestOptions = {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  token: string;
  onTokenRefresh: (token: string) => void;
  idempotencyKey?: string;
  signal?: AbortSignal;
};

let refreshInFlight: Promise<string | null> | null = null;

async function readError(response: Response): Promise<ApiError> {
  const result: unknown = await response.json().catch(() => null);
  const detail =
    typeof result === "object" && result !== null && "detail" in result
      ? result.detail
      : undefined;
  const message = Array.isArray(detail)
    ? detail
        .map((item) =>
          typeof item === "object" && item !== null && "msg" in item
            ? String(item.msg)
            : "Invalid request",
        )
        .join(". ")
    : typeof detail === "string"
      ? detail
      : "We couldn’t complete that request. Please try again.";
  return new ApiError(message, response.status);
}

function refreshToken(): Promise<string | null> {
  if (!refreshInFlight) {
    refreshInFlight = fetch("/api/v1/auth/refresh", {
      method: "POST",
      credentials: "include",
    })
      .then(async (response) => {
        if (!response.ok) return null;
        const result: { access_token: string } = await response.json();
        return result.access_token;
      })
      .catch(() => null)
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
}

export async function financeRequest<T>(path: string, options: RequestOptions): Promise<T> {
  const method = options.method ?? "GET";
  const send = (token: string) => {
    const headers = new Headers({ Authorization: `Bearer ${token}` });
    if (options.body !== undefined) headers.set("Content-Type", "application/json");
    if (options.idempotencyKey) headers.set("Idempotency-Key", options.idempotencyKey);
    return fetch(`/api/v1${path}`, {
      method,
      headers,
      credentials: "include",
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal,
    });
  };

  let response = await send(options.token);
  if (response.status === 401) {
    const newToken = await refreshToken();
    if (newToken) {
      options.onTokenRefresh(newToken);
      response = await send(newToken);
    }
  }
  if (!response.ok) throw await readError(response);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export async function financeDownload(
  path: string,
  options: Pick<RequestOptions, "token" | "onTokenRefresh" | "signal">,
): Promise<{ blob: Blob; filename: string }> {
  const send = (token: string) => fetch(`/api/v1${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    credentials: "include",
    signal: options.signal,
  });

  let response = await send(options.token);
  if (response.status === 401) {
    const newToken = await refreshToken();
    if (newToken) {
      options.onTokenRefresh(newToken);
      response = await send(newToken);
    }
  }
  if (!response.ok) throw await readError(response);

  const disposition = response.headers.get("Content-Disposition") ?? "";
  const filename = disposition.match(/filename="?([^";]+)"?/i)?.[1] ?? "pennywise-export";
  return { blob: await response.blob(), filename };
}

export function formatMoney(amount: string | number, currency: string): string {
  const value = typeof amount === "number" ? amount : Number(amount);
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(Number.isFinite(value) ? value : 0);
  } catch {
    return `${currency} ${Number.isFinite(value) ? value.toFixed(2) : "0.00"}`;
  }
}

export function formatAccountType(type: Account["account_type"]): string {
  const labels: Record<Account["account_type"], string> = {
    checking: "Bank account (current/checking)",
    savings: "Savings account",
    cash: "Cash or wallet",
    credit_card: "Credit card",
    investment: "Investment (existing account)",
    loan: "Loan (existing account)",
    other: "Other",
  };
  return labels[type];
}

export function formatFinanceDate(value: string): string {
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(
    new Date(year, month - 1, day, 12),
  );
}

export function newIdempotencyKey(): string {
  const cryptoApi = globalThis.crypto;
  if (typeof cryptoApi.randomUUID === "function") return cryptoApi.randomUUID();

  // randomUUID is unavailable on some HTTP LAN origins. getRandomValues works
  // there, so preserve UUID v4 semantics for request idempotency keys.
  const bytes = cryptoApi.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
