import { NextRequest, NextResponse } from "next/server";
import { isAuthFailure, requireSuperAdmin } from "@/lib/admin-api";
import { AUTH_COOKIE_NAME } from "@/lib/auth";
import { noStoreHeaders } from "@/lib/password-manager-api";
import { PASSWORD_MANAGER_VAULT_COOKIE, verifyPasswordManagerVaultToken } from "@/lib/password-manager-vault";
import { configuredPasswordManagerPin, passwordManagerEncryptionKeyIsValid } from "@/lib/password-manager-security";

export async function GET(request: NextRequest) {
  const auth = await requireSuperAdmin(request);
  if (isAuthFailure(auth)) return auth;
  const appToken = request.cookies.get(AUTH_COOKIE_NAME)?.value;
  const vaultToken = request.cookies.get(PASSWORD_MANAGER_VAULT_COOKIE)?.value;
  let configured = passwordManagerEncryptionKeyIsValid();
  try { configuredPasswordManagerPin(); } catch { configured = false; }
  const unlocked = Boolean(configured && appToken && vaultToken && verifyPasswordManagerVaultToken(vaultToken, auth.id, appToken));
  return NextResponse.json({ unlocked, configurationReady: configured }, { headers: noStoreHeaders });
}
