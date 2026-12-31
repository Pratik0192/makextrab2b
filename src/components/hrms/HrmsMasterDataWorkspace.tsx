"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { BriefcaseBusiness, Building2, CheckCircle2, CircleOff, Pencil, Plus, Power, PowerOff, Search, Users, X } from "lucide-react";
import api from "@/lib/axios";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Kind = "departments" | "designations";
type Row = Record<string, unknown> & { id: string };
type Props = { kind: Kind };
type Draft = { name: string; code: string; description: string };

const input = "h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-[#9D174D] focus:ring-2 focus:ring-[#9D174D]/15 disabled:cursor-not-allowed disabled:bg-slate-50";
const primary = "inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#9D174D] px-4 text-sm font-semibold text-white transition hover:bg-[#831341] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60";
const secondary = "inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D] disabled:opacity-60";
const emptyDraft: Draft = { name: "", code: "", description: "" };

function errorMessage(error: unknown) {
  const response = (error as { response?: { status?: number; data?: { error?: string | { message?: string }; message?: string } } } | null)?.response;
  const value = response?.data?.error;
  if (typeof value === "string" && value.length < 300) return value;
  if (typeof value === "object" && value?.message) return value.message;
  if (response?.data?.message) return response.data.message;
  if (response?.status === 401) return "Your session has expired. Please sign in again.";
  if (response?.status === 403) return "You do not have permission to manage this record.";
  if (response?.status === 404) return "This record could not be found. Refresh the page and try again.";
  if (response?.status === 409) return "A record with these details already exists.";
  return response ? "The request could not be completed. Please review the details and try again." : "Unable to reach the server. Check your connection and try again.";
}

function countOf(item: Row) {
  const count = item._count;
  return count && typeof count === "object" && typeof (count as Record<string, unknown>).employees === "number" ? (count as Record<string, number>).employees : 0;
}

