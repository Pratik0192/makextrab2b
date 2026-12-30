import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { noStoreHeaders, requirePasswordManagerVault, requireSameOrigin } from "@/lib/password-manager-api";
import { encryptPasswordManagerSecret, normalizePasswordManagerEmail, passwordManagerEncryptionKeyIsValid } from "@/lib/password-manager-security";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, { params }: Context) {
  const auth = await requirePasswordManagerVault(request);
  if (auth instanceof NextResponse) return auth;
  if (!requireSameOrigin(request)) return NextResponse.json({ error: "Request origin could not be verified." }, { status: 403, headers: noStoreHeaders });
  const { id } = await params;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "Invalid request." }, { status: 400, headers: noStoreHeaders });
  const input = body as Record<string, unknown>;
  const current = await prisma.passwordManagerEntry.findUnique({ where: { id }, select: { id: true, name: true, email: true } });
  if (!current) return NextResponse.json({ error: "Password entry not found." }, { status: 404, headers: noStoreHeaders });
  const name = input.name === undefined ? current.name : typeof input.name === "string" ? input.name.trim() : "";
  if (!name || name.length > 120) return NextResponse.json({ error: "Provide a valid service or account name (maximum 120 characters)." }, { status: 400, headers: noStoreHeaders });
  if (input.password !== undefined && (typeof input.password !== "string" || !input.password || input.password.length > 4096)) return NextResponse.json({ error: "Provide a valid replacement password." }, { status: 400, headers: noStoreHeaders });
  if (typeof input.password === "string" && !passwordManagerEncryptionKeyIsValid()) return NextResponse.json({ error: "Credential encryption is not configured." }, { status: 503, headers: noStoreHeaders });
  let email = current.email;
  if (Object.hasOwn(input, "email")) {
    try { email = normalizePasswordManagerEmail(input.email); } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Enter a valid email address." }, { status: 400, headers: noStoreHeaders }); }
  }
  try {
    const updated = await prisma.$transaction(async (tx) => {
      const result = await tx.passwordManagerEntry.update({ where: { id }, data: { name, email, ...(typeof input.password === "string" ? { password: encryptPasswordManagerSecret(input.password) } : {}) }, select: { id: true, name: true, email: true, createdAt: true, updatedAt: true } });
      await tx.passwordManagerAuditEvent.create({ data: { actorId: auth.id, credentialEntryId: id, action: "CREDENTIAL_UPDATED" } });
      return result;
    });
    return NextResponse.json(updated, { headers: noStoreHeaders });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return NextResponse.json({ error: "An entry with this name already exists." }, { status: 409, headers: noStoreHeaders });
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") return NextResponse.json({ error: "Password entry not found." }, { status: 404, headers: noStoreHeaders });
    return NextResponse.json({ error: "Password entry could not be updated." }, { status: 500, headers: noStoreHeaders });
  }
}

export async function DELETE(request: NextRequest, { params }: Context) {
  const auth = await requirePasswordManagerVault(request);
  if (auth instanceof NextResponse) return auth;
  if (!requireSameOrigin(request)) return NextResponse.json({ error: "Request origin could not be verified." }, { status: 403, headers: noStoreHeaders });
  const { id } = await params;
  try {
    await prisma.$transaction(async (tx) => {
      const current = await tx.passwordManagerEntry.findUnique({ where: { id }, select: { id: true } });
      if (!current) throw new Error("NOT_FOUND");
      await tx.passwordManagerAuditEvent.create({ data: { actorId: auth.id, credentialEntryId: id, action: "CREDENTIAL_DELETED" } });
      await tx.passwordManagerEntry.delete({ where: { id } });
    });
    return NextResponse.json({ success: true }, { headers: noStoreHeaders });
  } catch (error) {
    if (error instanceof Error && error.message === "NOT_FOUND") return NextResponse.json({ error: "Password entry not found." }, { status: 404, headers: noStoreHeaders });
    return NextResponse.json({ error: "Password entry could not be deleted." }, { status: 500, headers: noStoreHeaders });
  }
}
