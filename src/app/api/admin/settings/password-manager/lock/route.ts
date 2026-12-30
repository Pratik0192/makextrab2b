import { NextRequest, NextResponse } from "next/server";
import { isAuthFailure, requireSuperAdmin } from "@/lib/admin-api";
import { auditPasswordManager, noStoreHeaders, requireSameOrigin } from "@/lib/password-manager-api";
import { PASSWORD_MANAGER_VAULT_COOKIE, passwordManagerVaultCookieOptions } from "@/lib/password-manager-vault";

export async function POST(request: NextRequest) {
  const auth = await requireSuperAdmin(request);
  if (isAuthFailure(auth)) return auth;
  if (!requireSameOrigin(request)) return NextResponse.json({ error: "Request origin could not be verified." }, { status: 403, headers: noStoreHeaders });
  const response = NextResponse.json({ success: true }, { headers: noStoreHeaders });
  response.cookies.set(PASSWORD_MANAGER_VAULT_COOKIE, "", { ...passwordManagerVaultCookieOptions(), maxAge: 0 });
  try { await auditPasswordManager(auth.id, "VAULT_LOCKED"); }
  catch {
    const failed = NextResponse.json({ error: "Vault was locked, but its audit event could not be recorded." }, { status: 500, headers: noStoreHeaders });
    failed.cookies.set(PASSWORD_MANAGER_VAULT_COOKIE, "", { ...passwordManagerVaultCookieOptions(), maxAge: 0 });
    return failed;
  }
  return response;
}
