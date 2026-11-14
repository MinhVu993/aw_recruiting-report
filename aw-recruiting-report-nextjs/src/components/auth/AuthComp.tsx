"use client";

import { useEffect, useRef } from "react";
import { useSession } from "@/context/SessionContext";
import {
  buildUserSessionFromPayload,
  isDifferentUserIdentity,
  readPortalVueAuth,
} from "@/lib/session-storage";
import { PORTAL_APP_ID, PORTAL_APP_NAME } from "@/lib/auth-constants";

interface AuthCompProps {
  app?: string;
  appId?: number;
  navigatePortal?: boolean;
}

const DISABLE_AUTH_SESSION = false;

export const AuthComp = ({
  app = PORTAL_APP_NAME,
  appId = PORTAL_APP_ID,
  navigatePortal = true,
}: AuthCompProps) => {
  const { user, login, setIsLoading } = useSession();
  const verifyingRef = useRef(false);

  const isDev =
    typeof window !== "undefined" &&
    (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");

  const toPortal = () => {
    if (DISABLE_AUTH_SESSION || isDev || !navigatePortal) {
      return;
    }

    const portalUrl = process.env.NEXT_PUBLIC_PORTAL_URL || "http://gmo021.cansportsvg.com";
    if (window.location.search !== "") {
      window.location.href = `${portalUrl}/?target=${btoa(window.location.href)}`;
    } else {
      window.location.href = portalUrl;
    }
  };

  useEffect(() => {
    if (typeof window === "undefined") return;

    const urlParams = new URLSearchParams(window.location.search);
    const tokenFromUrl =
      urlParams.get("sessionToken") ||
      urlParams.get("token") ||
      urlParams.get("session_token") ||
      urlParams.get("session-token");

    if (tokenFromUrl) {
      localStorage.setItem("session-token", tokenFromUrl);
      urlParams.delete("sessionToken");
      urlParams.delete("token");
      urlParams.delete("session_token");
      urlParams.delete("session-token");
      const cleanUrl =
        window.location.pathname + (urlParams.toString() ? `?${urlParams.toString()}` : "");
      window.history.replaceState({}, "", cleanUrl);
    }

    const activeToken = localStorage.getItem("session-token");
    const verifiedToken = localStorage.getItem("verified-session-token");
    const isNewSessionToken = Boolean(activeToken && activeToken !== verifiedToken);
    const isTokenMismatchWithUser = Boolean(
      activeToken && user.sessionToken && activeToken !== user.sessionToken
    );
    const vueAuth = readPortalVueAuth();
    const isDifferentVueUser = isDifferentUserIdentity(vueAuth, user);

    // If user is already hydrated and matches current token/extension account, no re-verification needed
    if (user.empno && !isNewSessionToken && !isDifferentVueUser && !isTokenMismatchWithUser) {
      setIsLoading(false);
      return;
    }

    if (verifyingRef.current) return;
    verifyingRef.current = true;

    const syncLocalDept = async (payload: {
      empno: string;
      name?: string;
      dept?: string;
      email?: string;
    }): Promise<string> => {
      try {
        const res = await fetch("/api/auth/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (res.ok) {
          const syncData = await res.json();
          if (syncData?.success && syncData.dept) {
            return String(syncData.dept);
          }
        }
      } catch (err) {
        console.warn("[AuthComp] Local /api/auth/sync failed:", err);
      }
      return payload.dept || "";
    };

    const resolveSession = async () => {
      try {
        // 1. Use local cached session if no new token or account change occurred
        if (!tokenFromUrl && !isNewSessionToken && !isDifferentVueUser && !isTokenMismatchWithUser) {
          const savedUserStr =
            localStorage.getItem("user-session") ||
            localStorage.getItem("aw-recruiting-report-session") ||
            localStorage.getItem("recruiting-report-session");
          if (savedUserStr) {
            try {
              const saved = JSON.parse(savedUserStr);
              if (saved && saved.empno) {
                const resolvedDept = saved.dept
                  ? saved.dept
                  : await syncLocalDept({ empno: saved.empno, name: saved.name });
                login({ ...saved, dept: resolvedDept });
                return;
              }
            } catch {
              // Continue to next source
            }
          }
        }

        // 2. Validate active SSO session-token via server-side bridge (/api/auth/session)
        const sessionToken = localStorage.getItem("session-token");
        if (sessionToken) {
          const sessionRes = await fetch("/api/auth/session", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              session_token: sessionToken,
              app,
              app_id: appId,
            }),
          });

          if (sessionRes.ok) {
            const result = await sessionRes.json();
            if (result?.status === "success" && result?.data) {
              if (result.accessAllowed === false) {
                if (isDev) {
                  console.warn(
                    `[AuthComp] Dev mode: User ${result.data.empno} does not have app_id=${appId}, bypassing access check.`
                  );
                } else {
                  alert(
                    "Access Denied\n拒绝访问\nBạn không có quyền truy cập ứng dụng này."
                  );
                  window.location.href =
                    process.env.NEXT_PUBLIC_PORTAL_URL || "http://gmo021.cansportsvg.com";
                  return;
                }
              }

              localStorage.setItem("verified-session-token", sessionToken);

              const rawData = result.data as Record<string, unknown>;
              const empno = String(rawData.empno || rawData.username || "").trim();
              const syncedDept = rawData.dept
                ? String(rawData.dept)
                : await syncLocalDept({
                    empno,
                    name: String(rawData.name || ""),
                    email: String(rawData.email || ""),
                  });

              const finalUser = buildUserSessionFromPayload(
                { ...rawData, dept: syncedDept },
                sessionToken
              );
              login(finalUser);
              return;
            }
          }
        }

        // 3. Fallback: vg-touch-panel-auth / vue-session-key (Portal SSO localStorage / Extension)
        const fallbackVueAuth = readPortalVueAuth();
        if (fallbackVueAuth && (fallbackVueAuth.empno || fallbackVueAuth.username)) {
          if (sessionToken) {
            localStorage.setItem("verified-session-token", sessionToken);
          }
          const baseUser = buildUserSessionFromPayload(
            fallbackVueAuth,
            sessionToken || undefined
          );
          if (!baseUser.dept && baseUser.empno) {
            baseUser.dept = await syncLocalDept({
              empno: baseUser.empno,
              name: baseUser.name,
              email: baseUser.email,
            });
            baseUser.dept_no = baseUser.dept;
          }
          login(baseUser);
          return;
        }

        // 4. Dev bypass when running locally without SSO session, otherwise redirect to Portal
        if (isDev) {
          login({
            empno: "DEV_ADMIN",
            name: "Dev Administrator",
            username: "admin.dev",
            dept: "IT",
            high_dept: "IT",
            location: "aw",
            factory: "aw",
            allowedFactories: ["aw"],
            role: "admin",
            sessionToken: "dev-mock-token",
          });
        } else if (!DISABLE_AUTH_SESSION && navigatePortal) {
          console.log("[AuthComp] No valid session found, redirecting to Portal...");
          toPortal();
        }
      } catch (err) {
        console.error("[AuthComp] Error resolving session:", err);
        if (isDev) {
          login({
            empno: "DEV_ADMIN",
            name: "Dev Administrator",
            username: "admin.dev",
            dept: "IT",
            factory: "aw",
            allowedFactories: ["aw"],
            role: "admin",
          });
        }
      } finally {
        verifyingRef.current = false;
        setIsLoading(false);
      }
    };

    resolveSession();
  }, [user, login, setIsLoading, app, appId, isDev, navigatePortal]);

  return null;
};

export default AuthComp;

