import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { noStoreHeaders, requirePasswordManagerVault, requireSameOrigin } from "@/lib/password-manager-api";
import { decryptPasswordManagerSecret, encryptPasswordManagerSecret, passwordManagerEncryptionKeyIsValid } from "@/lib/password-manager-security";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, { params }: Context) {
  const auth = await requirePasswordManagerVault(request);
  if (auth instanceof NextResponse) return auth;
  if (!requireSameOrigin(request)) return NextResponse.json({ error: "Request origin could not be verified." }, { status: 403, headers: noStoreHeaders });
  if (!passwordManagerEncryptionKeyIsValid()) return NextResponse.json({ error: "Credential encryption is not configured." }, { status: 503, headers: noStoreHeaders });
  const { id } = await params;
  const body = await request.json().catch(() => null);
  const action = body && typeof body === "object" && !Array.isArray(body) ? body.action : null;
  if (action !== "reveal" && action !== "copy") return NextResponse.json({ error: "Specify a valid password retrieval action." }, { status: 400, headers: noStoreHeaders });
  try {
    const result = await prisma.$transaction(async (tx) => {
      const item = await tx.passwordManagerEntry.findUnique({ where: { id }, select: { id: true, password: true } });
      if (!item) return null;
      const decrypted = decryptPasswordManagerSecret(item.password);
      if (decrypted.legacyPlaintext) await tx.passwordManagerEntry.update({ where: { id }, data: { password: encryptPasswordManagerSecret(decrypted.value) } });
      await tx.passwordManagerAuditEvent.create({ data: { actorId: auth.id, credentialEntryId: id, action: action === "reveal" ? "PASSWORD_REVEALED" : "PASSWORD_COPY_RETRIEVED" } });
      return decrypted.value;
    });
    if (result === null) return NextResponse.json({ error: "Password entry not found." }, { status: 404, headers: noStoreHeaders });
    return NextResponse.json({ password: result }, { headers: noStoreHeaders });
  } catch {
    return NextResponse.json({ error: "Password could not be retrieved. Verify encryption configuration." }, { status: 500, headers: noStoreHeaders });
  }
}
