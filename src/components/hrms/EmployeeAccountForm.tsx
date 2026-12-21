"use client";

import { useState } from "react";
import api from "@/lib/axios";
import { EMPLOYEE_LOGIN_ROLES, validateEmployeeAccountInput } from "@/lib/hrms/employee-account";
import { toast } from "sonner";

type ExistingUser = { id: string; firstName: string; lastName: string; email: string; role: string };
const inputClass = "w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm";

export default function EmployeeAccountForm({ employeeId, employeeEmail, users, onSaved }: { employeeId: string; employeeEmail: string | null; users: ExistingUser[]; onSaved: () => void }) {
  const [mode, setMode] = useState<"create" | "link">("create");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const data = Object.fromEntries(form);
    const error = validateEmployeeAccountInput({ mode, email: data.email || employeeEmail, role: data.role, password: data.password, confirmPassword: data.confirmPassword, userId: data.userId });
    if (error) { toast.error(error); return; }
    setBusy(true);
    try {
      await api.post(`/api/hrms/employees/${employeeId}/account`, { ...data, mode });
      toast.success(mode === "create" ? "Login account created and linked." : "Existing user linked without changing its password.");
      onSaved();
    } catch (requestError) {
      const message = (requestError as { response?: { data?: { error?: string } } }).response?.data?.error;
      toast.error(message || "Could not configure the employee login account.");
    } finally { setBusy(false); }
  }
  return <form onSubmit={submit} className="mt-4 space-y-3 rounded-md border p-3">
    <label className="block text-sm">Account setup mode<select name="mode" value={mode} onChange={(event) => setMode(event.target.value as "create" | "link")} className={`${inputClass} mt-1`} disabled={busy}><option value="create">Create a new login account</option><option value="link">Link an existing application user</option></select></label>
    {mode === "link" ? <label className="block text-sm">Existing internal user<select required name="userId" className={`${inputClass} mt-1`} disabled={busy}><option value="">Choose a user</option>{users.map((user) => <option key={user.id} value={user.id}>{user.firstName} {user.lastName} · {user.email} ({user.role.replaceAll("_", " ")})</option>)}</select><span className="mt-1 block text-xs text-slate-500">The existing password and role are preserved.</span></label> : <div className="grid gap-3 sm:grid-cols-2">
      <label className="text-sm">Login email<input required name="email" type="email" defaultValue={employeeEmail || ""} autoComplete="username" className={inputClass} disabled={busy}/></label>
      <label className="text-sm">User role<select required name="role" className={inputClass} disabled={busy}>{EMPLOYEE_LOGIN_ROLES.map((role) => <option key={role} value={role}>{role.replaceAll("_", " ")}</option>)}</select></label>
      <label className="text-sm">Initial password<input required name="password" type={showPassword ? "text" : "password"} autoComplete="new-password" minLength={12} maxLength={128} className={inputClass} disabled={busy}/></label>
      <label className="text-sm">Confirm password<input required name="confirmPassword" type={showPassword ? "text" : "password"} autoComplete="new-password" minLength={12} maxLength={128} className={inputClass} disabled={busy}/></label>
      <p className="text-xs text-slate-500 sm:col-span-2">Use 12–128 characters with uppercase, lowercase, a number, and a symbol.</p>
      <button type="button" className="justify-self-start text-sm text-[#7f303a] underline" disabled={busy} onClick={() => setShowPassword((visible) => !visible)}>{showPassword ? "Hide passwords" : "Show passwords"}</button>
    </div>}
    <button type="submit" disabled={busy} className="rounded-md bg-[#572b30] px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{busy ? "Saving…" : mode === "create" ? "Create and link login" : "Link existing user"}</button>
  </form>;
}
