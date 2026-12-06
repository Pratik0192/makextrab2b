import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";
import { cleanText, optionalText } from "@/lib/hrms/validation";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const { id } = await params; const body = await request.json().catch(() => null);
  const data: { name?: string; code?: string | null; description?: string | null; isActive?: boolean } = {};
  if (body?.name !== undefined) { const value = cleanText(body.name, 100); if (!value) return NextResponse.json({ error: "Enter a valid department name." }, { status: 400 }); data.name = value; }
  if (body?.code !== undefined) { const value = body.code === null || body.code === "" ? null : cleanText(body.code, 30); if (value === undefined) return NextResponse.json({ error: "Enter a valid code." }, { status: 400 }); data.code = value; }
  if (body?.description !== undefined) { const value = optionalText(body.description, 1000); if (value === undefined) return NextResponse.json({ error: "Enter a valid description." }, { status: 400 }); data.description = value; }
  if (body?.isActive !== undefined) { if (typeof body.isActive !== "boolean") return NextResponse.json({ error: "isActive must be true or false." }, { status: 400 }); data.isActive = body.isActive; }
  try { return NextResponse.json({ item: await prisma.department.update({ where: { id }, data, include: { _count: { select: { employees: true } } } }) }); }
  catch (error) { if ((error as { code?: string }).code === "P2025") return NextResponse.json({ error: "Department not found." }, { status: 404 }); if ((error as { code?: string }).code === "P2002") return NextResponse.json({ error: "A department with that name or code already exists." }, { status: 409 }); throw error; }
}
