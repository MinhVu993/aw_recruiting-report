import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  exportAllCandidatesToBuffer,
  exportCandidatesToBuffer,
  exportHrmToBuffer,
} from "@/lib/excel-export";

async function buildExportResponse(candidates: any[], rawType?: string | null) {
  const type = (rawType || "").trim().toLowerCase();
  const today = new Date().toISOString().slice(0, 10);
  let buffer: Buffer;
  let filename: string;

  if (type === "hrm") {
    buffer = exportHrmToBuffer(candidates);
    filename = `HUM1-1 Import file_${today}.xlsx`;
  } else if (type === "face") {
    buffer = exportCandidatesToBuffer(candidates);
    filename = `FaceRecog_${today}.xlsx`;
  } else if (type === "all") {
    const [duties, sources] = await Promise.all([
      prisma.dutyHrm.findMany(),
      prisma.sourceRecruit.findMany(),
    ]);

    const dutyMap = new Map<string, string>();
    for (const d of duties) {
      const obj = (d.dutyName && typeof d.dutyName === "object" ? d.dutyName : {}) as Record<string, string>;
      const label = obj.vi || obj.en || obj.cn || d.dutyNo;
      dutyMap.set(d.dutyNo, label);
    }

    const sourceMap = new Map<string, string>();
    for (const s of sources) {
      const obj = (s.source && typeof s.source === "object" ? s.source : {}) as Record<string, string>;
      const label = obj.vi || obj.en || obj.cn || String(s.id);
      sourceMap.set(String(s.id), label);
      if (obj.vi) sourceMap.set(obj.vi.toLowerCase(), label);
      if (obj.en) sourceMap.set(obj.en.toLowerCase(), label);
      if (obj.cn) sourceMap.set(obj.cn.toLowerCase(), label);
    }

    buffer = exportAllCandidatesToBuffer(candidates, { dutyMap, sourceMap });
    filename = `All_data_${today}.xlsx`;
  } else {
    buffer = exportCandidatesToBuffer(candidates);
    filename = `candidates_${today}.xlsx`;
  }

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search")?.trim() || "";
    const demandId = searchParams.get("demand_id")?.trim() || "";
    const status = searchParams.get("status")?.trim() || "1";
    const fromDate = searchParams.get("fromDate")?.trim() || "";
    const toDate = searchParams.get("toDate")?.trim() || "";
    const type = searchParams.get("type")?.trim() || "";
    // Single factory mode: always 'aw'
    const loc = "aw";

    const where: any = {
      loc,
    };

    if (status !== "all") {
      where.status = status;
    }

    if (demandId) {
      where.empDemandid = demandId;
    }

    if (fromDate || toDate) {
      where.keyInDate = {};
      if (fromDate) {
        where.keyInDate.gte = fromDate;
      }
      if (toDate) {
        where.keyInDate.lte = toDate;
      }
    }

    if (search) {
      where.OR = [
        { candidateName: { contains: search, mode: "insensitive" } },
        { empId: { contains: search, mode: "insensitive" } },
        { newEmpno: { contains: search, mode: "insensitive" } },
        { oldEmpno: { contains: search, mode: "insensitive" } },
      ];
    }

    const candidates = await prisma.employeeInfo.findMany({
      where,
      orderBy: { id: "desc" },
      take: 10000,
    });

    return await buildExportResponse(candidates, type);
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Failed to export candidates" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const type = typeof body?.type === "string" ? body.type.trim().toLowerCase() : "all";
    const rawIds = Array.isArray(body?.ids) ? body.ids : [];
    const numericIds = rawIds
      .map((v: unknown) => Number(v))
      .filter((n: number) => Number.isInteger(n) && n > 0);

    const where =
      numericIds.length > 0
        ? { id: { in: numericIds } }
        : { loc: "aw", status: "1" };

    const candidates = await prisma.employeeInfo.findMany({
      where,
      orderBy: { id: "desc" },
    });

    // Giữ đúng thứ tự đang lọc/sắp xếp trên giao diện nếu có danh sách ids
    let orderedCandidates = candidates;
    if (numericIds.length > 0) {
      const byId = new Map(candidates.map((c) => [c.id, c]));
      orderedCandidates = numericIds
        .map((id: number) => byId.get(id))
        .filter((c: (typeof candidates)[number] | undefined): c is (typeof candidates)[number] => Boolean(c));
    }

    return await buildExportResponse(orderedCandidates, type || "all");
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error?.message || "Failed to export candidates" },
      { status: 500 }
    );
  }
}
