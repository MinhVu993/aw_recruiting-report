export type AppRole = "admin" | "review" | "user";

const APP_ROLE_NAMES = ["aw-recruiting-report", "recruiting-report"] as const;

/**
 * Normalize role string from GMO Portal SSO into a strict AppRole.
 */
export function normalizeRole(role?: string | null): AppRole {
  if (!role) return "user";
  const lower = String(role).trim().toLowerCase();
  if (lower === "admin" || lower === "hr" || lower === "administrator") {
    return "admin";
  }
  if (lower === "review" || lower === "reviewer") {
    return "review";
  }
  return "user";
}

/**
 * Extract the role for this app from Portal `app_roles` / `limit_role` payloads.
 */
export function parseAppRole(appRoles: unknown, fallbackRole?: unknown): AppRole {
  let roleValue: unknown = null;

  if (typeof appRoles === "string") {
    const trimmed = appRoles.trim();
    if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
      try {
        return parseAppRole(JSON.parse(trimmed), fallbackRole);
      } catch {
        roleValue = appRoles;
      }
    } else {
      roleValue = appRoles;
    }
  } else if (Array.isArray(appRoles)) {
    const matched = appRoles.find(
      (item): item is { app?: string; role?: unknown } =>
        Boolean(item && typeof item === "object" && APP_ROLE_NAMES.includes(item.app as (typeof APP_ROLE_NAMES)[number]))
    );
    roleValue = matched ? matched.role : null;
  } else if (appRoles && typeof appRoles === "object") {
    const obj = appRoles as Record<string, unknown>;
    roleValue =
      obj["aw-recruiting-report"] ??
      obj["recruiting-report"] ??
      obj.role ??
      null;
  }

  if (roleValue == null && fallbackRole != null) {
    roleValue = fallbackRole;
  }

  return normalizeRole(roleValue != null ? String(roleValue) : null);
}

/**
 * Route access rules for aw-recruiting-report:
 * - admin: full access
 * - review / user: restricted from /deptcontrol and /intern
 */
export function isPathAllowed(role: AppRole, pathname: string): boolean {
  const cleanPath = pathname.split("?")[0].replace(/\/+$/, "") || "/";

  if (role === "admin") {
    return true;
  }

  if (
    cleanPath === "/deptcontrol" ||
    cleanPath.startsWith("/deptcontrol/") ||
    cleanPath === "/intern" ||
    cleanPath.startsWith("/intern/")
  ) {
    return false;
  }

  return true;
}

export function getDefaultRedirectForRole(_role: AppRole): string {
  return "/candidates";
}

