import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";
import { formatEmployeeCode } from "@/lib/hrms/employee-code";

export async function GET(request: NextRequest) {
  const auth = await requireHrmsAdmin(request);
  if (isHrmsAuthFailure(auth)) return auth;
  try {
    const [row] = await prisma.$queryRaw<Array<{ next_id: bigint }>>`SELECT CASE WHEN is_called THEN last_value + 1 ELSE last_value END AS next_id FROM "EmployeeCode_seq"`;
    return NextResponse.json({ preview: formatEmployeeCode(row.next_id), previewOnly: true }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ preview: null, previewOnly: true, error: "ID will be assigned when the employee is saved." }, { headers: { "Cache-Control": "no-store" } });
  }
}
