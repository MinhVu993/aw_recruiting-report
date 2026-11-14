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
  const { login, setIsLoading } = useSession();
  const hasResolvedRef = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (hasResolvedRef.current) return;
    hasResolvedRef.current = true;

    const isDev =
      window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";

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

    const resolveSessionOnce = async () => {
      try {
        const activeToken = localStorage.getItem("session-token");
        const verifiedToken = localStorage.getItem("verified-session-token");
        const isNewSessionToken = Boolean(activeToken && activeToken !== verifiedToken);
        const vueAuth = readPortalVueAuth();

        const savedUserStr =
          localStorage.getItem("user-session") ||
          localStorage.getItem("aw-recruiting-report-session") ||
          localStorage.getItem("recruiting-report-session");

        let savedUser: Record<string, unknown> | null = null;
        if (savedUserStr) {
          try {
            savedUser = JSON.parse(savedUserStr);
          } catch {
            savedUser = null;
          }
        }

        const isTokenMismatchWithSaved = Boolean(
          activeToken && savedUser?.sessionToken && activeToken !== savedUser.sessionToken
        );
        const isDifferentVueUser = Boolean(
          savedUser && isDifferentUserIdentity(vueAuth, savedUser as { empno?: string; username?: string })
        );

        // 1. Cached session already verified for current token & user -> done with 0 API calls
        if (
          !tokenFromUrl &&
          !isNewSessionToken &&
          !isTokenMismatchWithSaved &&
          !isDifferentVueUser &&
          savedUser?.empno
        ) {
          if (!savedUser.dept) {
            const resolvedDept = await syncLocalDept({
              empno: String(savedUser.empno),
              name: String(savedUser.name || ""),
            });
            if (resolvedDept) {
              login({
                ...buildUserSessionFromPayload(savedUser, activeToken || undefined),
                dept: resolvedDept,
              });
            }
          }
          return;
        }

        // 2. Validate SSO session-token ONCE via /api/auth/session
        if (activeToken) {
          const sessionRes = await fetch("/api/auth/session", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              session_token: activeToken,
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
                  alert("Access Denied\n拒绝访问\nBạn không có quyền truy cập ứng dụng này.");
                  window.location.href =
                    process.env.NEXT_PUBLIC_PORTAL_URL || "http://gmo021.cansportsvg.com";
                  return;
                }
              }

              localStorage.setItem("verified-session-token", activeToken);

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
                activeToken
              );
              login(finalUser);
              return;
            }
          }

          // Clear invalid/expired token so subsequent renders/reloads don't retry it forever
          localStorage.removeItem("session-token");
          localStorage.removeItem("verified-session-token");
        }

        // 3. Fallback: vg-touch-panel-auth / vue-session-key (Portal SSO localStorage / Extension)
        if (vueAuth && (vueAuth.empno || vueAuth.username)) {
          const baseUser = buildUserSessionFromPayload(vueAuth, activeToken || undefined);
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
      } finally {
        setIsLoading(false);
      }
    };

    resolveSessionOnce();
    // Intentionally run strictly once on mount so navigating or updating user never re-triggers /api/auth/session
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
};

export default AuthComp;
