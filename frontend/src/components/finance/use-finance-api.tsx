"use client";

import { useCallback } from "react";

import { financeDownload, financeRequest } from "@/lib/api/finance";
import { ApiError } from "@/lib/api/client";
import { useAuth } from "@/providers/auth-provider";

type Options = Omit<Parameters<typeof financeRequest>[1], "token" | "onTokenRefresh">;

export function useFinanceApi() {
  const { accessToken, clearAccessToken, setAccessToken } = useAuth();
  return useCallback(
    async function request<T>(path: string, options: Options = {}) {
      if (!accessToken) throw new Error("Your session has expired. Please sign in again.");
      try {
        return await financeRequest<T>(path, {
          ...options,
          token: accessToken,
          onTokenRefresh: setAccessToken,
        });
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) clearAccessToken();
        throw error;
      }
    },
    [accessToken, clearAccessToken, setAccessToken],
  );
}

export function useFinanceDownload() {
  const { accessToken, clearAccessToken, setAccessToken } = useAuth();
  return useCallback(
    async function download(path: string, options: { signal?: AbortSignal } = {}) {
      if (!accessToken) throw new Error("Your session has expired. Please sign in again.");
      try {
        const file = await financeDownload(path, {
          ...options,
          token: accessToken,
          onTokenRefresh: setAccessToken,
        });
        const url = URL.createObjectURL(file.blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = file.filename;
        document.body.append(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) clearAccessToken();
        throw error;
      }
    },
    [accessToken, clearAccessToken, setAccessToken],
  );
}

export function LoadingPanel({ label = "Loading your finances" }: { label?: string }) {
  return (
    <section aria-busy="true" aria-label={label} className="rounded-2xl border border-line bg-white p-4 shadow-[0_2px_12px_rgba(17,18,20,0.025)] sm:p-5">
      <div className="mb-4 flex items-center gap-2.5">
        <span aria-hidden="true" className="size-4 animate-spin rounded-full border-2 border-line border-t-ink motion-reduce:animate-none" />
        <span role="status" className="text-xs font-medium text-muted">{label}…</span>
      </div>
      <div className="space-y-3" aria-hidden="true">
        {[0, 1, 2].map((row) => <div className="flex items-center gap-3 rounded-xl bg-paper p-3" key={row}>
          <span className="size-9 shrink-0 animate-pulse rounded-xl bg-cloud motion-reduce:animate-none" />
          <span className="min-w-0 flex-1 space-y-2">
            <span className={`block h-3 animate-pulse rounded-full bg-cloud motion-reduce:animate-none ${row === 1 ? "w-2/5" : "w-1/3"}`} />
            <span className="block h-2.5 w-1/2 animate-pulse rounded-full bg-cloud/80 motion-reduce:animate-none" />
          </span>
          <span className="h-3 w-14 animate-pulse rounded-full bg-cloud motion-reduce:animate-none" />
        </div>)}
      </div>
    </section>
  );
}
