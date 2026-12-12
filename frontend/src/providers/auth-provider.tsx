"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { apiBaseUrl } from "@/lib/api/client";

type AuthContextValue = {
  accessToken: string | null;
  isReady: boolean;
  setAccessToken: (token: string) => void;
  clearAccessToken: () => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);
let refreshInFlight: Promise<string | null> | null = null;

function refreshAccessToken(): Promise<string | null> {
  if (!refreshInFlight) {
    refreshInFlight = fetch(`${apiBaseUrl}/auth/refresh`, {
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

export function AuthProvider({ children }: { children: ReactNode }) {
  const [accessToken, setAccessTokenState] = useState<string | null>(null);
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    let active = true;
    void refreshAccessToken().then((token) => {
      if (!active) return;
      if (token) setAccessTokenState(token);
      setIsReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  const value = useMemo(
    () => ({
      accessToken,
      isReady,
      setAccessToken: setAccessTokenState,
      clearAccessToken: () => setAccessTokenState(null),
    }),
    [accessToken, isReady],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}
