"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import api from "@/lib/axios";
import { toast } from "sonner";

type LeaveType = { id: string; name: string; code: string; isPaid: boolean; requiresBalance: boolean; allowsHalfDay: boolean; requiresDocument: boolean; minimumNoticeDays: number | null; maximumConsecutiveDays: number | null };
type LeaveApplication = { id: string; status: string; startDate: string; endDate: string; requestedDays: string; approvedDays: string | null; reason: string; rejectionReason: string | null; cancellationReason: string | null; halfDayDate: string | null; halfDaySession: string | null; leaveType: { name: string; code: string }; supportingDocument: { id: string; fileName: string } | null; histories: Array<{ action: string; createdAt: string; reason: string | null }> };
type Balance = { leaveTypeId: string; leaveType: string; allocationPeriod: string | null; available: string | null; pending: string; policyRequired: boolean };
type LeaveLedgerEntry = { id: string; createdAt: string; leaveType?: { name: string; code: string } | null; type: string; direction: string; amount: string | number; balanceAfter: string | number; reason?: string | null };
type Payload = { leaveTypes: LeaveType[]; applications: LeaveApplication[]; balances: Balance[]; ledger: LeaveLedgerEntry[]; monthlySummary: { month: string; applicationCounts: Record<string, number>; approvedPaidDays: number; approvedUnpaidDays: number; approvedHalfDays: number; attendanceSummary: { status: string; calculationStatus: string; version: number } | null } };
const inputClass = "w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm";
const apiMessage = (error: unknown) => (error as { response?: { data?: { error?: string } } })?.response?.data?.error || "Could not complete the leave request.";
const key = () => crypto.randomUUID();
const ledgerDate = (value: string) => { const date = new Date(value); return Number.isNaN(date.getTime()) ? "Date unavailable" : date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }); };
const ledgerLabel = (value: string) => value.toLowerCase().replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());

