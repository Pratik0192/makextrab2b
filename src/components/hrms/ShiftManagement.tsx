"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { CalendarClock, Check, ChevronLeft, ChevronRight, CircleHelp, Clock3, Moon, Pencil, Plus, Power, PowerOff, Search, Sun, Trash2, Users, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import api from "@/lib/axios";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatShiftDuration, formatShiftTime, isOvernightShift, scheduledShiftDurationMinutes, shiftPreview } from "@/lib/hrms/shift-display";

type Shift = { id: string; name: string; code: string; startTime: string; endTime: string; gracePeriodMinutes: number; isActive: boolean; _count: { employees: number; attendance?: number; assignmentHistory?: number } };
type Draft = { name: string; code: string; startTime: string; endTime: string; gracePeriodMinutes: string };
type FieldErrors = Partial<Record<keyof Draft, string>>;
type Confirmation = { action: "activate" | "deactivate" | "delete"; shift: Shift } | null;

const blank: Draft = { name: "", code: "", startTime: "09:00", endTime: "17:00", gracePeriodMinutes: "30" };
const PAGE_SIZE = 10;
const input = "h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-[#9D174D] focus:ring-2 focus:ring-[#9D174D]/15 disabled:cursor-not-allowed disabled:bg-slate-50";
const primary = "inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#9D174D] px-4 text-sm font-semibold text-white transition hover:bg-[#831341] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60";
const secondary = "inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D] disabled:cursor-not-allowed disabled:opacity-60";

function apiError(error: unknown) {
  const response = (error as { response?: { status?: number; data?: { error?: string | { message?: string }; message?: string } } } | null)?.response;
  const value = response?.data?.error;
  if (typeof value === "string" && value.length < 300) return value;
  if (typeof value === "object" && value?.message) return value.message;
  if (response?.data?.message) return response.data.message;
  if (response?.status === 401) return "Your session has expired. Please sign in again.";
  if (response?.status === 403) return "You do not have permission to manage shifts.";
  if (response?.status === 404) return "This shift could not be found. Refresh the directory and try again.";
  if (response?.status === 409) return "The shift conflicts with an existing assignment or record.";
  return response ? "The request could not be completed. Review the shift details and try again." : "Unable to reach the server. Check your connection and try again.";
}

function validateDraft(draft: Draft): FieldErrors {
  const errors: FieldErrors = {};
  if (!draft.name.trim() || draft.name.trim().length > 100) errors.name = "Enter a shift name up to 100 characters.";
  if (!/^[A-Z0-9][A-Z0-9_-]{0,29}$/.test(draft.code.trim().toUpperCase())) errors.code = "Use letters, numbers, hyphens or underscores (up to 30 characters).";
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(draft.startTime)) errors.startTime = "Enter a valid 24-hour start time.";
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(draft.endTime)) errors.endTime = "Enter a valid 24-hour end time.";
  const grace = Number(draft.gracePeriodMinutes);
  if (!draft.gracePeriodMinutes.trim() || !Number.isInteger(grace) || grace < 0 || grace > 1440) errors.gracePeriodMinutes = "Use a whole number from 0 to 1440 minutes.";
  return errors;
}

function timeLabel(value: string) { return formatShiftTime(value); }
function shiftType(shift: Shift) { return isOvernightShift(shift.startTime, shift.endTime) ? "overnight" : "daytime"; }
function employeeCount(shift: Shift) { return Number.isInteger(shift._count?.employees) ? shift._count.employees : 0; }
function hasHistoricalReferences(shift: Shift) { return (shift._count?.attendance ?? 0) > 0 || (shift._count?.assignmentHistory ?? 0) > 0; }

