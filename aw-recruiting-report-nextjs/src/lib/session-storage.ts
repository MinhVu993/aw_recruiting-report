import { AppRole, parseAppRole } from "@/lib/permissions";
import {
  SESSION_COOKIE_NAME,
  USER_SESSION_COOKIE_NAME,
} from "@/lib/auth-constants";

export const SESSION_COOKIE_KEY = SESSION_COOKIE_NAME;
export const USER_SESSION_COOKIE_KEY = USER_SESSION_COOKIE_NAME;

export interface UserSession {
  id?: string;
  portalId?: string | number;
  empno: string;
  name: string;
  full_name?: string;
  username?: string;
  dept: string;
  dept_no?: string;
  high_dept?: string;
  hight_dept?: string;
  location?: string;
  email?: string;
  factory: string;
  factory_code?: unknown;
  allowedFactories: string[];
  role: AppRole;
  group_empno?: string;
  token?: string;
  sessionToken?: string;
  userCompanies?: string[];
}

export function setClientCookie(name: string, value: string, days = 7) {
  if (typeof document === "undefined") return;
  const maxAge = days * 24 * 60 * 60;
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${maxAge}; SameSite=Lax`;
}

export function removeClientCookie(name: string) {
  if (typeof document === "undefined") return;
  document.cookie = `${name}=; path=/; max-age=0; SameSite=Lax`;
}

/**
 * Read Portal SSO / extension cached user from `vg-touch-panel-auth` or `vue-session-key`.
 */
export function readPortalVueAuth(): Record<string, unknown> | null {
  if (typeof window === "undefined") return null;

  const touchPanelAuthStr = localStorage.getItem("vg-touch-panel-auth");
  if (touchPanelAuthStr) {
    try {
      const parsed = JSON.parse(touchPanelAuthStr);
      if (parsed && typeof parsed === "object") {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Ignore malformed JSON
    }
  }

  const rawVueSession =
    localStorage.getItem("vue-session-key") ||
    sessionStorage.getItem("vue-session-key");
  if (rawVueSession) {
    try {
      const vueData = JSON.parse(rawVueSession);
      if (vueData && typeof vueData === "object") {
        const candidate =
          vueData["vg-touch-panel-auth"] ||
          vueData["aw-recruiting-report"] ||
          vueData["recruiting-report"] ||
          vueData;
        if (candidate && typeof candidate === "object" && (candidate.empno || candidate.username)) {
          return candidate as Record<string, unknown>;
        }
      }
    } catch {
      // Ignore malformed JSON
    }
  }

  return null;
}

export function isDifferentUserIdentity(
  candidate: Record<string, unknown> | null,
  current: Partial<UserSession> | null
): boolean {
  if (!candidate || !current) return false;
  const cEmp = String(candidate.empno || "").trim().toLowerCase();
  const uEmp = String(current.empno || "").trim().toLowerCase();
  if (cEmp && uEmp) {
    return cEmp !== uEmp;
  }

  const cUsr = String(candidate.username || "").trim().toLowerCase();
  const uUsr = String(current.username || "").trim().toLowerCase();
  return Boolean(cUsr && uUsr && cUsr !== uUsr);
}

export function buildUserSessionFromPayload(
  raw: Record<string, unknown>,
  token?: string
): UserSession {
  const empno = String(raw.empno || raw.username || "").trim();
  const name = String(raw.name || raw.full_name || raw.username || empno).trim();
  const dept = String(
    raw.dept ||
      raw.dept_no ||
      raw.deptNo ||
      raw.department ||
      raw.dep_nm ||
      raw.dept_name ||
      ""
  ).trim();
  const highDept = String(raw.high_dept || raw.hight_dept || "").trim();
  const role = parseAppRole(raw.app_roles ?? raw.limit_role, raw.role);

  return {
    id: raw.id ? String(raw.id) : empno || "1",
    portalId: (raw.portalId ?? raw.id) as string | number | undefined,
    empno,
    name,
    full_name: String(raw.full_name || name),
    username: String(raw.username || empno),
    dept,
    dept_no: dept,
    high_dept: highDept,
    hight_dept: highDept,
    location: String(raw.location || "aw"),
    email: String(raw.email || ""),
    factory: "aw",
    factory_code: raw.factory_code,
    allowedFactories: ["aw"],
    role,
    group_empno: raw.group_empno ? String(raw.group_empno) : undefined,
    token,
    sessionToken: token || (raw.sessionToken ? String(raw.sessionToken) : undefined),
    userCompanies: Array.isArray(raw.userCompanies)
      ? (raw.userCompanies as string[])
      : undefined,
  };
}

export function syncVueSessionStorage(user: UserSession) {
  if (typeof window === "undefined") return;
  try {
    const vueSessionData = {
      "session-id": `sess:${Date.now()}`,
      "vg-touch-panel-auth": {
        id: user.portalId ? Number(user.portalId) || 357 : 357,
        username: user.username || user.empno,
        dept: user.dept || user.dept_no || "",
        high_dept: user.high_dept || user.hight_dept || "",
        empno: user.empno,
        name: user.name || "",
        full_name: user.full_name || user.name || "",
        email: user.email || "",
        location: user.location || "aw",
        limit_role: JSON.stringify([{ app: "aw-recruiting-report", role: user.role }]),
      },
      "aw-recruiting-report": {
        username: user.username || user.empno,
        dept: user.dept || "",
        empno: user.empno,
        name: user.name || "",
        location: user.location || "aw",
        app_roles: [{ app: "aw-recruiting-report", role: user.role }],
      },
    };
    localStorage.setItem("vue-session-key", JSON.stringify(vueSessionData));
  } catch {
    // Ignore storage quota errors
  }
}

export function persistUserSession(user: UserSession) {
  if (typeof window === "undefined") return;

  const serialized = JSON.stringify(user);
  localStorage.setItem("user-session", serialized);

  // Sync legacy keys for backward compatibility
  const legacyPayload = JSON.stringify({
    ...user,
    app_roles: user.role,
  });
  localStorage.setItem("aw-recruiting-report-session", legacyPayload);
  localStorage.setItem("recruiting-report-session", legacyPayload);

  // Sync cookies for server middleware / SSR checks
  setClientCookie(USER_SESSION_COOKIE_KEY, serialized, 7);
  const activeToken = user.sessionToken || user.token;
  if (activeToken) {
    setClientCookie(SESSION_COOKIE_KEY, activeToken, 7);
  }

  syncVueSessionStorage(user);
}

export function clearPersistedUserSession() {
  if (typeof window === "undefined") return;

  localStorage.removeItem("user-session");
  localStorage.removeItem("session-token");
  localStorage.removeItem("vue-session-key");
  localStorage.removeItem("verified-session-token");
  localStorage.removeItem("aw-recruiting-report-session");
  localStorage.removeItem("recruiting-report-session");

  removeClientCookie(USER_SESSION_COOKIE_KEY);
  removeClientCookie("session-token");
  removeClientCookie(SESSION_COOKIE_KEY);
}
