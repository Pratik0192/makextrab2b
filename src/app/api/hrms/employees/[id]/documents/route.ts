import { EmployeeDocumentType } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { deleteHrmsDocumentAsset, uploadHrmsDocument, uploadHrmsProfilePhoto } from "@/lib/cloudinary";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth; const { id } = await params;
  const form = await request.formData(); const file = form.get("file"); const type = String(form.get("type") || "OTHER");
  if (!(file instanceof File)) return NextResponse.json({ error: "Choose a document file." }, { status: 400 });
  if (!Object.values(EmployeeDocumentType).includes(type as EmployeeDocumentType)) return NextResponse.json({ error: "Choose a valid document type." }, { status: 400 });
  const employee = await prisma.employee.findUnique({ where: { id }, select: { id: true } }); if (!employee) return NextResponse.json({ error: "Employee not found." }, { status: 404 });
  let uploaded: Awaited<ReturnType<typeof uploadHrmsDocument>> | null = null;
  try {
    uploaded = type === "PROFILE_PHOTO" ? await uploadHrmsProfilePhoto(file) : await uploadHrmsDocument(file);
    const item = await prisma.$transaction(async (tx) => {
      const document = await tx.employeeDocument.create({ data: { employeeId: id, type: type as EmployeeDocumentType, fileName: type === "PROFILE_PHOTO" ? "profile-photo.jpg" : file.name.slice(0, 255), mimeType: uploaded!.mimeType, bytes: uploaded!.bytes, providerFileId: uploaded!.providerFileId, uploadedById: auth.id } });
      if (type === "PROFILE_PHOTO") await tx.employee.update({ where: { id }, data: { profilePhotoDocumentId: document.id } });
      await tx.employeeLifecycleEvent.create({ data: { employeeId: id, actorId: auth.id, action: "EMPLOYEE_DOCUMENT_UPLOADED", details: { documentId: document.id, type } } });
      return { id: document.id, type: document.type, fileName: document.fileName, mimeType: document.mimeType, bytes: document.bytes, createdAt: document.createdAt };
    });
    return NextResponse.json({ item }, { status: 201 });
  } catch (error) { if (uploaded) await deleteHrmsDocumentAsset(uploaded.providerFileId).catch(() => undefined); return NextResponse.json({ error: error instanceof Error ? error.message : "Could not upload document." }, { status: 400 }); }
}
