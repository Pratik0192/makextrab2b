"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy, Eye, EyeOff, KeyRound, Lock, LockKeyhole, Mail, Pencil, Plus, Search, ShieldCheck, Trash2, X } from "lucide-react";
import { toast } from "sonner";

type Credential = { id: string; name: string; email: string | null; createdAt: string; updatedAt: string };
type FormState = { name: string; email: string; password: string };
type VaultMode = "checking" | "locked" | "unlocked" | "error";
const emptyForm: FormState = { name: "", email: "", password: "" };
const inputClass = "mt-1 h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none transition focus:border-[#8f364b] focus:ring-2 focus:ring-[#8f364b]/15";

async function responseBody(response: Response) {
  return response.json().catch(() => ({})) as Promise<Record<string, unknown>>;
}

function errorMessage(data: Record<string, unknown>, fallback: string) {
  return typeof data.error === "string" ? data.error : fallback;
}

export default function PasswordManagerPage() {
  const [mode, setMode] = useState<VaultMode>("checking");
  const [configurationReady, setConfigurationReady] = useState(true);
  const [pageError, setPageError] = useState("");
  const [pin, setPin] = useState("");
  const [pinBusy, setPinBusy] = useState(false);
  const [pinError, setPinError] = useState("");
  const pinRefs = useRef<Array<HTMLInputElement | null>>([]);
  const pinSubmitting = useRef(false);
  const formSubmitting = useRef(false);
  const lockGeneration = useRef(0);
  const [rows, setRows] = useState<Credential[]>([]);
  const [savedCount, setSavedCount] = useState(0);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Credential | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Credential | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [showFormPassword, setShowFormPassword] = useState(false);
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const revealTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  const clearSecrets = useCallback(() => {
    Object.values(revealTimers.current).forEach(clearTimeout);
    revealTimers.current = {};
    setRevealed({});
    setForm((current) => ({ ...current, password: "" }));
    setShowFormPassword(false);
  }, []);

  const loadStatus = useCallback(async () => {
    setMode("checking");
    setPageError("");
    try {
      const response = await fetch("/api/admin/settings/password-manager/status", { cache: "no-store" });
      const data = await responseBody(response);
      if (!response.ok) throw new Error(errorMessage(data, "Password Manager access could not be checked."));
      setConfigurationReady(data.configurationReady === true);
      setMode(data.unlocked === true ? "unlocked" : "locked");
    } catch (error) {
      setMode("error");
      setPageError(error instanceof Error ? error.message : "Password Manager access could not be checked.");
    }
  }, []);

  const load = useCallback(async (query: string) => {
    setLoading(true);
    try {
      const response = await fetch(`/api/admin/settings/password-manager?q=${encodeURIComponent(query)}`, { cache: "no-store" });
      const data = await responseBody(response);
      if (response.status === 423) {
        clearSecrets();
        setMode("locked");
        setRows([]);
        setSavedCount(0);
        return;
      }
      if (!response.ok) throw new Error(errorMessage(data, "Could not load saved credentials."));
      setRows(Array.isArray(data.items) ? data.items as Credential[] : []);
      setSavedCount(typeof data.total === "number" ? data.total : 0);
    } catch (error) {
      setPageError(error instanceof Error ? error.message : "Could not load saved credentials.");
    } finally {
      setLoading(false);
    }
  }, [clearSecrets]);

  useEffect(() => { void loadStatus(); }, [loadStatus]);
  useEffect(() => {
    if (mode !== "unlocked") return;
    const verifyAccess = async () => {
      try {
        const response = await fetch("/api/admin/settings/password-manager/status", { cache: "no-store" });
        const data = await responseBody(response);
        if (!response.ok || data.unlocked !== true) {
          lockGeneration.current += 1;
          clearSecrets(); setRows([]); setOpen(false); setDeleteTarget(null); setMode("locked");
        }
      } catch {
        lockGeneration.current += 1;
        clearSecrets(); setRows([]); setMode("error"); setPageError("Vault authorization could not be verified. Unlock again after restoring the connection.");
      }
    };
    const timer = setInterval(() => { void verifyAccess(); }, 15_000);
    return () => clearInterval(timer);
  }, [mode, clearSecrets]);
  useEffect(() => {
    if (mode !== "unlocked") return;
    const timer = setTimeout(() => { void load(search); }, 220);
    return () => clearTimeout(timer);
  }, [mode, search, load]);
  useEffect(() => {
    const clearOnHidden = () => { if (document.visibilityState === "hidden") clearSecrets(); };
    document.addEventListener("visibilitychange", clearOnHidden);
    return () => { document.removeEventListener("visibilitychange", clearOnHidden); clearSecrets(); };
  }, [clearSecrets]);

  const submitPin = async (event?: React.FormEvent, pinValue = pin) => {
    event?.preventDefault();
    if (pinValue.length !== 6 || pinSubmitting.current) return;
    pinSubmitting.current = true;
    setPinBusy(true);
    setPinError("");
    try {
      const response = await fetch("/api/admin/settings/password-manager/unlock", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pin: pinValue }), cache: "no-store",
      });
      const data = await responseBody(response);
      if (!response.ok) {
        const retry = typeof data.retryAfterSeconds === "number" ? ` About ${Math.max(1, Math.ceil(data.retryAfterSeconds / 60))} minute(s) remain.` : "";
        throw new Error(`${errorMessage(data, "Vault verification failed.")}${retry}`);
      }
      setPin("");
      setMode("unlocked");
      setPageError("");
    } catch (error) {
      setPin("");
      setPinError(error instanceof Error ? error.message : "Vault verification failed.");
      requestAnimationFrame(() => pinRefs.current[0]?.focus());
    } finally { setPinBusy(false); pinSubmitting.current = false; }
  };

  const lockVault = async () => {
    lockGeneration.current += 1;
    clearSecrets();
    setRows([]);
    setSavedCount(0);
    setOpen(false);
    setEditing(null);
    setDeleteTarget(null);
    setForm(emptyForm);
    setMode("locked");
    try {
      const response = await fetch("/api/admin/settings/password-manager/lock", { method: "POST", cache: "no-store" });
      const data = await responseBody(response);
      if (!response.ok) toast.error(errorMessage(data, "Vault lock could not be confirmed."));
    } catch { toast.error("Vault lock could not be confirmed."); }
  };

  const start = (item?: Credential) => {
    clearSecrets();
    setEditing(item ?? null);
    setForm(item ? { name: item.name, email: item.email ?? "", password: "" } : { ...emptyForm });
    setOpen(true);
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (formSubmitting.current) return;
    const name = form.name.trim();
    if (!name || (!editing && !form.password)) { toast.error("Service name and a password are required for a new credential."); return; }
    formSubmitting.current = true;
    setBusy(true);
    try {
      const response = await fetch(editing ? `/api/admin/settings/password-manager/${editing.id}` : "/api/admin/settings/password-manager", {
        method: editing ? "PATCH" : "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email: form.email, ...(form.password ? { password: form.password } : {}) }), cache: "no-store",
      });
      const data = await responseBody(response);
      if (!response.ok) throw new Error(errorMessage(data, "Credential could not be saved."));
      toast.success(editing ? "Credential updated." : "Credential saved.");
      setOpen(false); setEditing(null); setForm(emptyForm); setShowFormPassword(false);
      await load(search);
    } catch (error) { toast.error(error instanceof Error ? error.message : "Credential could not be saved."); }
    finally { setBusy(false); formSubmitting.current = false; }
  };

  const remove = async () => {
    if (!deleteTarget || formSubmitting.current) return;
    formSubmitting.current = true;
    setBusy(true);
    try {
      const response = await fetch(`/api/admin/settings/password-manager/${deleteTarget.id}`, { method: "DELETE", cache: "no-store" });
      const data = await responseBody(response);
      if (!response.ok) throw new Error(errorMessage(data, "Credential could not be deleted."));
      toast.success("Credential deleted.");
      setDeleteTarget(null);
      setRevealed((current) => { const next = { ...current }; delete next[deleteTarget.id]; return next; });
      await load(search);
    } catch (error) { toast.error(error instanceof Error ? error.message : "Credential could not be deleted."); }
    finally { setBusy(false); formSubmitting.current = false; }
  };

  const retrieveSecret = async (item: Credential, action: "reveal" | "copy") => {
    const generation = lockGeneration.current;
    try {
      const response = await fetch(`/api/admin/settings/password-manager/${item.id}/secret`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }), cache: "no-store" });
      const data = await responseBody(response);
      if (!response.ok || typeof data.password !== "string") throw new Error(errorMessage(data, "Password could not be retrieved."));
      if (generation !== lockGeneration.current) return;
      if (action === "copy") {
        await navigator.clipboard.writeText(data.password);
        toast.success("Password copied to clipboard.");
      } else {
        const prior = revealTimers.current[item.id];
        if (prior) clearTimeout(prior);
        setRevealed((current) => ({ ...current, [item.id]: data.password as string }));
        revealTimers.current[item.id] = setTimeout(() => {
          setRevealed((current) => { const next = { ...current }; delete next[item.id]; return next; });
          delete revealTimers.current[item.id];
        }, 30_000);
      }
    } catch (error) { toast.error(error instanceof Error ? error.message : "Password could not be retrieved."); }
  };

  const toggleReveal = async (item: Credential) => {
    if (revealed[item.id] !== undefined) {
      if (revealTimers.current[item.id]) clearTimeout(revealTimers.current[item.id]);
      delete revealTimers.current[item.id];
      setRevealed((current) => { const next = { ...current }; delete next[item.id]; return next; });
      return;
    }
    await retrieveSecret(item, "reveal");
  };

  const copyEmail = async (email: string) => {
    try { await navigator.clipboard.writeText(email); toast.success("Email copied to clipboard."); }
    catch { toast.error("Could not copy the email address."); }
  };

  if (mode === "checking") return <main className="mx-auto grid min-h-[55vh] max-w-5xl place-items-center"><div className="flex items-center gap-3 text-sm text-slate-600"><span className="h-5 w-5 animate-spin rounded-full border-2 border-slate-200 border-t-[#8f364b]"/>Checking vault access…</div></main>;
  if (mode === "error") return <main className="mx-auto max-w-5xl"><div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800">{pageError}<button type="button" onClick={() => void loadStatus()} className="ml-3 font-semibold underline">Try again</button></div></main>;

  if (mode === "locked") return <main className="mx-auto grid min-h-[65vh] max-w-5xl place-items-center px-3 py-8">
    <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8" aria-labelledby="vault-title">
      <div className="mx-auto grid h-12 w-12 place-items-center rounded-xl bg-[#8f364b]/10 text-[#8f364b]"><LockKeyhole size={24}/></div>
      <p className="mt-5 text-center text-[11px] font-semibold tracking-[.2em] text-[#8f364b]">PRIVATE CREDENTIAL VAULT</p>
      <h1 id="vault-title" className="mt-2 text-center text-2xl font-semibold tracking-tight text-slate-900">Unlock Password Manager</h1>
      <p className="mt-2 text-center text-sm leading-6 text-slate-600">Enter your six-digit security PIN to access your saved credentials.</p>
      {!configurationReady && <p role="alert" className="mt-5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Vault security configuration is incomplete. Ask your administrator to configure the server-side PIN and encryption key.</p>}
      {pinError && <p role="alert" className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{pinError}</p>}
      <form onSubmit={(event) => void submitPin(event)} className="mt-6">
        <div className="flex justify-center gap-2.5" aria-label="Six digit security PIN">
          {Array.from({ length: 6 }, (_, index) => <input key={index} ref={(element) => { pinRefs.current[index] = element; }} aria-label={`PIN digit ${index + 1}`} inputMode="numeric" autoComplete={index === 0 ? "one-time-code" : "off"} type="password" maxLength={1} value={pin[index] ?? ""} disabled={pinBusy || !configurationReady} onChange={(event) => {
            const digit = event.target.value.replace(/\D/g, "").slice(-1);
            const next = `${pin.slice(0, index)}${digit}${pin.slice(index + 1)}`.slice(0, 6);
            setPin(next); setPinError(""); if (digit && index < 5) pinRefs.current[index + 1]?.focus(); if (next.length === 6) void submitPin(undefined, next);
          }} onPaste={(event) => {
            const pasted = event.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
            if (pasted) { event.preventDefault(); setPin(pasted); setPinError(""); pinRefs.current[Math.min(pasted.length, 5)]?.focus(); if (pasted.length === 6) void submitPin(undefined, pasted); }
          }} onKeyDown={(event) => {
            if (event.key === "Backspace" && !pin[index] && index > 0) { event.preventDefault(); const next = `${pin.slice(0, index - 1)}${pin.slice(index)}`; setPin(next); pinRefs.current[index - 1]?.focus(); }
            if (event.key === "ArrowLeft" && index > 0) { event.preventDefault(); pinRefs.current[index - 1]?.focus(); }
            if (event.key === "ArrowRight" && index < 5) { event.preventDefault(); pinRefs.current[index + 1]?.focus(); }
          }} className="h-12 w-10 rounded-lg border border-slate-300 bg-white text-center text-xl text-slate-900 outline-none focus:border-[#8f364b] focus:ring-2 focus:ring-[#8f364b]/20 disabled:bg-slate-100 sm:h-14 sm:w-12"/>)}
        </div>
        <button type="submit" disabled={pin.length !== 6 || pinBusy || !configurationReady} className="mt-6 inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#8f364b] px-4 text-sm font-semibold text-white transition hover:bg-[#762d3e] disabled:cursor-not-allowed disabled:bg-slate-400">{pinBusy ? <><span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white"/>Verifying…</> : <><Lock size={16}/>Unlock vault</>}</button>
      </form>
      <p className="mt-4 flex items-center justify-center gap-1.5 text-center text-xs text-slate-500"><ShieldCheck size={14}/>Protected by your administrator account and a private security PIN.</p>
    </section>
  </main>;

  return <main className="mx-auto max-w-7xl space-y-5">
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div><p className="text-[11px] font-semibold tracking-[.2em] text-[#8f364b]">COMPANY SETTINGS</p><h1 className="mt-1 text-3xl font-semibold tracking-tight text-slate-900">Password Manager</h1><p className="mt-1 text-sm text-slate-600">Manage private service and account credentials.</p></div>
      <div className="flex flex-wrap items-center gap-2"><button type="button" onClick={() => void lockVault()} className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 hover:bg-slate-50"><Lock size={15}/>Lock vault</button><button type="button" onClick={() => start()} className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#8f364b] px-4 text-sm font-semibold text-white hover:bg-[#762d3e]"><Plus size={16}/>Add password</button></div>
    </header>
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3"><p className="flex items-center gap-2 text-sm font-medium text-emerald-800"><ShieldCheck size={17}/>Vault unlocked</p><p className="text-sm text-emerald-800">{savedCount} saved {savedCount === 1 ? "credential" : "credentials"}</p></div>
    {pageError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{pageError}</p>}
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-200 p-4"><label className="flex h-10 max-w-lg items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 focus-within:border-[#8f364b] focus-within:ring-2 focus-within:ring-[#8f364b]/10"><Search size={16} className="shrink-0 text-slate-400"/><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by service, account name or email" className="h-full min-w-0 flex-1 bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400"/></label></div>
      <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500"><tr><th className="px-5 py-3">Service / account name</th><th className="px-5 py-3">Email</th><th className="px-5 py-3">Password</th><th className="px-5 py-3 text-right">Actions</th></tr></thead><tbody className="divide-y divide-slate-100">{loading ? <tr><td colSpan={4} className="px-5 py-12 text-center text-slate-500">Loading credentials…</td></tr> : rows.length === 0 ? <tr><td colSpan={4} className="px-5 py-12 text-center text-slate-500">{search ? "No matching credentials found." : "No saved credentials yet. Add a credential to get started."}</td></tr> : rows.map((item) => <tr key={item.id} className="hover:bg-slate-50/70"><td className="px-5 py-3.5"><div className="flex items-center gap-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-600"><KeyRound size={17}/></span><span className="font-medium text-slate-900">{item.name}</span></div></td><td className="px-5 py-3.5">{item.email ? <span className="inline-flex items-center gap-1.5 text-slate-700"><Mail size={14} className="text-slate-400"/>{item.email}<button type="button" aria-label={`Copy email for ${item.name}`} onClick={() => void copyEmail(item.email!)} className="ml-1 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><Copy size={14}/></button></span> : <span className="text-slate-400">Not provided</span>}</td><td className="px-5 py-3.5"><span className="font-mono text-slate-700">{revealed[item.id] ?? "••••••••••••"}</span></td><td className="px-5 py-3.5"><div className="flex justify-end gap-1"><button type="button" aria-label={revealed[item.id] !== undefined ? `Hide ${item.name} password` : `Reveal ${item.name} password`} onClick={() => void toggleReveal(item)} className="rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900">{revealed[item.id] !== undefined ? <EyeOff size={16}/> : <Eye size={16}/>}</button><button type="button" aria-label={`Copy ${item.name} password`} onClick={() => void retrieveSecret(item, "copy")} className="rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"><Copy size={16}/></button><button type="button" aria-label={`Edit ${item.name}`} onClick={() => start(item)} className="rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"><Pencil size={16}/></button><button type="button" aria-label={`Delete ${item.name}`} onClick={() => setDeleteTarget(item)} className="rounded-md p-2 text-rose-600 hover:bg-rose-50"><Trash2 size={16}/></button></div></td></tr>)}</tbody></table></div>
      <div className="border-t border-slate-200 px-5 py-3 text-xs text-slate-500">Showing {rows.length} {rows.length === 1 ? "result" : "results"} of {savedCount} saved credentials</div>
    </section>
    {open && <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-950/45 p-3 sm:p-5" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) { setOpen(false); setEditing(null); setForm(emptyForm); } }}><form role="dialog" aria-modal="true" aria-labelledby="credential-dialog-title" onSubmit={(event) => void save(event)} className="my-auto w-full max-w-lg space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-xl sm:p-6"><div className="flex items-start justify-between gap-4"><div><p className="text-[11px] font-semibold tracking-[.18em] text-[#8f364b]">PRIVATE CREDENTIAL VAULT</p><h2 id="credential-dialog-title" className="mt-1 text-xl font-semibold text-slate-900">{editing ? "Edit credential" : "Add credential"}</h2><p className="mt-1 text-sm text-slate-500">{editing ? "Leave the password empty to retain the saved password." : "Add service or account credentials."}</p></div><button type="button" aria-label="Close dialog" disabled={busy} onClick={() => { setOpen(false); setEditing(null); setForm(emptyForm); }} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-40"><X size={18}/></button></div><label className="block text-sm font-medium text-slate-700">Service / account name<input required maxLength={120} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="e.g. Company Email, Cloudflare" className={inputClass}/></label><label className="block text-sm font-medium text-slate-700">Email address <span className="font-normal text-slate-400">(optional)</span><input type="email" maxLength={254} value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} placeholder="name@example.com" className={inputClass}/></label><label className="block text-sm font-medium text-slate-700">{editing ? "Replacement password (optional)" : "Password"}<span className="relative mt-1 block"><input required={!editing} maxLength={4096} type={showFormPassword ? "text" : "password"} value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} autoComplete="new-password" placeholder={editing ? "Leave empty to keep the existing password" : "Enter password"} className={`${inputClass} pr-11`}/><button type="button" aria-label={showFormPassword ? "Hide password" : "Show password"} onClick={() => setShowFormPassword((value) => !value)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-900">{showFormPassword ? <EyeOff size={17}/> : <Eye size={17}/>}</button></span></label><div className="flex justify-end gap-2 border-t border-slate-100 pt-4"><button type="button" disabled={busy} onClick={() => { setOpen(false); setEditing(null); setForm(emptyForm); }} className="h-10 rounded-lg border border-slate-300 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">Cancel</button><button type="submit" disabled={busy} className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#8f364b] px-4 text-sm font-semibold text-white hover:bg-[#762d3e] disabled:bg-slate-400">{busy ? "Saving…" : <>{editing ? <Check size={15}/> : <Plus size={15}/>}{editing ? "Save changes" : "Save credential"}</>}</button></div></form></div>}
    {deleteTarget && <div className="fixed inset-0 z-[60] grid place-items-center bg-slate-950/45 p-4"><section role="alertdialog" aria-modal="true" aria-labelledby="delete-title" className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl"><div className="flex items-start justify-between gap-3"><div><h2 id="delete-title" className="text-lg font-semibold text-slate-900">Delete credential?</h2><p className="mt-2 text-sm text-slate-600"><strong>{deleteTarget.name}</strong> will be removed from the vault. This action cannot be undone.</p></div><button type="button" aria-label="Close confirmation" disabled={busy} onClick={() => setDeleteTarget(null)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X size={18}/></button></div><div className="mt-6 flex justify-end gap-2"><button type="button" disabled={busy} onClick={() => setDeleteTarget(null)} className="h-10 rounded-lg border border-slate-300 px-4 text-sm font-medium text-slate-700">Cancel</button><button type="button" disabled={busy} onClick={() => void remove()} className="h-10 rounded-lg bg-rose-700 px-4 text-sm font-semibold text-white hover:bg-rose-800 disabled:bg-slate-400">{busy ? "Deleting…" : "Delete credential"}</button></div></section></div>}
  </main>;
}
