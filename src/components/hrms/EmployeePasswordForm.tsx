"use client";

import { useState } from "react";
import api from "@/lib/axios";
import { validatePasswordStrength } from "@/lib/password-policy";
import { toast } from "sonner";

export default function EmployeePasswordForm({ employeeId, disabled = false }: { employeeId: string; disabled?: boolean }) {
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || disabled) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const password = String(data.get("password") || "");
    const confirmPassword = String(data.get("confirmPassword") || "");
    if (password !== confirmPassword) { toast.error("Passwords do not match."); return; }
    const passwordError = validatePasswordStrength(password);
    if (passwordError) { toast.error(passwordError); return; }
    setBusy(true);
    try {
      await api.post(`/api/hrms/employees/${employeeId}/password`, { password, confirmPassword });
      form.reset();
      toast.success("Employee password updated.");
    } catch (error) {
      const message = (error as { response?: { data?: { error?: string } } }).response?.data?.error;
      toast.error(message || "Could not update the employee password.");
    } finally { setBusy(false); }
  }
  return <form onSubmit={submit} className="mt-4 grid gap-3 sm:max-w-xl sm:grid-cols-2">
    <label className="text-sm">New password<input required name="password" type={visible ? "text" : "password"} autoComplete="new-password" minLength={12} maxLength={128} className="mt-1 w-full rounded-md border px-3 py-2" disabled={disabled || busy}/></label>
    <label className="text-sm">Confirm password<input required name="confirmPassword" type={visible ? "text" : "password"} autoComplete="new-password" minLength={12} maxLength={128} className="mt-1 w-full rounded-md border px-3 py-2" disabled={disabled || busy}/></label>
    <p className="text-xs text-slate-500 sm:col-span-2">Use 12–128 characters with uppercase, lowercase, a number, and a symbol. The current password is never shown.</p>
    <div className="flex items-center gap-3 sm:col-span-2"><button type="button" className="text-sm text-[#7f303a] underline" onClick={() => setVisible((value) => !value)} disabled={disabled || busy}>{visible ? "Hide passwords" : "Show passwords"}</button><button type="submit" className="rounded-md bg-[#572b30] px-4 py-2 text-sm font-medium text-white disabled:opacity-50" disabled={disabled || busy}>{busy ? "Updating…" : "Update password"}</button></div>
  </form>;
}
