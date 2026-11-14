import { NextRequest, NextResponse } from "next/server";
import {
  reconcileDemandAndSyncToMpr,
  syncAllCandidatesAndResignToMpr,
} from "@/lib/mpr-sync";

export const dynamic = "force-dynamic";

/**
 * POST / GET /api/demand/sync-mpr
 * Đồng bộ danh sách nhân viên đã cấp mã thẻ (employee_info) & thôi việc (resign_data)
 * sang bảng `demand_data` (Recruiting Report) và bảng `manpower_tbl` (App AW-MPR Next.js tại 10.13.34.160:7308).
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const reqId = body.req_id || body.id_code || body.dem_id || body.demandId;
    const reqIds = body.req_ids || body.demandIds;

    if (reqId) {
      const results = await reconcileDemandAndSyncToMpr([reqId]);
      return NextResponse.json({
        success: true,
        mode: "single",
        results,
      });
    }

    if (Array.isArray(reqIds) && reqIds.length > 0) {
      const results = await reconcileDemandAndSyncToMpr(reqIds);
      return NextResponse.json({
        success: true,
        mode: "batch",
        results,
      });
    }

    const summary = await syncAllCandidatesAndResignToMpr();
    return NextResponse.json({
      success: true,
      mode: "all",
      ...summary,
    });
  } catch (error: any) {
    console.error("Lỗi /api/demand/sync-mpr:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Lỗi đồng bộ sang MPR" },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const reqId =
      searchParams.get("req_id") ||
      searchParams.get("id_code") ||
      searchParams.get("dem_id");
    if (reqId) {
      const results = await reconcileDemandAndSyncToMpr([reqId]);
      return NextResponse.json({
        success: true,
        mode: "single",
        results,
      });
    }
    const summary = await syncAllCandidatesAndResignToMpr();
    return NextResponse.json({
      success: true,
      mode: "all",
      ...summary,
    });
  } catch (error: any) {
    console.error("Lỗi /api/demand/sync-mpr GET:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Lỗi đồng bộ sang MPR" },
      { status: 500 }
    );
  }
}

