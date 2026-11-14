import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  getPortalApiBase,
  PORTAL_APP_ID,
  PORTAL_APP_NAME,
  SESSION_COOKIE_NAME,
  validateSessionToken,
} from "@/lib/auth";
import { parseAppRole } from "@/lib/permissions";

const IFM_MANAGER_API =
  process.env.IFM_MANAGER_API_URL ||
  "http://gmo021.cansportsvg.com:10003/api/ifm-tracking/managers/query";

function buildIfmQueryParam(raw: {
  syno_username?: string;
  syno_user?: string;
  username?: string;
  group_empno?: string;
  empno?: string;
}): string {
  const synoUser = raw.syno_username || raw.syno_user || raw.username || "";
  const isEmpnoFormat = (val: string) => /^[A-Z0-9]+$/i.test(val) && !val.includes(".");

  if (synoUser && synoUser.includes(".")) {
    return `ad=${encodeURIComponent(synoUser)}`;
  }
  if (raw.group_empno) {
    return `group_empno=${encodeURIComponent(raw.group_empno)}`;
  }
  if (raw.empno) {
    return `group_empno=${encodeURIComponent(raw.empno)}`;
  }
  if (synoUser) {
    return isEmpnoFormat(synoUser)
      ? `group_empno=${encodeURIComponent(synoUser)}`
      : `ad=${encodeURIComponent(synoUser)}`;
  }
  return "";
}

async function fetchIfmManager(queryParam: string, location?: string) {
  if (!queryParam) return null;
  const loc = (location || "aw").trim().toLowerCase();
  const candidates = loc ? [`${IFM_MANAGER_API}?${queryParam}&location=${encodeURIComponent(loc)}`] : [];
  if (loc !== "vg") {
    candidates.push(`${IFM_MANAGER_API}?${queryParam}`);
  }

  for (const url of candidates) {
    try {
      const res = await fetch(url, {
        cache: "no-store",
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) continue;
      const data = await res.json();
      if (data?.ok && data?.manager) {
        return data.manager as Record<string, unknown>;
      }
    } catch {
      // Non-fatal: Portal user payload remains usable without IFM enrichment
    }
  }
  return null;
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const cookieStore = await cookies();
    const token =
      (body?.session_token ? String(body.session_token).trim() : "") ||
      cookieStore.get(SESSION_COOKIE_NAME)?.value ||
      "";

    if (!token) {
      return NextResponse.json(
        { status: "error", message: "Missing session_token" },
        { status: 400 }
      );
    }

    const validated = await validateSessionToken(token);
    if (!validated) {
      return NextResponse.json(
        { status: "error", message: "Invalid or expired session token" },
        { status: 401 }
      );
    }

    const portalApi = getPortalApiBase();
    let accessAllowed = true;
    let userCompanies: string[] = [];

    if (token !== "dev-mock-token" && validated.empno) {
      try {
        const accessRes = await fetch(`${portalApi}/global-user/checkAppAccess`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            empno: validated.empno,
            app_id: Number(body?.app_id || PORTAL_APP_ID),
          }),
          cache: "no-store",
          signal: AbortSignal.timeout(6000),
        });
        if (accessRes.ok) {
          const checkData = await accessRes.json();
          if (checkData?.status) {
            if (Array.isArray(checkData.data) && checkData.data.length === 0) {
              accessAllowed = false;
            } else if (Array.isArray(checkData.data)) {
              userCompanies = checkData.data
                .filter((item: { company?: { code?: string } }) => item?.company?.code)
                .map((item: { company: { code: string } }) => item.company.code);
            }
          }
        }
      } catch (err) {
        console.warn("[auth/session] checkAppAccess failed:", err);
      }
    }

    const ifmQuery = buildIfmQueryParam({
      username: validated.username,
      group_empno: validated.group_empno,
      empno: validated.empno,
    });
    const manager = await fetchIfmManager(ifmQuery, validated.location);

    const role = parseAppRole(validated.app_roles, validated.role);
    const enrichedUser = {
      ...validated,
      app: PORTAL_APP_NAME,
      role,
      dept: String(manager?.user_dept_names || validated.dept || ""),
      high_dept: String(manager?.user_division_names || validated.high_dept || ""),
      name: String(manager?.full_name || validated.name || validated.username || ""),
      username: String(manager?.syno_username || validated.username || validated.empno),
      empno: String(validated.empno || manager?.empno || ""),
      group_empno: String(manager?.group_empno || manager?.emp_no || validated.group_empno || ""),
      email: String(manager?.email || validated.email || ""),
      userCompanies,
    };

    return NextResponse.json({
      status: "success",
      accessAllowed,
      data: enrichedUser,
    });
  } catch (error) {
    console.error("[auth/session] Error:", error);
    return NextResponse.json(
      { status: "error", message: "Internal Server Error" },
      { status: 500 }
    );
  }
}

