import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { deleteHrmsDocumentAsset, uploadHrmsDocument } from "@/lib/cloudinary";
import { getOwnActiveEmployee, isHrmsAuthFailure, requireHrmsSelfService } from "@/lib/hrms/permissions";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie", "X-Content-Type-Options": "nosniff" };
export async function POST(request: NextRequest) {
  const auth = await requireHrmsSelfService(request); if (isHrmsAuthFailure(auth)) return auth;
  const employee = await getOwnActiveEmployee(auth); if (!employee) return NextResponse.json({ error: "Active employee profile not found." }, { status: 404, headers });
  const form = await request.formData(); const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return NextResponse.json({ error: "Choose a supporting document." }, { status: 400, headers });
  let uploaded: Awaited<ReturnType<typeof uploadHrmsDocument>> | null = null;
  try {
    uploaded = await uploadHrmsDocument(file);
    const item = await prisma.employeeDocument.create({ data: { employeeId: employee.id, type: "LEAVE_SUPPORTING", fileName: file.name.slice(0, 255), mimeType: uploaded.mimeType, bytes: uploaded.bytes, providerFileId: uploaded.providerFileId, uploadedById: auth.id }, select: { id: true, fileName: true, mimeType: true, bytes: true, createdAt: true } });
    return NextResponse.json({ item }, { status: 201, headers });
  } catch (error) {
    if (uploaded) await deleteHrmsDocumentAsset(uploaded.providerFileId).catch(() => undefined);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not upload supporting document." }, { status: 400, headers });
  }
}
