import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { downloadPrivateHrmsDocument } from "@/lib/cloudinary";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";

const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox" };
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireHrmsAdmin(request);
  if (isHrmsAuthFailure(auth)) return auth;
  const { id } = await params;
  const enrollment = await prisma.employeeFaceEnrollment.findUnique({
    where: { id },
    select: { id: true, employee: { select: { profilePhotoDocument: { select: { type: true, providerFileId: true, fileName: true, mimeType: true } } } } },
  });
  const document = enrollment?.employee.profilePhotoDocument;
  if (!document || document.type !== "PROFILE_PHOTO") return NextResponse.json({ error: "Reference profile photo not found." }, { status: 404, headers });
  try {
    const bytes = await downloadPrivateHrmsDocument(document.providerFileId, document.fileName.split(".").pop() || "jpg");
    await prisma.faceEnrollmentAudit.create({ data: { enrollmentId: id, actorId: auth.id, action: "EVIDENCE_VIEWED", details: { source: "profile-reference" } } });
    return new NextResponse(new Uint8Array(bytes), { headers: { ...headers, "Content-Type": document.mimeType, "Content-Length": String(bytes.length), "Content-Disposition": "inline; filename=profile-reference" } });
  } catch {
    return NextResponse.json({ error: "Reference profile photo is temporarily unavailable." }, { status: 502, headers });
  }
}
