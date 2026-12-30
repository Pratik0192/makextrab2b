import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { noStoreHeaders, requirePasswordManagerVault, requireSameOrigin } from "@/lib/password-manager-api";
import { encryptPasswordManagerSecret, normalizePasswordManagerEmail, passwordManagerEncryptionKeyIsValid } from "@/lib/password-manager-security";

export async function GET(request: NextRequest) {
  const auth = await requirePasswordManagerVault(request);
  if (auth instanceof NextResponse) return auth;
  const query = (request.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 254);
  try {
    const where = query ? { OR: [{ name: { contains: query, mode: "insensitive" as const } }, { email: { contains: query, mode: "insensitive" as const } }] } : undefined;
    const [items, total] = await Promise.all([
      prisma.passwordManagerEntry.findMany({ where, orderBy: { name: "asc" }, select: { id: true, name: true, email: true, createdAt: true, updatedAt: true } }),
      prisma.passwordManagerEntry.count(),
    ]);
    return NextResponse.json({ items, total }, { headers: noStoreHeaders });
  } catch {
    return NextResponse.json({ error: "Password entries could not be retrieved." }, { status: 500, headers: noStoreHeaders });
  }
}

export async function POST(request: NextRequest) {
  const auth = await requirePasswordManagerVault(request);
  if (auth instanceof NextResponse) return auth;
  if (!requireSameOrigin(request)) return NextResponse.json({ error: "Request origin could not be verified." }, { status: 403, headers: noStoreHeaders });
  if (!passwordManagerEncryptionKeyIsValid()) return NextResponse.json({ error: "Credential encryption is not configured." }, { status: 503, headers: noStoreHeaders });
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "Invalid request." }, { status: 400, headers: noStoreHeaders });
  const input = body as Record<string, unknown>;
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const password = typeof input.password === "string" ? input.password : "";
  if (!name || name.length > 120) return NextResponse.json({ error: "Provide a valid service or account name (maximum 120 characters)." }, { status: 400, headers: noStoreHeaders });
  if (!password || password.length > 4096) return NextResponse.json({ error: "Provide a valid password." }, { status: 400, headers: noStoreHeaders });
  let email: string | null;
  try { email = normalizePasswordManagerEmail(input.email); } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Enter a valid email address." }, { status: 400, headers: noStoreHeaders }); }
  try {
    const entry = await prisma.$transaction(async (tx) => {
      const created = await tx.passwordManagerEntry.create({ data: { name, email, password: encryptPasswordManagerSecret(password) }, select: { id: true, name: true, email: true, createdAt: true, updatedAt: true } });
      await tx.passwordManagerAuditEvent.create({ data: { actorId: auth.id, credentialEntryId: created.id, action: "CREDENTIAL_CREATED" } });
      return created;
    });
    return NextResponse.json(entry, { status: 201, headers: noStoreHeaders });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return NextResponse.json({ error: "An entry with this name already exists." }, { status: 409, headers: noStoreHeaders });
    return NextResponse.json({ error: "Password entry could not be created." }, { status: 500, headers: noStoreHeaders });
  }
}