export default function ShiftManagement() {
  const [items, setItems] = useState<Shift[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"" | "active" | "inactive">("");
  const [type, setType] = useState<"" | "daytime" | "overnight">("");
  const [page, setPage] = useState(1);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Shift | null>(null);
  const [draft, setDraft] = useState<Draft>(blank);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmation, setConfirmation] = useState<Confirmation>(null);
  const mutationRef = useRef(false);
  const editIdRef = useRef<string | null>(null);

  const load = useCallback(async (showSpinner = true) => {
    if (showSpinner) setLoading(true);
    setLoadError("");
    try {
      const response = await api.get("/api/hrms/shifts", { headers: { "Cache-Control": "no-store" } });
      setItems(Array.isArray(response.data.items) ? response.data.items : []);
    } catch (error) {
      const message = apiError(error); setLoadError(message); toast.error(message);
    } finally { if (showSpinner) setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const stats = useMemo(() => ({ total: items.length, active: items.filter((item) => item.isActive).length, inactive: items.filter((item) => !item.isActive).length, assigned: items.reduce((total, item) => total + employeeCount(item), 0) }), [items]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return items.filter((item) => (!needle || `${item.name} ${item.code}`.toLocaleLowerCase().includes(needle)) && (!status || (status === "active") === item.isActive) && (!type || shiftType(item) === type)).sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.name.localeCompare(b.name));
  }, [items, query, status, type]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageItems = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  function changeFilter<T extends string>(setter: (value: T) => void, value: T) { setPage(1); setter(value); }
  function openCreate() { editIdRef.current = null; setEditing(null); setDraft(blank); setFieldErrors({}); setFormError(""); setDialogOpen(true); }
  function openEdit(shift: Shift) { editIdRef.current = shift.id; setEditing(shift); setDraft({ name: shift.name, code: shift.code, startTime: shift.startTime, endTime: shift.endTime, gracePeriodMinutes: String(shift.gracePeriodMinutes) }); setFieldErrors({}); setFormError(""); setDialogOpen(true); }
  function closeForm(open: boolean) { if (saving) return; setDialogOpen(open); if (!open) { editIdRef.current = null; setEditing(null); setDraft(blank); setFieldErrors({}); setFormError(""); } }
  function setField(field: keyof Draft, value: string) { setDraft((current) => ({ ...current, [field]: value })); setFieldErrors((current) => { const next = { ...current }; delete next[field]; return next; }); setFormError(""); }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mutationRef.current) return;
    const errors = validateDraft(draft); setFieldErrors(errors);
    if (Object.keys(errors).length) return;
    const targetId = editIdRef.current;
    const wasEditing = targetId !== null;
    const payload = { name: draft.name.trim(), code: draft.code.trim().toUpperCase(), startTime: draft.startTime, endTime: draft.endTime, gracePeriodMinutes: Number(draft.gracePeriodMinutes) };
    mutationRef.current = true; setSaving(true); setFormError("");
    try {
      const response = wasEditing ? await api.patch(`/api/hrms/shifts/${targetId}`, payload) : await api.post("/api/hrms/shifts", payload);
      const saved = response.data.item as Shift;
      setItems((current) => wasEditing ? current.map((item) => item.id === targetId ? { ...item, ...saved, _count: { ...item._count, ...saved._count } } : item) : [saved, ...current]);
      toast.success(wasEditing ? "Shift updated." : "Shift created.");
      setDialogOpen(false); editIdRef.current = null; setEditing(null); setDraft(blank); setFieldErrors({}); setPage(1);
    } catch (error) {
      const message = apiError(error); setFormError(message); toast.error(message);
      if (/code/i.test(message) && /exist|duplicate|already/i.test(message)) setFieldErrors((current) => ({ ...current, code: message }));
    } finally { mutationRef.current = false; setSaving(false); }
  }

  async function confirmAction() {
    if (!confirmation || mutationRef.current) return false;
    const { action, shift } = confirmation;
    mutationRef.current = true;
    try {
      if (action === "delete") {
        await api.delete(`/api/hrms/shifts/${shift.id}`);
        setItems((current) => current.filter((item) => item.id !== shift.id));
        toast.success("Shift deleted.");
      } else {
        const isActive = action === "activate";
        const response = await api.patch(`/api/hrms/shifts/${shift.id}`, { isActive });
        const updated = response.data.item as Shift;
        setItems((current) => current.map((item) => item.id === shift.id ? { ...item, ...updated, _count: { ...item._count, ...updated._count } } : item));
        toast.success(isActive ? "Shift activated." : "Shift deactivated.");
      }
      setConfirmation(null); return true;
    } catch (error) { toast.error(apiError(error)); return false; }
    finally { mutationRef.current = false; }
  }

  const preview = shiftPreview({ startTime: draft.startTime, endTime: draft.endTime, gracePeriodMinutes: draft.gracePeriodMinutes.trim() ? Number(draft.gracePeriodMinutes) : Number.NaN });
  const confirmationDescription = confirmation ? confirmation.action === "delete"
    ? `Permanently delete ${confirmation.shift.name} (${confirmation.shift.code})? This cannot be undone. The server will reject deletion if any current or historical records reference this shift.`
    : confirmation.action === "deactivate"
      ? `${confirmation.shift.name} (${confirmation.shift.code}) has ${employeeCount(confirmation.shift)} current employee assignment(s). Deactivation does not unassign them; the shift will no longer be available for new employee assignments.`
      : `${confirmation.shift.name} (${confirmation.shift.code}) will become available for new employee shift assignments. Existing attendance and payroll history are not rewritten.` : "";

  return <main className="min-w-0 space-y-5 text-slate-800">
    <header className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-6">
      <div className="flex min-w-0 items-center gap-4"><span className="grid size-14 shrink-0 place-items-center rounded-2xl border border-pink-100 bg-pink-50 text-[#9D174D]"><CalendarClock aria-hidden="true" className="size-7" /></span><div className="min-w-0"><p className="text-[11px] font-semibold uppercase tracking-[0.17em] text-[#9D174D]">Human Resources</p><h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 sm:text-[28px]">Shift Management</h1><p className="mt-1 text-sm text-slate-500">Manage work schedules, grace periods and employee shift assignments.</p></div></div>
      <button type="button" onClick={openCreate} className={`${primary} shrink-0`}><Plus aria-hidden="true" className="size-4" />Add shift</button>
    </header>

    <section aria-label="Shift summary" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Metric label="Total shifts" value={loading && !items.length ? null : stats.total} icon={CalendarClock} tone="bg-violet-50 text-violet-700" /><Metric label="Active shifts" value={loading && !items.length ? null : stats.active} icon={Check} tone="bg-emerald-50 text-emerald-700" /><Metric label="Inactive shifts" value={loading && !items.length ? null : stats.inactive} icon={PowerOff} tone="bg-slate-100 text-slate-600" /><Metric label="Assigned employees" value={loading && !items.length ? null : stats.assigned} icon={Users} tone="bg-rose-50 text-[#9D174D]" /></section>
    <p className="-mt-3 px-1 text-xs text-slate-500">Employee assignments use the existing current Employee-to-Shift relation counts. Each employee has at most one current shift assignment.</p>

    <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-100 p-4 sm:p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">People operations</p><h2 className="mt-1 text-lg font-semibold text-slate-900">Shift directory</h2><p className="mt-1 text-sm text-slate-500">Configure and maintain employee work schedules.</p></div><span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700">{loading ? "Loading shifts…" : `${filtered.length} ${filtered.length === 1 ? "shift" : "shifts"}`}</span></div>
      <div className="mt-4 grid gap-2.5 lg:grid-cols-[minmax(220px,1fr)_190px_190px_auto]"><label className="flex h-10 min-w-0 items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-3 focus-within:border-rose-300 focus-within:ring-2 focus-within:ring-rose-100"><Search aria-hidden="true" className="size-4 shrink-0 text-slate-400" /><input aria-label="Search shift name or code" value={query} onChange={(event) => changeFilter(setQuery, event.target.value)} placeholder="Search shift name or code" className="min-w-0 flex-1 bg-transparent text-sm text-slate-800 outline-none placeholder:text-slate-400" />{query && <button type="button" aria-label="Clear search" onClick={() => changeFilter(setQuery, "")} className="rounded p-1 text-slate-400 hover:bg-slate-100"><X className="size-3.5" /></button>}</label><label><span className="sr-only">Filter by status</span><select className={input} value={status} onChange={(event) => changeFilter(setStatus, event.target.value as typeof status)}><option value="">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select></label><label><span className="sr-only">Filter by shift type</span><select className={input} value={type} onChange={(event) => changeFilter(setType, event.target.value as typeof type)}><option value="">All shifts</option><option value="daytime">Daytime</option><option value="overnight">Overnight</option></select></label>{(query || status || type) && <button type="button" onClick={() => { setQuery(""); setStatus(""); setType(""); setPage(1); }} className={`${secondary} h-10 px-3`}><X className="size-4" />Clear filters</button>}</div>
      </div>
      {loadError && <div role="alert" className="m-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"><span>{loadError}</span><button type="button" onClick={() => void load()} className="rounded-lg border border-rose-300 bg-white px-3 py-2 text-xs font-semibold">Retry</button></div>}
      {!loadError && loading && !items.length ? <LoadingState /> : !loadError && !loading && !pageItems.length ? <EmptyState filtered={Boolean(query || status || type)} onClear={() => { setQuery(""); setStatus(""); setType(""); setPage(1); }} /> : !loadError && <><div className="admin-scrollbar overflow-x-auto"><table className="w-full min-w-[980px] text-left text-sm"><thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-500"><tr><th scope="col" className="px-4 py-3">Shift</th><th scope="col" className="px-4 py-3">Schedule</th><th scope="col" className="px-4 py-3">Duration</th><th scope="col" className="px-4 py-3">Grace period</th><th scope="col" className="px-4 py-3">Assigned employees</th><th scope="col" className="px-4 py-3">Status</th><th scope="col" className="px-4 py-3 text-right">Actions</th></tr></thead><tbody className="divide-y divide-slate-100">{pageItems.map((shift) => { const overnight = isOvernightShift(shift.startTime, shift.endTime); const canDelete = !employeeCount(shift) && !hasHistoricalReferences(shift); return <tr key={shift.id} className="transition hover:bg-slate-50/70"><td className="px-4 py-3.5"><div className="flex items-center gap-3"><span className="grid size-9 shrink-0 place-items-center rounded-xl bg-rose-50 text-[#9D174D]">{overnight ? <Moon aria-hidden="true" className="size-4" /> : <Sun aria-hidden="true" className="size-4" />}</span><div><p className="font-semibold text-slate-900">{shift.name}</p><p className="mt-0.5 text-xs text-slate-500">{shift.code}</p></div></div></td><td className="px-4 py-3.5"><p className="whitespace-nowrap font-medium text-slate-800">{timeLabel(shift.startTime)} – {timeLabel(shift.endTime)}</p>{overnight && <span className="mt-1 inline-flex rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">Ends next day</span>}</td><td className="px-4 py-3.5 whitespace-nowrap font-medium text-slate-800">{formatShiftDuration(scheduledShiftDurationMinutes(shift.startTime, shift.endTime))}</td><td className="px-4 py-3.5 whitespace-nowrap text-slate-700">{shift.gracePeriodMinutes} min</td><td className="px-4 py-3.5"><span className="inline-flex items-center gap-1.5 text-slate-700"><Users aria-hidden="true" className="size-3.5 text-slate-400" />{employeeCount(shift)}</span></td><td className="px-4 py-3.5"><span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${shift.isActive ? "bg-emerald-50 text-emerald-700 ring-emerald-600/15" : "bg-slate-100 text-slate-600 ring-slate-500/15"}`}>{shift.isActive ? "Active" : "Inactive"}</span></td><td className="px-4 py-3.5"><div className="flex justify-end gap-1"><ActionButton label={`Edit ${shift.name}`} icon={Pencil} onClick={() => openEdit(shift)} /><ActionButton label={shift.isActive ? `Deactivate ${shift.name}` : `Activate ${shift.name}`} icon={shift.isActive ? PowerOff : Power} onClick={() => setConfirmation({ action: shift.isActive ? "deactivate" : "activate", shift })} />{canDelete ? <ActionButton label={`Delete ${shift.name}`} icon={Trash2} tone="danger" onClick={() => setConfirmation({ action: "delete", shift })} /> : <ActionButton label={`Delete unavailable: ${employeeCount(shift)} assigned employee(s), ${shift._count.attendance ?? 0} attendance, ${shift._count.assignmentHistory ?? 0} historical assignment reference(s)`} icon={Trash2} tone="danger" disabled />}</div></td></tr>; })}</tbody></table></div><footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/60 px-4 py-3"><p className="text-xs text-slate-500">{filtered.length ? `Showing ${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, filtered.length)} of ${filtered.length} shifts` : "No matching shifts"}</p><div className="flex items-center gap-2"><button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage((value) => value - 1)} className={`${secondary} h-9 px-3 text-xs`}><ChevronLeft className="size-4" />Previous</button><span className="min-w-20 text-center text-xs text-slate-600">Page {page} of {pageCount}</span><button type="button" aria-label="Next page" disabled={page >= pageCount} onClick={() => setPage((value) => value + 1)} className={`${secondary} h-9 px-3 text-xs`}>Next<ChevronRight className="size-4" /></button></div></footer></>}
    </section>

    <Dialog open={dialogOpen} onOpenChange={closeForm}><DialogContent className="flex max-h-[94dvh] w-[calc(100vw-1rem)] max-w-3xl flex-col gap-0 overflow-hidden rounded-2xl border-slate-200 bg-white p-0 text-slate-800 shadow-2xl sm:w-[calc(100vw-2rem)] [&>button:last-child]:hidden"><DialogHeader className="shrink-0 border-b border-slate-200 px-5 py-4 pr-14 text-left sm:px-6"><p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#9D174D]">Shift configuration</p><DialogTitle className="mt-1 text-xl font-semibold tracking-tight text-slate-900">{editing ? "Edit shift" : "Add shift"}</DialogTitle><DialogDescription className="mt-1 text-sm text-slate-500">Configure working hours and the permitted late-arrival grace period.</DialogDescription></DialogHeader>
      <form onSubmit={(event) => void save(event)} noValidate style={{ colorScheme: "light" }} className="flex min-h-0 flex-1 flex-col"><div className="admin-scrollbar min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6"><div className="grid gap-4 sm:grid-cols-2"><Field label="Shift name" error={fieldErrors.name}><input autoFocus value={draft.name} onChange={(event) => setField("name", event.target.value)} maxLength={100} className={input} placeholder="e.g. Morning shift" /></Field><Field label="Shift code" error={fieldErrors.code}><input value={draft.code} onChange={(event) => setField("code", event.target.value.toUpperCase())} maxLength={30} className={input} placeholder="e.g. MORNING" /></Field><Field label="Start time" error={fieldErrors.startTime}><div className="relative"><Clock3 aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" /><input type="time" value={draft.startTime} onChange={(event) => setField("startTime", event.target.value)} className={`${input} pl-9`} /></div></Field><Field label="End time" error={fieldErrors.endTime}><div className="relative"><Clock3 aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" /><input type="time" value={draft.endTime} onChange={(event) => setField("endTime", event.target.value)} className={`${input} pl-9`} /></div></Field><Field label="Grace period (minutes)" error={fieldErrors.gracePeriodMinutes}><input type="number" min={0} max={1440} step={1} value={draft.gracePeriodMinutes} onChange={(event) => setField("gracePeriodMinutes", event.target.value)} className={input} /></Field></div>
        {formError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{formError}</p>}
        <ShiftPreview draft={draft} preview={preview} />
      </div><footer className="flex shrink-0 flex-col-reverse gap-2 border-t border-slate-200 bg-white px-5 py-3 sm:flex-row sm:justify-end sm:px-6"><button type="button" disabled={saving} onClick={() => closeForm(false)} className={secondary}>Cancel</button><button type="submit" disabled={saving} className={primary}>{saving ? "Saving…" : editing ? "Save changes" : "Create shift"}</button></footer></form><button type="button" aria-label="Close shift form" disabled={saving} onClick={() => closeForm(false)} className="absolute right-4 top-4 z-20 grid size-9 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D] disabled:opacity-50"><X aria-hidden="true" className="size-5" /></button></DialogContent></Dialog>
    <ConfirmDialog open={Boolean(confirmation)} onOpenChange={(open) => { if (!open) setConfirmation(null); }} title={confirmation?.action === "delete" ? "Delete shift?" : confirmation?.action === "deactivate" ? "Deactivate shift?" : "Activate shift?"} description={confirmationDescription} confirmText={confirmation?.action === "delete" ? "Delete shift" : confirmation?.action === "deactivate" ? "Deactivate shift" : "Activate shift"} variant={confirmation?.action === "delete" ? "destructive" : "default"} icon={confirmation?.action === "delete" ? <Trash2 className="size-4" /> : confirmation?.action === "deactivate" ? <PowerOff className="size-4" /> : <Power className="size-4" />} onConfirm={confirmAction} />
  </main>;
}

function Metric({ label, value, icon: Icon, tone }: { label: string; value: number | null; icon: LucideIcon; tone: string }) { return <section className="flex min-w-0 items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><span className={`grid size-10 shrink-0 place-items-center rounded-xl ${tone}`}><Icon aria-hidden="true" className="size-5" /></span><div><p className="text-xs font-medium text-slate-500">{label}</p><p className="mt-0.5 text-xl font-bold tabular-nums text-slate-900">{value === null ? "—" : value.toLocaleString("en-IN")}</p></div></section>; }
function Field({ label, error, children }: { label: string; error?: string; children: ReactNode }) { return <label className="block min-w-0 text-sm"><span className="mb-1.5 block text-xs font-semibold text-slate-700">{label}</span>{children}{error && <span role="alert" className="mt-1 block text-xs font-medium text-rose-700">{error}</span>}</label>; }
function ShiftPreview({ draft, preview }: { draft: Draft; preview: ReturnType<typeof shiftPreview> }) {
  return <section aria-live="polite" className="rounded-xl border border-slate-200 bg-slate-50 p-4"><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#9D174D]">Live schedule preview</p><h3 className="mt-1 text-sm font-semibold text-slate-900">{preview?.overnight ? "Overnight schedule" : "Daily schedule"}</h3></div><span className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600">Asia/Kolkata · IST</span></div>{preview ? <><div className="mt-4 grid gap-3 sm:grid-cols-3"><PreviewPoint title="Starts" time={preview.start.label} note="Shift start" /><PreviewPoint title="Grace ends" time={preview.graceEnd.label} note={preview.graceEnd.dayOffset ? "Following day" : `${draft.gracePeriodMinutes || 0} min grace`} /><PreviewPoint title="Ends" time={preview.end.label} note={preview.overnight ? "Following day" : "Shift end"} /></div><div className="mt-4 flex items-center gap-3"><div className="relative h-2 flex-1 rounded-full bg-slate-200"><span className="absolute inset-y-0 left-0 w-full rounded-full bg-gradient-to-r from-[#9D174D]/40 to-[#9D174D]" /></div><p className="shrink-0 text-xs font-semibold text-slate-700">{formatShiftDuration(preview.durationMinutes)}</p></div><p className="mt-2 text-[11px] text-slate-500">Scheduled duration is informational and does not change attendance or payroll calculations.{preview.overnight && " End time is on the following day."}</p></> : <p className="mt-3 flex items-center gap-2 text-xs text-amber-800"><CircleHelp className="size-4" />Enter valid times and a non-negative whole-minute grace period.</p>}</section>;
}
function PreviewPoint({ title, time, note }: { title: string; time: string; note: string }) { return <div className="rounded-lg border border-slate-200 bg-white px-3 py-2.5"><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{title}</p><p className="mt-1 text-sm font-semibold text-slate-900">{time}</p><p className="mt-0.5 text-[10px] text-slate-500">{note}</p></div>; }
function ActionButton({ label, icon: Icon, onClick, tone = "default", disabled = false }: { label: string; icon: LucideIcon; onClick?: () => void; tone?: "default" | "danger"; disabled?: boolean }) { return <button type="button" title={label} aria-label={label} onClick={onClick} disabled={disabled} className={`grid size-9 place-items-center rounded-lg border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D] disabled:cursor-not-allowed disabled:opacity-40 ${tone === "danger" ? "border-transparent text-rose-700 hover:bg-rose-50" : "border-transparent text-slate-500 hover:border-slate-200 hover:bg-white hover:text-slate-900"}`}><Icon aria-hidden="true" className="size-4" /></button>; }
function LoadingState() { return <div role="status" className="space-y-3 p-5">{[0, 1, 2, 3].map((row) => <div key={row} className="grid grid-cols-3 gap-3 sm:grid-cols-7">{Array.from({ length: 7 }, (_, cell) => <span key={cell} className={`h-9 animate-pulse rounded-lg bg-slate-100 ${cell > 2 ? "hidden sm:block" : ""}`} />)}</div>)}<span className="sr-only">Loading shifts</span></div>; }
function EmptyState({ filtered, onClear }: { filtered: boolean; onClear: () => void }) { return <div className="px-5 py-12 text-center"><span className="mx-auto grid size-11 place-items-center rounded-full bg-slate-100 text-slate-500"><CalendarClock className="size-5" /></span><h3 className="mt-3 font-semibold text-slate-900">{filtered ? "No matching shifts" : "No shifts configured"}</h3><p className="mt-1 text-sm text-slate-500">{filtered ? "Try a different search or clear the selected filters." : "Create a shift to configure work schedules for employees."}</p>{filtered && <button type="button" onClick={onClear} className="mt-3 text-sm font-semibold text-[#9D174D] hover:underline">Clear filters</button>}</div>; }
