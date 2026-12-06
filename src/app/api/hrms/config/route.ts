import { NextRequest, NextResponse } from "next/server";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";
import { getFixedMonthlySalary } from "@/lib/hrms/config";

export async function GET(request: NextRequest) { const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth; try { return NextResponse.json({ fixedMonthlySalary: getFixedMonthlySalary(), currency: "INR" }); } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "HRMS salary configuration is invalid." }, { status: 503 }); } }
