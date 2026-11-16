import { Pool } from "pg";
import { prisma } from "@/lib/prisma";

const DEFAULT_MPR_DB_URL =
  process.env.MPR_DATABASE_URL ||
  "postgresql://postgres:postgres@10.1.16.89:5432/aw_mpr_db?schema=public";

let mprPool: Pool | null = null;

export function getMprPool(): Pool {
  if (!mprPool) {
    mprPool = new Pool({
      connectionString: process.env.MPR_DATABASE_URL || DEFAULT_MPR_DB_URL,
      max: 10,
      idleTimeoutMillis: 30000,
    });
  }
  return mprPool;
}

export function isValidEmpno(empno: string | null | undefined): boolean {
  if (!empno) return false;
  const clean = String(empno).replace(/^'+/, "").trim();
  if (!clean) return false;
  const lower = clean.toLowerCase();
  return !["-", "no", "''", "'-", "null", "undefined"].includes(lower);
}

export function cleanEmpnoString(empno: string | null | undefined): string {
  if (!empno) return "";
  return String(empno).replace(/^'+/, "").trim();
}

export function normalizeDateStr(val: any): string | null {
  if (!val) return null;
  if (val instanceof Date) {
    return isNaN(val.getTime()) ? null : val.toISOString().slice(0, 10);
  }
  const str = String(val).trim();
  const match = str.match(/^(\d{4}-\d{2}-\d{2})/);
  if (!match || match[1] === "0000-00-00") return null;
  return match[1];
}

export function calculateMprTotalQty(mprRow: any): number {
  let totalQty = 0;

  try {
    const qtyReq =
      typeof mprRow.qty_req === "string"
        ? mprRow.qty_req.trim().startsWith("{")
          ? JSON.parse(mprRow.qty_req)
          : Number(mprRow.qty_req)
        : mprRow.qty_req;

    if (typeof qtyReq === "number" && !isNaN(qtyReq)) {
      totalQty = qtyReq;
    } else if (qtyReq && typeof qtyReq === "object") {
      totalQty =
        (parseInt(qtyReq.workers, 10) || 0) +
        (parseInt(qtyReq.staff, 10) || 0) +
        (parseInt(qtyReq.staff_lang, 10) || 0) +
        (parseInt(qtyReq.engineers, 10) || 0) +
        (parseInt(qtyReq.leader, 10) || 0) +
        (parseInt(qtyReq.tranlator ?? qtyReq.translator, 10) || 0);
    }
  } catch {
    totalQty = parseInt(String(mprRow.qty_req), 10) || 0;
  }

  if (mprRow.status_amendent === "completed" && mprRow.change_req) {
    try {
      const changes =
        typeof mprRow.change_req === "string"
          ? JSON.parse(mprRow.change_req)
          : mprRow.change_req;

      if (Array.isArray(changes) && changes.length > 0) {
        const validChanges = changes.filter(
          (c: any) =>
            c &&
            c.change_qty !== undefined &&
            c.change_qty !== null &&
            String(c.change_qty).trim() !== ""
        );
        if (validChanges.length > 0) {
          const lastChange = validChanges[validChanges.length - 1];
          totalQty = parseInt(String(lastChange.change_qty), 10) || 0;
        }
      } else if (
        changes &&
        typeof changes === "object" &&
        changes.change_qty !== undefined &&
        changes.change_qty !== null &&
        String(changes.change_qty).trim() !== ""
      ) {
        totalQty = parseInt(String(changes.change_qty), 10) || 0;
      }
    } catch (e) {
      console.warn("[MprSync] Error parsing change_req:", e);
    }
  }

  return totalQty;
}

export interface ReconcileSingleResult {
  reqId: string;
  demandUpdated: boolean;
  mprUpdated: boolean;
  recruited: number;
  resign: number;
  stocknumber: number;
  fulfilled: string;
  error?: string;
}

/**
 * Cấn trừ số liệu ở bảng `demand_data` (aw_recruiting_report) VÀ đồng bộ trực tiếp sang
 * bảng `manpower_tbl` (aw_mpr_db của App AW-MPR Next.js) cho danh sách mã đơn.
 */
export async function reconcileDemandAndSyncToMpr(
  demandIdentifiers: (string | number)[]
): Promise<ReconcileSingleResult[]> {
  const cleanIdentifiers = Array.from(
    new Set(
      (demandIdentifiers || [])
        .map((x) => String(x ?? "").trim())
        .filter((x) => x && x !== "no" && x !== "-")
    )
  );

  if (cleanIdentifiers.length === 0) {
    return [];
  }

  const results: ReconcileSingleResult[] = [];
  const pool = getMprPool();

  for (const identifier of cleanIdentifiers) {
    try {
      const numericId = !isNaN(Number(identifier)) ? Number(identifier) : null;
      const existingDemand = await prisma.demandData.findFirst({
        where: {
          OR: [
            { demId: identifier },
            ...(numericId !== null ? [{ id: numericId }] : []),
          ],
        },
      });

      const resolvedReqId = existingDemand?.demId?.trim() || identifier;

      let mprRecord: any = null;
      try {
        const mprRes = await pool.query(
          `SELECT id, req_id, pos, qty_req, status, status_amendent, change_req, deny_temp, fullfilldate, candidates
           FROM "manpower_tbl"
           WHERE req_id = $1 ${numericId !== null ? "OR id = $2" : ""}
           ORDER BY id DESC
           LIMIT 1`,
          numericId !== null ? [resolvedReqId, numericId] : [resolvedReqId]
        );
        if (mprRes.rows && mprRes.rows.length > 0) {
          mprRecord = mprRes.rows[0];
        }
      } catch (mprQueryErr: any) {
        console.warn(
          `[MprSync] Không thể truy vấn manpower_tbl cho ${resolvedReqId}:`,
          mprQueryErr.message
        );
      }

      const finalReqId = mprRecord?.req_id || resolvedReqId;

      const matchCodes = Array.from(
        new Set(
          [
            identifier,
            resolvedReqId,
            finalReqId,
            existingDemand?.id ? String(existingDemand.id) : null,
          ].filter(Boolean) as string[]
        )
      );

      const dbEmployees = await prisma.employeeInfo.findMany({
        where: {
          status: "1",
          reg: { equals: "yes", mode: "insensitive" },
          newEmpno: { not: null },
          empDemandid: { in: matchCodes },
        },
        select: {
          id: true,
          newEmpno: true,
          candidateName: true,
          actEnDate: true,
          exEnDate: true,
          keyInDate: true,
          createdAt: true,
        },
        orderBy: { id: "asc" },
      });

      const validEmpMap = new Map<
        string,
        {
          empno: string;
          name: string;
          date: string;
          key_in: string;
        }
      >();

      for (const emp of dbEmployees) {
        if (!isValidEmpno(emp.newEmpno)) continue;
        const empno = cleanEmpnoString(emp.newEmpno);
        const actDate =
          emp.actEnDate && emp.actEnDate !== "no" && emp.actEnDate !== "0000-00-00"
            ? emp.actEnDate.trim()
            : emp.exEnDate && emp.exEnDate !== "no" && emp.exEnDate !== "0000-00-00"
            ? emp.exEnDate.trim()
            : "";
        const keyIn =
          emp.keyInDate && emp.keyInDate !== "no" && emp.keyInDate !== "0000-00-00"
            ? emp.keyInDate.trim()
            : emp.createdAt
            ? new Date(emp.createdAt).toISOString().slice(0, 10)
            : actDate;

        validEmpMap.set(empno, {
          empno,
          name: (emp.candidateName || "").trim(),
          date: actDate,
          key_in: keyIn,
        });
      }

      const confirmedList = Array.from(validEmpMap.values());
      const actualRecruitedCount = confirmedList.length;

      const latestEnDate = confirmedList.reduce((latest, item) => {
        if (!item.date) return latest;
        return !latest || item.date > latest ? item.date : latest;
      }, "");

      let demandUpdated = false;
      let demandFullfillDate: string | null = null;

      if (existingDemand) {
        const demAmount = existingDemand.demAmount || 0;
        const demStock = Math.max(0, demAmount - actualRecruitedCount);
        const demFulfilled =
          demAmount === 0 ||
          (actualRecruitedCount >= demAmount && demAmount > 0) ||
          existingDemand.demFulfilled === "yes" ||
          Boolean(existingDemand.demFullfilldate);
        demandFullfillDate = demFulfilled
          ? latestEnDate || existingDemand.demFullfilldate || new Date().toISOString().slice(0, 10)
          : null;

        const demandCandidatesJson = confirmedList.map((c) => ({
          empno: c.empno,
          name: c.name,
          date: c.date,
        }));

        await prisma.demandData.update({
          where: { id: existingDemand.id },
          data: {
            demRecruited: actualRecruitedCount,
            stocknumber: demStock,
            demFulfilled: demFulfilled ? "yes" : "no",
            demFullfilldate: demandFullfillDate,
            demCandidates: demandCandidatesJson as any,
            updatedAt: new Date(),
          },
        });
        demandUpdated = true;
      }

      let mprUpdated = false;
      let mprStock = 0;
      let mprFulfilled = "no";
      let resignedCount = 0;

      if (mprRecord) {
        const mprPos = mprRecord.pos ?? 2;

        const mprCandidates = confirmedList.map((c) => ({
          empno: c.empno,
          date: c.date,
          name: c.name,
          key_in: c.key_in,
          position: mprPos,
        }));

        const empnoList = mprCandidates.map((c) => c.empno);
        const resignList: {
          empno: string;
          date: string;
          name: string;
          key_in: string;
          position: any;
        }[] = [];

        if (empnoList.length > 0) {
          const resignedRecords: any[] = await prisma.$queryRawUnsafe(
            `SELECT er_empid,
                    SUBSTRING(COALESCE(er_resigndate::text, '') FROM 1 FOR 10) as resign_date,
                    COALESCE(er_name, '') as er_name
             FROM "resign_data"
             WHERE er_empid = ANY($1::text[])
             ORDER BY er_resigndate DESC NULLS LAST`,
            empnoList
          );

          const resignMap = new Map<string, any>();
          for (const r of resignedRecords) {
            const rEmpno = (r.er_empid || "").trim();
            if (rEmpno && !resignMap.has(rEmpno)) {
              resignMap.set(rEmpno, r);
            }
          }

          for (const cand of mprCandidates) {
            const rData = resignMap.get(cand.empno);
            if (rData) {
              const resignDateStr = normalizeDateStr(rData.resign_date) || "";
              if (!cand.date || !resignDateStr || resignDateStr >= cand.date) {
                resignList.push({
                  empno: cand.empno,
                  date: resignDateStr,
                  name: cand.name || rData.er_name || "",
                  key_in: cand.key_in || "",
                  position: mprPos,
                });
              }
            }
          }
        }

        resignedCount = resignList.length;

        const totalQty = calculateMprTotalQty(mprRecord);
        mprStock = Math.max(0, totalQty - actualRecruitedCount);
        mprFulfilled = mprStock <= 0 && totalQty > 0 ? "yes" : "no";
        let mprFullfillDate: string | null =
          mprFulfilled === "yes"
            ? normalizeDateStr(demandFullfillDate) ||
              normalizeDateStr(latestEnDate) ||
              normalizeDateStr(mprRecord.fullfilldate) ||
              new Date().toISOString().slice(0, 10)
            : null;

        if (mprRecord.deny_temp) {
          try {
            const denyObj =
              typeof mprRecord.deny_temp === "string"
                ? JSON.parse(mprRecord.deny_temp)
                : mprRecord.deny_temp;
            if (denyObj && denyObj.fullfilldate) {
              mprStock = 0;
              mprFulfilled = "yes";
              mprFullfillDate =
                normalizeDateStr(denyObj.fullfilldate) ||
                new Date().toISOString().slice(0, 10);
            }
          } catch {}
        }

        const candidatesStr = JSON.stringify(mprCandidates);
        const resignListStr = resignList.length > 0 ? JSON.stringify(resignList) : null;

        await pool.query(
          `UPDATE "manpower_tbl"
           SET candidates = $1::jsonb,
               recruited = $2,
               stocknumber = $3,
               fulfilled = $4,
               fullfilldate = $5::date,
               resign = $6,
               resign_list = $7::jsonb,
               updated_at = NOW()
           WHERE id = $8`,
          [
            candidatesStr,
            actualRecruitedCount,
            mprStock,
            mprFulfilled,
            mprFullfillDate,
            resignedCount,
            resignListStr,
            mprRecord.id,
          ]
        );

        mprUpdated = true;
      }

      results.push({
        reqId: finalReqId,
        demandUpdated,
        mprUpdated,
        recruited: actualRecruitedCount,
        resign: resignedCount,
        stocknumber: mprUpdated ? mprStock : Math.max(0, (existingDemand?.demAmount || 0) - actualRecruitedCount),
        fulfilled: mprUpdated ? mprFulfilled : "no",
      });
    } catch (err: any) {
      console.error(`[MprSync] Error syncing demand/MPR for ${identifier}:`, err);
      results.push({
        reqId: String(identifier),
        demandUpdated: false,
        mprUpdated: false,
        recruited: 0,
        resign: 0,
        stocknumber: 0,
        fulfilled: "no",
        error: err.message,
      });
    }
  }

  return results;
}

/**
 * Quét và đồng bộ toàn bộ dữ liệu ứng viên đã có mã thẻ (employee_info) + dữ liệu nghỉ việc (resign_data)
 * sang cả `demand_data` và `manpower_tbl` (App AW-MPR Next.js) bằng truy vấn hàng loạt.
 */
export async function syncAllCandidatesAndResignToMpr(): Promise<{
  totalProcessed: number;
  mprUpdatedCount: number;
  demandUpdatedCount: number;
}> {
  const pool = getMprPool();

  const allDemands = await prisma.demandData.findMany({
    select: {
      id: true,
      demId: true,
      demAmount: true,
      demRecruited: true,
      stocknumber: true,
      demFulfilled: true,
      demFullfilldate: true,
      demCandidates: true,
    },
  });

  const demandByCode = new Map<string, (typeof allDemands)[0]>();
  const demandIdToCode = new Map<string, string>();
  for (const d of allDemands) {
    const code = (d.demId || "").trim();
    if (code) {
      demandByCode.set(code, d);
      demandIdToCode.set(String(d.id), code);
      demandIdToCode.set(code, code);
    }
  }

  const allEmployees = await prisma.employeeInfo.findMany({
    where: {
      status: "1",
      reg: { equals: "yes", mode: "insensitive" },
      newEmpno: { not: null },
      empDemandid: { not: null },
    },
    select: {
      id: true,
      newEmpno: true,
      candidateName: true,
      actEnDate: true,
      exEnDate: true,
      keyInDate: true,
      empDemandid: true,
      createdAt: true,
    },
    orderBy: { id: "asc" },
  });

  const empByReqId = new Map<
    string,
    Map<string, { empno: string; name: string; date: string; key_in: string }>
  >();
  const allEmpnosSet = new Set<string>();

  for (const emp of allEmployees) {
    if (!isValidEmpno(emp.newEmpno)) continue;
    const rawDemand = (emp.empDemandid || "").trim();
    if (!rawDemand || rawDemand === "no" || rawDemand === "-") continue;
    const resolvedReqId = demandIdToCode.get(rawDemand) || rawDemand;

    const empno = cleanEmpnoString(emp.newEmpno);
    const actDate =
      emp.actEnDate && emp.actEnDate !== "no" && emp.actEnDate !== "0000-00-00"
        ? emp.actEnDate.trim()
        : emp.exEnDate && emp.exEnDate !== "no" && emp.exEnDate !== "0000-00-00"
        ? emp.exEnDate.trim()
        : "";
    const keyIn =
      emp.keyInDate && emp.keyInDate !== "no" && emp.keyInDate !== "0000-00-00"
        ? emp.keyInDate.trim()
        : emp.createdAt
        ? new Date(emp.createdAt).toISOString().slice(0, 10)
        : actDate;

    if (!empByReqId.has(resolvedReqId)) {
      empByReqId.set(resolvedReqId, new Map());
    }
    empByReqId.get(resolvedReqId)!.set(empno, {
      empno,
      name: (emp.candidateName || "").trim(),
      date: actDate,
      key_in: keyIn,
    });
    allEmpnosSet.add(empno);
  }

  const reqIdsList = Array.from(empByReqId.keys());
  const mprRes = await pool.query(
    `SELECT id, req_id, pos, qty_req, status, status_amendent, change_req, deny_temp,
            SUBSTRING(COALESCE(fullfilldate::text, '') FROM 1 FOR 10) as fullfilldate,
            candidates, recruited, stocknumber, fulfilled, resign, resign_list
     FROM "manpower_tbl"
     WHERE req_id = ANY($1::text[])
        OR (candidates IS NOT NULL AND TRIM(candidates::text) NOT IN ('', '[]', 'null'))`,
    [reqIdsList]
  );
  const mprRows = mprRes.rows || [];

  for (const mpr of mprRows) {
    if (mpr.candidates) {
      try {
        const parsed =
          typeof mpr.candidates === "string"
            ? JSON.parse(mpr.candidates)
            : mpr.candidates;
        if (Array.isArray(parsed)) {
          for (const c of parsed) {
            if (c?.empno) allEmpnosSet.add(cleanEmpnoString(c.empno));
          }
        }
      } catch {}
    }
  }

  const resignMap = new Map<string, { date: string; name: string }>();
  const allEmpnos = Array.from(allEmpnosSet).filter(Boolean);
  if (allEmpnos.length > 0) {
    const resignedRecords: any[] = await prisma.$queryRawUnsafe(
      `SELECT er_empid,
              SUBSTRING(COALESCE(er_resigndate::text, '') FROM 1 FOR 10) as resign_date,
              COALESCE(er_name, '') as er_name
       FROM "resign_data"
       WHERE er_empid = ANY($1::text[])
       ORDER BY er_resigndate DESC NULLS LAST`,
      allEmpnos
    );

    for (const r of resignedRecords) {
      const empId = String(r.er_empid || "").trim();
      if (empId && !resignMap.has(empId)) {
        resignMap.set(empId, {
          date: normalizeDateStr(r.resign_date) || "",
          name: String(r.er_name || "").trim(),
        });
      }
    }
  }

  let demandUpdatedCount = 0;
  for (const [reqId, empMap] of empByReqId.entries()) {
    const existingDemand = demandByCode.get(reqId);
    if (!existingDemand) continue;

    const confirmedList = Array.from(empMap.values());
    const actualRecruitedCount = confirmedList.length;
    const latestEnDate = confirmedList.reduce((latest, item) => {
      if (!item.date) return latest;
      return !latest || item.date > latest ? item.date : latest;
    }, "");

    const demAmount = existingDemand.demAmount || 0;
    const demStock = Math.max(0, demAmount - actualRecruitedCount);
    const demFulfilled =
      demAmount === 0 ||
      (actualRecruitedCount >= demAmount && demAmount > 0) ||
      existingDemand.demFulfilled === "yes" ||
      Boolean(existingDemand.demFullfilldate)
        ? "yes"
        : "no";
    const demandFullfillDate =
      demFulfilled === "yes"
        ? latestEnDate || existingDemand.demFullfilldate || new Date().toISOString().slice(0, 10)
        : null;

    const demandCandidates = confirmedList.map((c) => ({
      empno: c.empno,
      name: c.name,
      date: c.date,
    }));

    await prisma.demandData.update({
      where: { id: existingDemand.id },
      data: {
        demRecruited: actualRecruitedCount,
        stocknumber: demStock,
        demFulfilled: demFulfilled,
        demFullfilldate: demandFullfillDate,
        demCandidates: demandCandidates as any,
        updatedAt: new Date(),
      },
    });
    demandUpdatedCount++;
  }

  let mprUpdatedCount = 0;
  for (const mpr of mprRows) {
    const reqId = String(mpr.req_id || "").trim();
    const posVal = mpr.pos ?? 2;
    const empMap = empByReqId.get(reqId);

    let mprCandidates: any[] = [];
    if (empMap && empMap.size > 0) {
      mprCandidates = Array.from(empMap.values()).map((c) => ({
        empno: c.empno,
        date: c.date,
        name: c.name,
        key_in: c.key_in,
        position: posVal,
      }));
    } else if (mpr.candidates) {
      try {
        const parsed =
          typeof mpr.candidates === "string"
            ? JSON.parse(mpr.candidates)
            : mpr.candidates;
        if (Array.isArray(parsed)) mprCandidates = parsed;
      } catch {}
    }

    const resignList: any[] = [];
    for (const cand of mprCandidates) {
      const cleanEmp = cleanEmpnoString(cand.empno);
      const rInfo = resignMap.get(cleanEmp);
      if (rInfo) {
        if (!cand.date || !rInfo.date || rInfo.date >= cand.date) {
          resignList.push({
            empno: cleanEmp,
            date: rInfo.date,
            name: cand.name || rInfo.name || "",
            key_in: cand.key_in || "",
            position: cand.position ?? posVal,
          });
        }
      }
    }

    const candidatesStr = JSON.stringify(mprCandidates);
    const actualRecruitedCount =
      empMap && empMap.size > 0
        ? mprCandidates.length
        : Number(mpr.recruited) || mprCandidates.length;
    const resignedCount = resignList.length;
    const resignListStr = resignList.length > 0 ? JSON.stringify(resignList) : null;

    const totalQty = calculateMprTotalQty(mpr);
    let mprStock = Math.max(0, totalQty - actualRecruitedCount);
    let mprFulfilled = mprStock <= 0 && totalQty > 0 ? "yes" : "no";

    const latestEnDate = mprCandidates.reduce((latest: string, item: any) => {
      if (!item?.date) return latest;
      return !latest || item.date > latest ? item.date : latest;
    }, "");

    const existingDemand = demandByCode.get(reqId);
    let mprFullfillDate: string | null =
      mprFulfilled === "yes"
        ? normalizeDateStr(existingDemand?.demFullfilldate) ||
          normalizeDateStr(latestEnDate) ||
          normalizeDateStr(mpr.fullfilldate) ||
          new Date().toISOString().slice(0, 10)
        : null;

    if (mpr.deny_temp) {
      try {
        const denyObj =
          typeof mpr.deny_temp === "string"
            ? JSON.parse(mpr.deny_temp)
            : mpr.deny_temp;
        if (denyObj && denyObj.fullfilldate) {
          mprStock = 0;
          mprFulfilled = "yes";
          mprFullfillDate =
            normalizeDateStr(denyObj.fullfilldate) ||
            new Date().toISOString().slice(0, 10);
        }
      } catch {}
    }

    await pool.query(
      `UPDATE "manpower_tbl"
       SET candidates = $1::jsonb,
           recruited = $2,
           stocknumber = $3,
           fulfilled = $4,
           fullfilldate = $5::date,
           resign = $6,
           resign_list = $7::jsonb,
           updated_at = NOW()
       WHERE id = $8`,
      [
        candidatesStr,
        actualRecruitedCount,
        mprStock,
        mprFulfilled,
        mprFullfillDate,
        resignedCount,
        resignListStr,
        mpr.id,
      ]
    );
    mprUpdatedCount++;
  }

  return {
    totalProcessed: Math.max(empByReqId.size, mprRows.length),
    mprUpdatedCount,
    demandUpdatedCount,
  };
}