export default function EmployeeLeaveManagement() {
  const [data, setData] = useState<Payload | null>(null); const [loading, setLoading] = useState(true); const [busy, setBusy] = useState(false); const [preview, setPreview] = useState<{ days: number; contributions: Array<{ date: string; days: number }>; excludedDates: string[]; isPaid: boolean } | null>(null); const [file, setFile] = useState<File | null>(null);
  const [form, setForm] = useState({ leaveTypeId: "", startDate: "", endDate: "", halfDayDate: "", halfDaySession: "", reason: "" });
  const submissionKey = useRef<string | null>(null); const [uploadedDocumentId, setUploadedDocumentId] = useState<string | null>(null);
  const load = useCallback(async () => { setLoading(true); try { const response = await api.get("/api/hrms/me/leave", { headers: { "Cache-Control": "no-store" } }); setData(response.data); } catch (error) { toast.error(apiMessage(error)); } finally { setLoading(false); } }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!form.leaveTypeId || !form.startDate || !form.endDate) { setPreview(null); return; }
    setPreview(null);
    let active = true; const timer = setTimeout(() => { void api.post("/api/hrms/me/leave/preview", { leaveTypeId: form.leaveTypeId, startDate: form.startDate, endDate: form.endDate, halfDayDate: form.halfDayDate || null, halfDaySession: form.halfDaySession || null }).then((response) => { if (active) setPreview(response.data); }).catch((error) => { if (active) { setPreview(null); toast.error(apiMessage(error)); } }); }, 350);
    return () => { active = false; clearTimeout(timer); };
  }, [form.leaveTypeId, form.startDate, form.endDate, form.halfDayDate, form.halfDaySession]);
  const selectedType = data?.leaveTypes.find((type) => type.id === form.leaveTypeId);
  const canSubmit = !busy && Boolean(form.leaveTypeId && form.startDate && form.endDate && form.reason.trim() && preview && (!selectedType?.requiresDocument || file || uploadedDocumentId));
  const updateForm = (field: keyof typeof form, value: string) => { submissionKey.current = null; setForm((current) => ({ ...current, [field]: value })); };

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return; if (!preview) { toast.error("Check the leave dates and duration before submitting."); return; }
    setBusy(true);
    try {
      let supportId = uploadedDocumentId;
      if (file && !supportId) { const upload = new FormData(); upload.set("file", file); const uploaded = await api.post("/api/hrms/me/leave/documents", upload, { headers: { "Content-Type": "multipart/form-data" } }); supportId = uploaded.data.item.id; setUploadedDocumentId(supportId); }
      submissionKey.current ??= key();
      const response = await api.post("/api/hrms/me/leave", { ...form, halfDayDate: form.halfDayDate || null, halfDaySession: form.halfDaySession || null, reason: form.reason, supportingDocumentId: supportId, idempotencyKey: submissionKey.current });
      submissionKey.current = null; setUploadedDocumentId(null); toast.success("Leave application submitted for review."); setForm({ leaveTypeId: "", startDate: "", endDate: "", halfDayDate: "", halfDaySession: "", reason: "" }); setFile(null); setPreview(null); void load();
      return response.data;
    } catch (error) { toast.error(apiMessage(error)); }
    finally { setBusy(false); }
  }
  async function action(application: LeaveApplication, next: "withdraw" | "request-cancellation") {
    const reason = next === "request-cancellation" ? prompt("Why are you requesting cancellation?") : "";
    if (next === "request-cancellation" && !reason?.trim()) return;
    try { await api.post(`/api/hrms/me/leave/${application.id}`, { action: next, reason }); toast.success(next === "withdraw" ? "Application withdrawn." : "Cancellation request sent for review."); void load(); } catch (error) { toast.error(apiMessage(error)); }
  }

  if (loading && !data) return <section className="rounded-xl border bg-white p-5 text-sm text-slate-500">Loading leave information…</section>;
  return <section className="space-y-5 rounded-xl border bg-white p-4 sm:p-5">
    <header><h2 className="text-xl font-semibold">My leave</h2><p className="text-sm text-slate-500">Apply for leave and track balances, decisions and ledger history.</p></header>
    {data?.monthlySummary && <article className="rounded-lg border bg-slate-50 p-3"><h3 className="font-medium">{data.monthlySummary.month} leave summary</h3><p className="mt-1 text-sm">Applications: {Object.values(data.monthlySummary.applicationCounts).reduce((sum, count) => sum + count, 0)} · Paid leave: {data.monthlySummary.approvedPaidDays} days · Unpaid leave: {data.monthlySummary.approvedUnpaidDays} days · Half-day dates: {data.monthlySummary.approvedHalfDays}</p><p className="text-xs text-slate-500">Attendance summary: {data.monthlySummary.attendanceSummary ? `${ledgerLabel(data.monthlySummary.attendanceSummary.status)} / ${ledgerLabel(data.monthlySummary.attendanceSummary.calculationStatus)}` : "Not calculated"}</p></article>}
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{data?.balances.map((balance) => <article key={balance.leaveTypeId} className="rounded-lg border p-3"><p className="font-medium">{balance.leaveType}</p><p className="mt-1 text-sm text-slate-600">{balance.policyRequired ? "Allocation period needs configuration" : `${balance.available} available · ${balance.pending} pending`}</p></article>)}</div>
    <form onSubmit={submit} className="grid gap-3 rounded-lg border bg-slate-50 p-4 sm:grid-cols-2">
      <label className="text-sm">Leave type<select required className={inputClass} value={form.leaveTypeId} onChange={(event) => { submissionKey.current = null; setForm((current) => ({ ...current, leaveTypeId: event.target.value, halfDayDate: "", halfDaySession: "" })); }}><option value="">Choose leave type</option>{data?.leaveTypes.map((type) => <option key={type.id} value={type.id}>{type.name} ({type.code}) · {type.isPaid ? "Paid" : "Unpaid"}</option>)}</select></label>
      <div className="grid grid-cols-2 gap-2"><label className="text-sm">From<input required type="date" className={inputClass} value={form.startDate} onChange={(event) => updateForm("startDate", event.target.value)}/></label><label className="text-sm">To<input required type="date" className={inputClass} value={form.endDate} onChange={(event) => updateForm("endDate", event.target.value)}/></label></div>
      {selectedType?.allowsHalfDay && <><label className="text-sm">Half-day date (optional)<input type="date" min={form.startDate} max={form.endDate} className={inputClass} value={form.halfDayDate} onChange={(event) => updateForm("halfDayDate", event.target.value)}/></label><label className="text-sm">Session<select className={inputClass} value={form.halfDaySession} onChange={(event) => updateForm("halfDaySession", event.target.value)}><option value="">Choose if half-day selected</option><option value="MORNING">Morning</option><option value="AFTERNOON">Afternoon</option></select></label></>}
      <label className="text-sm sm:col-span-2">Reason<textarea required maxLength={2000} rows={3} className={inputClass} value={form.reason} onChange={(event) => updateForm("reason", event.target.value)}/></label>
      {selectedType?.requiresDocument && <label className="text-sm sm:col-span-2">Supporting document<input required type="file" className={`${inputClass} file:mr-3`} onChange={(event) => { submissionKey.current = null; setUploadedDocumentId(null); setFile(event.target.files?.[0] ?? null); }}/><span className="text-xs text-slate-500">Stored privately and visible only to you and Super Admin.</span></label>}
      {preview && <div className="rounded-md border bg-white p-3 text-sm sm:col-span-2"><p><b>Calculated duration:</b> {preview.days} day(s) · {preview.isPaid ? "Paid" : "Unpaid"}</p>{preview.excludedDates.length > 0 && <p className="mt-1 text-slate-600">Excluded weekly-off/holiday dates: {preview.excludedDates.join(", ")}</p>}</div>}
      <button type="submit" disabled={!canSubmit} className="w-full rounded-md bg-[#9D174D] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#713b42] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-700 sm:col-span-2">{busy ? "Submitting…" : "Apply Leave"}</button>
    </form>
    <div><h3 className="font-semibold">My applications</h3><div className="mt-2 space-y-2">{data?.applications.map((application) => <article key={application.id} className="rounded-lg border p-3"><div className="flex flex-wrap justify-between gap-3"><div><p className="font-medium">{application.leaveType.name} · {ledgerLabel(application.status)}</p><p className="text-sm text-slate-600">{ledgerDate(application.startDate)} – {ledgerDate(application.endDate)} · {application.approvedDays ?? application.requestedDays} day(s)</p><p className="mt-1 text-sm">{application.reason}</p>{application.rejectionReason && <p className="text-sm text-red-700">Rejected: {application.rejectionReason}</p>}{application.cancellationReason && <p className="text-sm text-slate-600">Cancellation: {application.cancellationReason}</p>}{application.supportingDocument && <a className="text-sm text-[#7f303a] underline" href={`/api/hrms/documents/${application.supportingDocument.id}/content`}>View supporting document</a>}</div><div className="flex items-start gap-2">{application.status === "PENDING" && <button className="rounded border px-3 py-2 text-sm" onClick={() => void action(application, "withdraw")}>Withdraw</button>}{application.status === "APPROVED" && <button className="rounded border px-3 py-2 text-sm" onClick={() => void action(application, "request-cancellation")}>Request cancellation</button>}</div></div></article>)}{!data?.applications.length && <p className="rounded border p-4 text-sm text-slate-500">No leave applications yet.</p>}</div></div>
    <div><h3 className="font-semibold">Recent leave ledger</h3><div className="mt-2 divide-y rounded-lg border">{data?.ledger.slice(0, 20).map((entry) => <p key={entry.id} className="break-words p-3 text-sm">{ledgerDate(entry.createdAt)} · {entry.leaveType?.name || "Leave type unavailable"}{entry.leaveType?.code ? ` (${entry.leaveType.code})` : ""} · {ledgerLabel(entry.type)} · {ledgerLabel(entry.direction)} {entry.amount} days · balance {entry.balanceAfter} days{entry.reason ? ` · ${entry.reason}` : ""}</p>)}{!data?.ledger.length && <p className="p-3 text-sm text-slate-500">No ledger entries.</p>}</div></div>
  </section>;
}
