import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";
import { cleanText, optionalText } from "@/lib/hrms/validation";

export async function GET(request: NextRequest) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const q = request.nextUrl.searchParams.get("q")?.trim() || "";
  const items = await prisma.department.findMany({ where: q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { code: { contains: q, mode: "insensitive" } }] } : {}, orderBy: { name: "asc" }, include: { _count: { select: { employees: true } } } });
  return NextResponse.json({ items });
}

export async function POST(request: NextRequest) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const body = await request.json().catch(() => null);
  const name = cleanText(body?.name, 100); const code = body?.code == null || body.code === "" ? null : cleanText(body.code, 30); const description = optionalText(body?.description, 1000);
  if (!name || code === undefined || description === undefined) return NextResponse.json({ error: "Enter a valid name, code, and description." }, { status: 400 });
  try { return NextResponse.json({ item: await prisma.department.create({ data: { name, code, description } }) }, { status: 201 }); }
  catch (error) { if ((error as { code?: string }).code === "P2002") return NextResponse.json({ error: "A department with that name or code already exists." }, { status: 409 }); throw error; }
}
