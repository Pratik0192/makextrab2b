"use client";

import { useCallback, useEffect, useState } from "react";
import api from "@/lib/axios";
import { toast } from "sonner";

type User = { id: string; firstName: string; lastName: string; email: string };
type Permission = { id: string; userId: string; grantedAt: string; revokedAt: string | null; reason: string; revokedReason: string | null; user: User; grantedBy: User; revokedBy: User | null };
const field = "rounded-md border border-slate-300 bg-white px-3 py-2 text-sm";
const err = (error: unknown) => (error as { response?: { data?: { error?: string } } })?.response?.data?.error || "Could not update payroll permissions.";

export default function PayrollPaymentPermissions() {
  const [accounts, setAccounts] = useState<User[]>([]); const [permissions, setPermissions] = useState<Permission[]>([]); const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { try { const response = await api.get("/api/hrms/payroll/payment-permissions", { headers: { "Cache-Control": "no-store" } }); setAccounts(response.data.accounts); setPermissions(response.data.permissions); } catch (error) { toast.error(err(error)); } }, []);
  useEffect(() => { void load(); }, [load]);
  async function grant(event: React.FormEvent<HTMLFormElement>) { event.preventDefault(); if (busy) return; const form = event.currentTarget; const data = new FormData(form); setBusy(true); try { await api.post("/api/hrms/payroll/payment-permissions", { userId: data.get("userId"), reason: data.get("reason") }); toast.success("Payroll payment access granted."); await load(); form.reset(); } catch (error) { toast.error(err(error)); } finally { setBusy(false); } }
  async function revoke(permission: Permission) { const reason = window.prompt(`Reason for revoking access for ${permission.user.email}:`); if (!reason || reason.trim().length < 5) return; setBusy(true); try { await api.patch(`/api/hrms/payroll/payment-permissions/${permission.id}`, { action: "revoke", reason: reason.trim() }); toast.success("Payroll payment access revoked."); await load(); } catch (error) { toast.error(err(error)); } finally { setBusy(false); } }
  const active = new Set(permissions.filter((permission) => !permission.revokedAt).map((permission) => permission.userId));
  return <section className="space-y-3 rounded-lg border bg-white p-4"><h2 className="font-semibold">Accounts payment access</h2><p className="text-sm text-slate-500">Only active Accounts users explicitly listed here can record payments. This does not grant approval, finalisation, calculation or reversal access.</p><form onSubmit={(event) => void grant(event)} className="grid gap-2 sm:grid-cols-[1fr_2fr_auto]"><select className={field} name="userId" required defaultValue=""><option value="" disabled>Select Accounts user</option>{accounts.filter((account) => !active.has(account.id)).map((account) => <option key={account.id} value={account.id}>{account.firstName} {account.lastName} · {account.email}</option>)}</select><input className={field} name="reason" required minLength={5} maxLength={500} placeholder="Reason for granting access"/><button disabled={busy} className="rounded-md bg-[#572b30] px-3 py-2 text-sm text-white disabled:opacity-50">Grant permission</button></form><div className="divide-y">{permissions.map((permission) => <div key={permission.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"><p>{permission.user.firstName} {permission.user.lastName} · {permission.user.email}<small className="block text-slate-500">Granted {new Date(permission.grantedAt).toLocaleDateString("en-IN")} by {permission.grantedBy.firstName} {permission.grantedBy.lastName} · {permission.reason}{permission.revokedAt ? ` · Revoked by ${permission.revokedBy?.firstName ?? ""} ${permission.revokedBy?.lastName ?? ""}: ${permission.revokedReason}` : ""}</small></p>{!permission.revokedAt && <button disabled={busy} onClick={() => void revoke(permission)} className="rounded border border-rose-300 px-3 py-1 text-rose-700 disabled:opacity-50">Revoke</button>}</div>)}</div></section>;
}


