import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { downloadPrivateHrmsDocument, getPrivateHrmsDocumentUrl } from "@/lib/cloudinary";
import { canAccessEmployee, isHrmsAuthFailure, requireHrmsSelfService } from "@/lib/hrms/permissions";

const privateHeaders = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie", "X-Content-Type-Options": "nosniff" };
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireHrmsSelfService(request);
  if (isHrmsAuthFailure(auth)) return auth;
  const { id } = await params;
  const document = await prisma.employeeDocument.findUnique({ where: { id }, select: { id: true, providerFileId: true, fileName: true, mimeType: true, type: true, employee: { select: { userId: true, status: true, archivedAt: true } } } });
  if (!document || !canAccessEmployee(auth, document.employee) || (auth.role !== "SUPER_ADMIN" && (document.employee.status !== "ACTIVE" || document.employee.archivedAt))) return NextResponse.json({ error: "Document not found." }, { status: 404, headers: privateHeaders });
  const extension = document.fileName.split(".").pop()?.toLowerCase() || "bin";
  try {
    if (document.type === "PROFILE_PHOTO") {
      const bytes = await downloadPrivateHrmsDocument(document.providerFileId, extension);
      return new NextResponse(new Uint8Array(bytes), { headers: { ...privateHeaders, "Content-Type": document.mimeType, "Content-Length": String(bytes.length), "Content-Disposition": "inline; filename=employee-profile" } });
    }
    const url = await getPrivateHrmsDocumentUrl(document.providerFileId, extension);
    const response = NextResponse.redirect(url);
    Object.entries(privateHeaders).forEach(([key, value]) => response.headers.set(key, value));
    return response;
  } catch {
    return NextResponse.json({ error: "Document is temporarily unavailable." }, { status: 502, headers: privateHeaders });
  }
}
