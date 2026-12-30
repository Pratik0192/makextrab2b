import { NextRequest, NextResponse } from "next/server";
import { isAuthFailure, requireSuperAdmin } from "@/lib/admin-api";
import { AUTH_COOKIE_NAME } from "@/lib/auth";
import { auditPasswordManager, clearPinFailures, getPinLockout, noStoreHeaders, recordFailedPin, requireSameOrigin } from "@/lib/password-manager-api";
import { comparePasswordManagerPin, configuredPasswordManagerPin, passwordManagerEncryptionKeyIsValid } from "@/lib/password-manager-security";
import { createPasswordManagerVaultToken, PASSWORD_MANAGER_VAULT_COOKIE, passwordManagerVaultCookieOptions } from "@/lib/password-manager-vault";

export async function POST(request: NextRequest) {
  const auth = await requireSuperAdmin(request);
  if (isAuthFailure(auth)) return auth;
  if (!requireSameOrigin(request)) return NextResponse.json({ error: "Request origin could not be verified." }, { status: 403, headers: noStoreHeaders });
  const lockedFor = await getPinLockout(request, auth.id);
  if (lockedFor > 0) return NextResponse.json({ error: "Too many incorrect PIN attempts. Try again after the temporary lockout.", retryAfterSeconds: lockedFor }, { status: 429, headers: { ...noStoreHeaders, "Retry-After": String(lockedFor) } });
  let expected: string;
  try { expected = configuredPasswordManagerPin(); }
  catch { return NextResponse.json({ error: "Password Manager PIN is not configured correctly." }, { status: 503, headers: noStoreHeaders }); }
  if (!passwordManagerEncryptionKeyIsValid()) return NextResponse.json({ error: "Password Manager encryption is not configured." }, { status: 503, headers: noStoreHeaders });
  const body = await request.json().catch(() => null);
  const pin = body && typeof body === "object" && !Array.isArray(body) && typeof body.pin === "string" ? body.pin : "";
  if (!/^\d{6}$/.test(pin) || !comparePasswordManagerPin(pin, expected)) {
    const retryAfterSeconds = await recordFailedPin(request, auth.id);
    await auditPasswordManager(auth.id, retryAfterSeconds > 0 ? "PIN_LOCKED" : "PIN_FAILED");
    if (retryAfterSeconds > 0) return NextResponse.json({ error: "Too many incorrect PIN attempts. Try again after the temporary lockout.", retryAfterSeconds }, { status: 429, headers: { ...noStoreHeaders, "Retry-After": String(retryAfterSeconds) } });
    return NextResponse.json({ error: "The security PIN is incorrect." }, { status: 401, headers: noStoreHeaders });
  }
  const appToken = request.cookies.get(AUTH_COOKIE_NAME)?.value;
  if (!appToken) return NextResponse.json({ error: "A valid Super Admin session is required." }, { status: 401, headers: noStoreHeaders });
  await clearPinFailures(request, auth.id);
  await auditPasswordManager(auth.id, "VAULT_UNLOCKED");
  const response = NextResponse.json({ success: true }, { headers: noStoreHeaders });
  response.cookies.set(PASSWORD_MANAGER_VAULT_COOKIE, createPasswordManagerVaultToken(auth.id, appToken), passwordManagerVaultCookieOptions());
  return response;
}
