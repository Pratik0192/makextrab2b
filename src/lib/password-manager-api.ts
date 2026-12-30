import { createHmac } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { isAuthFailure, requireSuperAdmin } from "@/lib/admin-api";
import { AUTH_COOKIE_NAME } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PASSWORD_MANAGER_VAULT_COOKIE, verifyPasswordManagerVaultToken } from "@/lib/password-manager-vault";

export const noStoreHeaders = { "Cache-Control": "no-store, private, max-age=0", Pragma: "no-cache", Vary: "Cookie" };

export async function requirePasswordManagerVault(request: NextRequest) {
  const user = await requireSuperAdmin(request);
  if (isAuthFailure(user)) return user;
  const appToken = request.cookies.get(AUTH_COOKIE_NAME)?.value;
  const vaultToken = request.cookies.get(PASSWORD_MANAGER_VAULT_COOKIE)?.value;
  if (!appToken || !vaultToken || !verifyPasswordManagerVaultToken(vaultToken, user.id, appToken)) {
    return NextResponse.json({ error: "Unlock the Password Manager vault to continue." }, { status: 423, headers: noStoreHeaders });
  }
  return user;
}

export function requireSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try { return new URL(origin).origin === new URL(request.url).origin; } catch { return false; }
}

function pinAttemptIds(request: NextRequest, userId: string): string[] {
  const ip = request.headers.get("x-real-ip")?.trim() || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("PIN attempt protection is unavailable.");
  return [
    createHmac("sha256", secret).update(`account\u0000${userId}`).digest("hex"),
    createHmac("sha256", secret).update(`ip\u0000${ip}`).digest("hex"),
  ];
}

export async function getPinLockout(request: NextRequest, userId: string): Promise<number> {
  const buckets = await prisma.passwordManagerPinAttempt.findMany({ where: { id: { in: pinAttemptIds(request, userId) } }, select: { lockedUntil: true } });
  return Math.max(0, ...buckets.map((bucket) => bucket.lockedUntil ? Math.ceil((bucket.lockedUntil.getTime() - Date.now()) / 1000) : 0));
}

export async function recordFailedPin(request: NextRequest, userId: string): Promise<number> {
  const now = new Date();
  const windowStart = new Date(now.getTime() - 15 * 60 * 1000);
  const lockUntil = new Date(now.getTime() + 15 * 60 * 1000);
  let retryAfter = 0;
  for (const id of pinAttemptIds(request, userId)) {
    const rows = await prisma.$queryRaw<Array<{ failedAttempts: number; lockedUntil: Date | null }>>`
      INSERT INTO "PasswordManagerPinAttempt" ("id", "failedAttempts", "windowStartedAt", "lockedUntil", "updatedAt")
      VALUES (${id}, 1, ${now}, NULL, ${now})
      ON CONFLICT ("id") DO UPDATE SET
        "failedAttempts" = CASE WHEN "PasswordManagerPinAttempt"."lockedUntil" > ${now} THEN "PasswordManagerPinAttempt"."failedAttempts" WHEN "PasswordManagerPinAttempt"."windowStartedAt" <= ${windowStart} THEN 1 ELSE "PasswordManagerPinAttempt"."failedAttempts" + 1 END,
        "windowStartedAt" = CASE WHEN "PasswordManagerPinAttempt"."lockedUntil" > ${now} THEN "PasswordManagerPinAttempt"."windowStartedAt" WHEN "PasswordManagerPinAttempt"."windowStartedAt" <= ${windowStart} THEN ${now} ELSE "PasswordManagerPinAttempt"."windowStartedAt" END,
        "lockedUntil" = CASE WHEN "PasswordManagerPinAttempt"."lockedUntil" > ${now} THEN "PasswordManagerPinAttempt"."lockedUntil" WHEN "PasswordManagerPinAttempt"."windowStartedAt" > ${windowStart} AND "PasswordManagerPinAttempt"."failedAttempts" >= 4 THEN ${lockUntil} ELSE NULL END,
        "updatedAt" = ${now}
      RETURNING "failedAttempts", "lockedUntil"`;
    const row = rows[0];
    if (row?.lockedUntil) retryAfter = Math.max(retryAfter, Math.ceil((row.lockedUntil.getTime() - Date.now()) / 1000));
  }
  return Math.max(0, retryAfter);
}

export async function clearPinFailures(request: NextRequest, userId: string): Promise<void> {
  await prisma.passwordManagerPinAttempt.deleteMany({ where: { id: { in: pinAttemptIds(request, userId) } } });
}

export async function auditPasswordManager(actorId: string, action: string, credentialEntryId?: string): Promise<void> {
  await prisma.passwordManagerAuditEvent.create({ data: { actorId, action, credentialEntryId: credentialEntryId ?? null } });
}
