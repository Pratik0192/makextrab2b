import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest } from "@/lib/auth";
import { getPrivatePayslipPdfUrl } from "@/lib/cloudinary";
import { isValidInvoicePdf } from "@/lib/invoice-pdf-storage";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie", "X-Content-Type-Options": "nosniff" };
export async function GET(request: NextRequest, context: { params: Promise<{ documentId: string }> }) {
  const user = await getAuthenticatedUserFromRequest(request);
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401, headers });
  const { documentId } = await context.params;
  const doc = await prisma.payslipDocument.findUnique({ where: { id: documentId }, select: { id: true, employeeId: true, providerFileId: true, fileName: true, generationStatus: true, publicationStatus: true, version: true, preparationId: true, payrollItemId: true, employee: { select: { userId: true } } } });
  const isAdmin = user.role === "SUPER_ADMIN";
  if (!doc || doc.generationStatus !== "GENERATED" || !doc.providerFileId || (!isAdmin && (doc.employee.userId !== user.id || doc.publicationStatus !== "PUBLISHED"))) return NextResponse.json({ error: "Payslip not found." }, { status: 404, headers });
  const download = request.nextUrl.searchParams.get("download") === "1";
  try {
    const url = await getPrivatePayslipPdfUrl(doc.providerFileId, download);
    const stored = await fetch(url, { cache: "no-store", redirect: "follow", signal: AbortSignal.timeout(25_000) });
    if (!stored.ok || !stored.body || new URL(stored.url).protocol !== "https:") return NextResponse.json({ error: "Payslip file is temporarily unavailable." }, { status: 502, headers });
    const bytes = Buffer.from(await stored.arrayBuffer());
    if (!isValidInvoicePdf(bytes)) return NextResponse.json({ error: "Payslip file is temporarily unavailable." }, { status: 502, headers });
    await prisma.payrollAudit.create({ data: { preparationId: doc.preparationId, itemId: doc.payrollItemId, actorId: user.id, action: download ? "PAYSLIP_DOWNLOADED" : "PAYSLIP_VIEWED", next: { documentId: doc.id, version: doc.version } } }).catch(() => undefined);
    const filename = doc.fileName.replace(/[^A-Za-z0-9._-]/g, "_");
    return new NextResponse(bytes, { headers: { ...headers, "Content-Type": "application/pdf", "Content-Length": String(bytes.length), "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${filename}"`, "Content-Security-Policy": "sandbox" } });
  } catch {
    return NextResponse.json({ error: "Payslip file is temporarily unavailable." }, { status: 502, headers });
  }
}
