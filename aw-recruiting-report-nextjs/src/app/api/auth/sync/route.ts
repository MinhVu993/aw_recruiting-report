import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const empno = body?.empno ? String(body.empno).trim() : "";

    let dept = body?.dept ? String(body.dept).trim() : "";
    let deptName = "";

    if (!dept && empno) {
      try {
        const emp = await prisma.employeeInfo.findFirst({
          where: {
            OR: [{ newEmpno: empno }, { empId: empno }],
          },
          orderBy: { id: "desc" },
          select: {
            applyDp: true,
            tmpDepartid: true,
          },
        });

        if (emp && (emp.tmpDepartid || emp.applyDp)) {
          dept = emp.tmpDepartid || emp.applyDp || "";
          deptName = emp.applyDp || "";
        }
      } catch (dbErr) {
        console.warn("[auth/sync] Error querying local employee_info for dept:", dbErr);
      }
    }

    return NextResponse.json({
      success: true,
      localId: empno || "1",
      dept,
      deptNo: dept,
      deptName,
    });
  } catch (error) {
    console.error("[auth/sync] Error:", error);
    return NextResponse.json(
      { success: false, error: "Internal Server Error" },
      { status: 500 }
    );
  }
}

