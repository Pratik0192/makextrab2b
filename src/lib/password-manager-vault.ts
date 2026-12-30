import { createHash, timingSafeEqual } from "node:crypto";
import jwt from "jsonwebtoken";

export const PASSWORD_MANAGER_VAULT_COOKIE = "nextra_password_manager_vault";
const ISSUER = "nextra-password-manager-vault";

function jwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret || Buffer.byteLength(secret, "utf8") < 32) throw new Error("Vault session signing is unavailable.");
  return secret;
}

export function passwordManagerUnlockSeconds(): number {
  const value = Number(process.env.PASSWORD_MANAGER_UNLOCK_SECONDS ?? "600");
  return Number.isInteger(value) && value >= 60 && value <= 600 ? value : 600;
}

function sessionFingerprint(authToken: string): string {
  return createHash("sha256").update(authToken).digest("hex");
}

export function createPasswordManagerVaultToken(userId: string, authToken: string): string {
  return jwt.sign({ session: sessionFingerprint(authToken), scope: "password-manager" }, jwtSecret(), {
    subject: userId,
    issuer: ISSUER,
    audience: "nextra-admin-password-manager",
    expiresIn: passwordManagerUnlockSeconds(),
  });
}

export function verifyPasswordManagerVaultToken(token: string, userId: string, authToken: string): boolean {
  try {
    const claims = jwt.verify(token, jwtSecret(), { issuer: ISSUER, audience: "nextra-admin-password-manager" });
    if (typeof claims === "string" || claims.sub !== userId || claims.scope !== "password-manager" || typeof claims.session !== "string") return false;
    const expected = Buffer.from(sessionFingerprint(authToken), "utf8");
    const actual = Buffer.from(claims.session, "utf8");
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

export function passwordManagerVaultCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict" as const,
    path: "/api/admin/settings/password-manager",
    maxAge: passwordManagerUnlockSeconds(),
  };
}
