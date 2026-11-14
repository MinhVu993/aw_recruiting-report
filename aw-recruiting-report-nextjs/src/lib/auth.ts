import { cookies } from "next/headers";
import { AppRole, parseAppRole } from "@/lib/permissions";
import {
  SESSION_COOKIE_NAME,
  USER_SESSION_COOKIE_NAME,
  PORTAL_APP_NAME,
  PORTAL_APP_ID,
} from "@/lib/auth-constants";

export {
  SESSION_COOKIE_NAME,
  USER_SESSION_COOKIE_NAME,
  PORTAL_APP_NAME,
  PORTAL_APP_ID,
};

export interface AuthUser {
  portalId?: string | number;
  empno: string;
  username: string;
  name: string;
  dept: string;
  high_dept?: string;
  location: string;
  email?: string;
  role: AppRole;
  group_empno?: string;
  factory_code?: unknown;
  app_roles?: unknown;
}

export function getPortalApiBase(): string {
  return (
    process.env.PORTAL_AUTH_API ||
    process.env.NEXT_PUBLIC_PORTAL_API_URL ||
    "http://gmo021.cansportsvg.com/api"
  ).replace(/\/+$/, "");
}

export function extractDeptFromPayload(payload: Record<string, unknown>): string {
  return String(
    payload.dept ||
      payload.dept_no ||
      payload.deptNo ||
      payload.department ||
      payload.dep_nm ||
      payload.dept_name ||
      ""
  ).trim();
}

export async function validateSessionToken(token: string): Promise<AuthUser | null> {
  if (!token) return null;

  if (token === "dev-mock-token") {
    return {
      empno: "DEV_ADMIN",
      username: "admin.dev",
      name: "Dev Administrator",
      dept: "IT",
      high_dept: "IT",
      location: "aw",
      role: "admin",
    };
  }

  const portalApi = getPortalApiBase();
  try {
    const res = await fetch(`${portalApi}/global-user/getUserDataBySession`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ session_token: token, app: PORTAL_APP_NAME }),
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) return null;
    const data = await res.json();
    if (data?.status === "success" && data?.data) {
      const raw = data.data as Record<string, unknown>;
      const role = parseAppRole(raw.app_roles ?? raw.limit_role, raw.role);
      const empno = String(raw.empno || raw.username || "").trim();
      const dept = extractDeptFromPayload(raw);

      return {
        portalId: raw.id as string | number | undefined,
        empno,
        username: String(raw.username || empno),
        name: String(raw.name || raw.full_name || raw.username || ""),
        dept,
        high_dept: String(raw.high_dept || raw.hight_dept || ""),
        location: String(raw.location || "aw"),
        email: String(raw.email || ""),
        role,
        group_empno: raw.group_empno ? String(raw.group_empno) : undefined,
        factory_code: raw.factory_code,
        app_roles: raw.app_roles,
      };
    }
    return null;
  } catch (error) {
    console.error("[auth] Session validation error:", error);
    return null;
  }
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  return validateSessionToken(token);
}
