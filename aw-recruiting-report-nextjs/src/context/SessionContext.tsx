"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { AppRole } from "@/lib/permissions";
import {
  buildUserSessionFromPayload,
  clearPersistedUserSession,
  isDifferentUserIdentity,
  persistUserSession,
  readPortalVueAuth,
  type UserSession,
} from "@/lib/session-storage";

export type { AppRole, UserSession };

interface SessionContextType {
  user: UserSession;
  selectedFactory: string;
  setSelectedFactory: (factory: string) => void;
  isLoading: boolean;
  setIsLoading: (loading: boolean) => void;
  login: (userData: Partial<UserSession>) => void;
  logout: () => void;
  updateUser: (updater: (prev: UserSession) => UserSession) => void;
  setLocale: (locale: string) => void;
  currentLocale: string;
  theme: "dark" | "light";
  toggleTheme: () => void;
  setTheme: (theme: "dark" | "light") => void;
  isAdmin: boolean;
  isReviewer: boolean;
  isUserOnly: boolean;
}

const defaultUser: UserSession = {
  empno: "",
  name: "",
  dept: "",
  factory: "aw",
  allowedFactories: ["aw"],
  role: "user",
};

const SessionContext = createContext<SessionContextType>({
  user: defaultUser,
  selectedFactory: "aw",
  setSelectedFactory: () => {},
  isLoading: true,
  setIsLoading: () => {},
  login: () => {},
  logout: () => {},
  updateUser: () => {},
  setLocale: () => {},
  currentLocale: "vi",
  theme: "light",
  toggleTheme: () => {},
  setTheme: () => {},
  isAdmin: false,
  isReviewer: false,
  isUserOnly: true,
});

export const SessionProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserSession>(defaultUser);
  const [selectedFactory, setSelectedFactory] = useState<string>("aw");
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [currentLocale, setCurrentLocale] = useState<string>("vi");
  const [theme, setThemeState] = useState<"dark" | "light">("light");

  const applyTheme = useCallback((t: "dark" | "light" = "light") => {
    setThemeState(t);
    if (typeof window !== "undefined") {
      localStorage.setItem("theme", t);
      const root = document.documentElement;
      root.style.colorScheme = t;
      if (t === "dark") {
        root.classList.remove("light");
        root.classList.add("dark");
      } else {
        root.classList.remove("dark");
        root.classList.add("light");
      }
    }
  }, []);

  const toggleTheme = useCallback(() => {
    applyTheme(theme === "dark" ? "light" : "dark");
  }, [applyTheme, theme]);

  const login = useCallback((userData: Partial<UserSession>) => {
    const currentToken =
      typeof window !== "undefined" ? localStorage.getItem("session-token") || undefined : undefined;
    const finalUser = buildUserSessionFromPayload(
      userData as Record<string, unknown>,
      userData.sessionToken || userData.token || currentToken
    );

    setUser(finalUser);
    setSelectedFactory("aw");
    persistUserSession(finalUser);
  }, []);

  const logout = useCallback(() => {
    setUser(defaultUser);
    clearPersistedUserSession();
  }, []);

  const updateUser = useCallback((updater: (prev: UserSession) => UserSession) => {
    setUser((prev) => {
      const next = updater(prev);
      if (next.empno) {
        persistUserSession(next);
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    // 1. Restore UI theme & locale immediately
    const savedTheme = localStorage.getItem("theme");
    applyTheme(savedTheme === "dark" ? "dark" : "light");

    const savedLocale = localStorage.getItem("app-locale");
    if (savedLocale === "vi" || savedLocale === "en" || savedLocale === "cn") {
      setCurrentLocale(savedLocale);
    }

    localStorage.setItem("selected-factory", "aw");
    setSelectedFactory("aw");

    // 2. Capture any URL session token early so invalidation check detects new SSO logins
    const urlParams = new URLSearchParams(window.location.search);
    const urlToken =
      urlParams.get("sessionToken") ||
      urlParams.get("token") ||
      urlParams.get("session_token") ||
      urlParams.get("session-token");

    if (urlToken) {
      localStorage.setItem("session-token", urlToken);
    }

    const activeToken = localStorage.getItem("session-token");
    const verifiedToken = localStorage.getItem("verified-session-token");
    const isNewSessionToken = Boolean(activeToken && activeToken !== verifiedToken);
    const vueAuthUser = readPortalVueAuth();

    // 3. Read cached user-session (or legacy aw-recruiting-report-session) and invalidate if token/user changed
    let hydratedUser: UserSession | null = null;
    const savedUser =
      localStorage.getItem("user-session") ||
      localStorage.getItem("aw-recruiting-report-session") ||
      localStorage.getItem("recruiting-report-session");

    if (savedUser) {
      try {
        const parsed = JSON.parse(savedUser);
        const cachedToken = parsed?.sessionToken || parsed?.token;
        const tokenChanged = Boolean(activeToken && cachedToken && activeToken !== cachedToken);
        const userSwitched = isDifferentUserIdentity(vueAuthUser, parsed);

        if (tokenChanged || userSwitched || urlToken) {
          localStorage.removeItem("user-session");
          localStorage.removeItem("verified-session-token");
          localStorage.removeItem("aw-recruiting-report-session");
          localStorage.removeItem("recruiting-report-session");
        } else if (parsed && parsed.empno) {
          hydratedUser = buildUserSessionFromPayload(
            parsed as Record<string, unknown>,
            activeToken || cachedToken
          );
        }
      } catch {
        hydratedUser = null;
      }
    }

    // 4. Fallback to vg-touch-panel-auth / vue-session-key when no URL token requires API verification
    if (!hydratedUser && !urlToken && !isNewSessionToken && vueAuthUser && (vueAuthUser.empno || vueAuthUser.username)) {
      hydratedUser = buildUserSessionFromPayload(vueAuthUser, activeToken || undefined);
    }

    if (hydratedUser) {
      setUser(hydratedUser);
      persistUserSession(hydratedUser);
      setIsLoading(false);
    }
    // Otherwise keep isLoading = true until AuthComp finishes token verification / dev bypass / portal redirect.
  }, [applyTheme]);

  const handleSetFactory = (_factory: string) => {
    setSelectedFactory("aw");
    if (typeof window !== "undefined") {
      localStorage.setItem("selected-factory", "aw");
    }
  };

  const handleSetLocale = (locale: string) => {
    setCurrentLocale(locale);
    if (typeof window !== "undefined") {
      localStorage.setItem("app-locale", locale);
    }
  };

  const isAdmin = user.role === "admin";
  const isReviewer = user.role === "review";
  const isUserOnly = user.role === "user";

  return (
    <SessionContext.Provider
      value={{
        user,
        selectedFactory,
        setSelectedFactory: handleSetFactory,
        isLoading,
        setIsLoading,
        login,
        logout,
        updateUser,
        setLocale: handleSetLocale,
        currentLocale,
        theme,
        toggleTheme,
        setTheme: applyTheme,
        isAdmin,
        isReviewer,
        isUserOnly,
      }}
    >
      {children}
    </SessionContext.Provider>
  );
};

export const useSession = () => useContext(SessionContext);