export default function HrmsMasterDataWorkspace({ kind }: Props) {
  const department = kind === "departments";
  const label = department ? "department" : "designation";
  const title = department ? "Departments" : "Designations";
  const description = department ? "Manage organizational departments and workforce assignments." : "Manage job titles and employee designations across your organization.";
  const Icon = department ? Building2 : BriefcaseBusiness;
  const [records, setRecords] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"" | "true" | "false">("");
  const [dialog, setDialog] = useState<"create" | "edit" | null>(null);
  const [editing, setEditing] = useState<Row | null>(null);
  const [pendingStatus, setPendingStatus] = useState<Row | null>(null);
  const [statusBusy, setStatusBusy] = useState(false);
  const requestId = useRef(0);
  const mutationRef = useRef(false);

  const load = useCallback(async () => {
    const currentRequest = ++requestId.current;
    setLoading(true); setLoadError(null);
    try {
      // The existing API returns the complete master list and employee counts.
      const response = await api.get(`/api/hrms/${kind}`, { headers: { "Cache-Control": "no-store" } });
      if (currentRequest === requestId.current) setRecords(Array.isArray(response.data.items) ? response.data.items : []);
    } catch (error) {
      if (currentRequest === requestId.current) setLoadError(errorMessage(error));
    } finally { if (currentRequest === requestId.current) setLoading(false); }
  }, [kind]);
  useEffect(() => { void load(); return () => { requestId.current += 1; }; }, [load]);

  const totals = useMemo(() => ({ total: records.length, active: records.filter((item) => item.isActive === true).length, inactive: records.filter((item) => item.isActive === false).length }), [records]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return records.filter((item) => {
      const matchesStatus = !status || String(item.isActive) === status;
      const fields = department ? [item.name, item.code, item.description] : [item.name, item.description];
      const matchesSearch = !needle || fields.some((value) => typeof value === "string" && value.toLocaleLowerCase().includes(needle));
      return matchesStatus && matchesSearch;
    });
  }, [department, query, records, status]);

  function openCreate() { setEditing(null); setDialog("create"); }
  function openEdit(item: Row) { setEditing(item); setDialog("edit"); }
  async function save(payload: Draft) {
    if (mutationRef.current) throw new Error("A save is already in progress.");
    requestId.current += 1; setLoading(false); mutationRef.current = true;
    try {
      if (dialog === "edit" && editing) {
        const response = await api.patch(`/api/hrms/${kind}/${editing.id}`, { name: payload.name, ...(department ? { code: payload.code || null } : {}), description: payload.description || null });
        const updated = response.data.item as Row;
        setRecords((current) => current.map((item) => item.id === updated.id ? { ...item, ...updated } : item).sort((a, b) => String(a.name).localeCompare(String(b.name))));
        toast.success(`${title.slice(0, -1)} updated successfully.`);
      } else {
        const response = await api.post(`/api/hrms/${kind}`, { name: payload.name, ...(department ? { code: payload.code || null } : {}), description: payload.description || null });
        const created = response.data.item as Row;
        const complete: Row = { ...created, isActive: created.isActive ?? true, _count: created._count ?? { employees: 0 } };
        setRecords((current) => [...current, complete].sort((a, b) => String(a.name).localeCompare(String(b.name))));
        toast.success(`${title.slice(0, -1)} created successfully.`);
      }
      setDialog(null); setEditing(null);
    } catch (error) {
      const message = errorMessage(error); toast.error(message); void load(); throw new Error(message);
    } finally { mutationRef.current = false; }
  }

  async function toggle(item: Row) {
    if (mutationRef.current) return false;
    requestId.current += 1; setLoading(false); mutationRef.current = true; setStatusBusy(true);
    try {
      const next = !item.isActive;
      const response = await api.patch(`/api/hrms/${kind}/${item.id}`, { isActive: next });
      const updated = response.data.item as Row;
      setRecords((current) => current.map((record) => record.id === updated.id ? { ...record, ...updated } : record).sort((a, b) => String(a.name).localeCompare(String(b.name))));
      toast.success(`${title.slice(0, -1)} ${next ? "activated" : "deactivated"}.`);
      setPendingStatus(null); return true;
    } catch (error) { toast.error(errorMessage(error)); void load(); return false; }
    finally { mutationRef.current = false; setStatusBusy(false); }
  }

  const selectedActive = pendingStatus?.isActive === true;
  const employeeCount = pendingStatus ? countOf(pendingStatus) : 0;
  const activeWarning = "This record becomes available for new employee assignments. Existing employee records are not changed.";
  const inactiveWarning = "Existing employee records are not deleted or reassigned. This record will no longer be offered for new employee assignments.";

  return <main className="min-w-0 space-y-5 text-slate-800">
    <section className="flex flex-col gap-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6 xl:flex-row xl:items-center xl:justify-between">
      <div className="flex min-w-0 items-start gap-4"><span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-rose-50 text-[#9D174D] ring-1 ring-rose-100"><Icon aria-hidden="true" className="size-6" /></span><div className="min-w-0"><p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#9D174D]">Human Resources</p><h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">{title}</h1><p className="mt-1 text-sm text-slate-500">{description}</p></div></div>
      <button type="button" className={`${primary} shrink-0`} onClick={openCreate}><Plus aria-hidden="true" className="size-4" />Add {label}</button>
    </section>

    <section aria-label={`${title} summary`} className="grid min-w-0 gap-3 sm:grid-cols-3"><Metric title={`Total ${label}s`} value={loading && !records.length || loadError ? null : totals.total} icon={Icon} tone="bg-rose-50 text-[#9D174D]" /><Metric title={`Active ${label}s`} value={loading && !records.length || loadError ? null : totals.active} icon={CheckCircle2} tone="bg-emerald-50 text-emerald-700" /><Metric title={`Inactive ${label}s`} value={loading && !records.length || loadError ? null : totals.inactive} icon={CircleOff} tone="bg-slate-100 text-slate-600" /></section>

    <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-100 p-4 sm:p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">Human resources</p><h2 className="mt-1 text-lg font-semibold text-slate-900">{department ? "Department directory" : "Designation directory"}</h2><p className="mt-1 text-sm text-slate-500">Search and manage organizational {department ? "departments" : "designations"}.</p></div><p className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700">{loading ? "Loading records…" : loadError ? "Count unavailable" : `${filtered.length} of ${records.length} ${label}${records.length === 1 ? "" : "s"}`}</p></div>
      <div className="mt-4 flex flex-col gap-2.5 sm:flex-row"><label className="flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-3 transition focus-within:border-rose-300 focus-within:ring-2 focus-within:ring-rose-100"><Search aria-hidden="true" className="size-4 shrink-0 text-slate-400" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={department ? "Search name, code or description" : "Search name or description"} className="min-w-0 flex-1 bg-transparent text-sm text-slate-800 outline-none placeholder:text-slate-400" aria-label={`Search ${label}s`} />{query && <button type="button" aria-label="Clear search" onClick={() => setQuery("")} className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X aria-hidden="true" className="size-3.5" /></button>}</label><label><span className="sr-only">Filter by status</span><select className={`${input} min-w-[150px]`} value={status} onChange={(event) => setStatus(event.target.value as typeof status)}><option value="">All statuses</option><option value="true">Active</option><option value="false">Inactive</option></select></label></div></div>

      {loadError && <div role="alert" className="m-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"><span>{loadError}</span><button type="button" className="rounded-md border border-rose-300 bg-white px-3 py-2 font-semibold" onClick={() => void load()}>Retry</button></div>}
      {loading && !records.length && !loadError ? <div className="space-y-3 p-5" aria-label={`Loading ${label}s`}><div className="h-10 animate-pulse rounded-lg bg-slate-100" /><div className="h-10 animate-pulse rounded-lg bg-slate-100" /><div className="h-10 animate-pulse rounded-lg bg-slate-100" /></div> : !loadError && !filtered.length ? <div className="px-5 py-12 text-center"><span className="mx-auto grid size-11 place-items-center rounded-full bg-slate-100 text-slate-500"><Icon aria-hidden="true" className="size-5" /></span><h3 className="mt-3 font-semibold text-slate-900">{query || status ? `No matching ${label}s` : `No ${label}s yet`}</h3><p className="mt-1 text-sm text-slate-500">{query || status ? "Try a different search or status filter." : `Add a ${label} to organize employee records.`}</p>{!query && !status && <button type="button" onClick={openCreate} className={`mt-4 ${primary}`}><Plus aria-hidden="true" className="size-4" />Add {label}</button>}</div> : !loadError && <div className="admin-scrollbar overflow-x-auto"><table className="w-full min-w-[680px] text-left text-sm"><thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-500"><tr><th scope="col" className="px-5 py-3">{department ? "Department" : "Designation"}</th>{department && <th scope="col" className="px-5 py-3">Code</th>}<th scope="col" className="px-5 py-3">Employees</th><th scope="col" className="px-5 py-3">Status</th><th scope="col" className="px-5 py-3 text-right">Actions</th></tr></thead><tbody className="divide-y divide-slate-100">{filtered.map((item) => <tr key={item.id} className="transition hover:bg-slate-50/70"><td className="max-w-[28rem] px-5 py-3.5"><div className="flex min-w-0 items-center gap-3"><span className="grid size-9 shrink-0 place-items-center rounded-lg bg-rose-50 text-[#9D174D]"><Icon aria-hidden="true" className="size-4" /></span><div className="min-w-0"><p className="truncate font-semibold text-slate-900">{String(item.name)}</p>{typeof item.description === "string" && item.description.trim() && <p className="mt-0.5 truncate text-xs text-slate-500">{item.description}</p>}</div></div></td>{department && <td className="px-5 py-3.5 text-xs font-medium tracking-wide text-slate-500">{typeof item.code === "string" && item.code ? item.code : "—"}</td>}<td className="px-5 py-3.5"><span className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-700"><Users aria-hidden="true" className="size-3.5 text-slate-400" />{countOf(item)}</span></td><td className="px-5 py-3.5"><StatusPill active={item.isActive === true} /></td><td className="px-5 py-3.5"><div className="flex justify-end gap-1"><button type="button" aria-label={`Edit ${String(item.name)}`} title="Edit" onClick={() => openEdit(item)} className="grid size-9 place-items-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200"><Pencil aria-hidden="true" className="size-4" /></button><button type="button" aria-label={`${item.isActive ? "Deactivate" : "Activate"} ${String(item.name)}`} title={item.isActive ? "Deactivate" : "Activate"} onClick={() => setPendingStatus(item)} className={`grid size-9 place-items-center rounded-lg transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200 ${item.isActive ? "text-slate-500 hover:bg-rose-50 hover:text-rose-700" : "text-emerald-700 hover:bg-emerald-50"}`}>{item.isActive ? <PowerOff aria-hidden="true" className="size-4" /> : <Power aria-hidden="true" className="size-4" />}</button></div></td></tr>)}</tbody></table></div>}
    </section>

    <MasterRecordDialog key={`${dialog}-${editing?.id || "new"}`} kind={kind} open={dialog !== null} mode={dialog || "create"} record={editing} onOpenChange={(open) => { if (!open) { setDialog(null); setEditing(null); } }} onSave={save} />
    <ConfirmDialog open={pendingStatus !== null} onOpenChange={(open) => { if (!open && !statusBusy) setPendingStatus(null); }} title={`${selectedActive ? "Deactivate" : "Activate"} ${label}?`} description={selectedActive ? `Are you sure you want to deactivate “${String(pendingStatus?.name || "") }”? ${employeeCount} associated employee${employeeCount === 1 ? "" : "s"}. ${inactiveWarning}` : `Are you sure you want to activate “${String(pendingStatus?.name || "") }”? ${activeWarning}`} confirmText={`${selectedActive ? "Deactivate" : "Activate"} ${label}`} variant={selectedActive ? "destructive" : "default"} onConfirm={() => pendingStatus ? toggle(pendingStatus) : true} />
  </main>;
}

function Metric({ title, value, icon: Icon, tone }: { title: string; value: number | null; icon: typeof Building2; tone: string }) {
  return <section className="flex min-w-0 items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><span className={`grid size-10 shrink-0 place-items-center rounded-xl ${tone}`}><Icon aria-hidden="true" className="size-5" /></span><div className="min-w-0"><p className="text-xs font-medium text-slate-500">{title}</p><p className="mt-0.5 text-xl font-bold tabular-nums text-slate-900">{value === null ? "—" : value.toLocaleString("en-IN")}</p></div></section>;
}

function StatusPill({ active }: { active: boolean }) { return <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${active ? "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/15" : "bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-500/15"}`}><span className={`size-1.5 rounded-full ${active ? "bg-emerald-500" : "bg-slate-400"}`} />{active ? "Active" : "Inactive"}</span>; }

function MasterRecordDialog({ kind, open, mode, record, onOpenChange, onSave }: { kind: Kind; open: boolean; mode: "create" | "edit"; record: Row | null; onOpenChange: (open: boolean) => void; onSave: (draft: Draft) => Promise<void> }) {
  const isDepartment = kind === "departments";
  const label = isDepartment ? "department" : "designation";
  const title = mode === "create" ? `Add ${label}` : `Edit ${label}`;
  const [name, setName] = useState(""); const [code, setCode] = useState(""); const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setName(String(record?.name || "")); setCode(String(record?.code || "")); setDescription(String(record?.description || "")); setError(null); setBusy(false); } }, [open, record]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(null);
    if (!name.trim()) { setError(`Enter a ${label} name.`); return; }
    setBusy(true);
    try { await onSave({ name: name.trim(), code: code.trim(), description: description.trim() }); }
    catch (saveError) { setError(saveError instanceof Error ? saveError.message : "Could not save this record."); }
    finally { setBusy(false); }
  }
  return <Dialog open={open} onOpenChange={(next) => { if (!busy) onOpenChange(next); }}><DialogContent className="flex max-h-[90dvh] w-[calc(100vw-1rem)] max-w-xl flex-col gap-0 overflow-hidden rounded-2xl border-slate-200 bg-white p-0 text-slate-800 shadow-2xl"><DialogHeader className="shrink-0 border-b border-slate-200 px-5 py-5 pr-14 text-left sm:px-6"><DialogTitle className="text-lg font-semibold text-slate-900">{title}</DialogTitle><DialogDescription className="mt-1 text-sm text-slate-500">{mode === "create" ? `Add a ${label} to the organization directory.` : `Update the name, code or description for this ${label}.`}</DialogDescription></DialogHeader><form onSubmit={(event) => void submit(event)} className="admin-scrollbar min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6"><div className="space-y-4"><label className="block text-sm"><span className="mb-1.5 block text-xs font-semibold text-slate-700">{isDepartment ? "Department name" : "Designation name"}<span className="ml-1 text-rose-600" aria-hidden="true">*</span></span><input autoFocus className={input} value={name} onChange={(event) => setName(event.target.value)} maxLength={100} required disabled={busy} aria-invalid={Boolean(error)} /></label>{isDepartment && <label className="block text-sm"><span className="mb-1.5 block text-xs font-semibold text-slate-700">Department code <span className="font-normal text-slate-400">(optional)</span></span><input className={input} value={code} onChange={(event) => setCode(event.target.value)} maxLength={30} disabled={busy} /></label>}<label className="block text-sm"><span className="mb-1.5 block text-xs font-semibold text-slate-700">Description <span className="font-normal text-slate-400">(optional)</span></span><textarea className={`${input} h-24 resize-y py-2`} value={description} onChange={(event) => setDescription(event.target.value)} maxLength={1000} disabled={busy} /></label>{error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}</div><div className="sticky bottom-0 -mx-5 mt-6 flex justify-end gap-3 border-t border-slate-200 bg-white px-5 pb-1 pt-4 sm:-mx-6 sm:px-6"><button type="button" className={secondary} onClick={() => onOpenChange(false)} disabled={busy}>Cancel</button><button type="submit" className={primary} disabled={busy}>{busy ? "Saving…" : mode === "create" ? `Create ${label}` : "Save changes"}</button></div></form></DialogContent></Dialog>;
}
