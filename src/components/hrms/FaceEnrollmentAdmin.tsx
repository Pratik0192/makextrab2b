"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { BadgeCheck, Ban, CalendarClock, Check, CheckCircle2, ChevronLeft, ChevronRight, CircleHelp, Clock3, Eye, Fingerprint, History, Info, KeyRound, LockKeyhole, RefreshCw, ScanFace, Search, ShieldCheck, ShieldX, X, XCircle } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Image from "next/image";
import api from "@/lib/axios";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { canApproveFaceEnrollment, requiresManualFaceEnrollmentApprovalReason } from "@/lib/hrms/face-enrollment-policy";

type EnrollmentStatus = "IN_PROGRESS" | "PENDING_VERIFICATION" | "PENDING_APPROVAL" | "APPROVED" | "REJECTED" | "RE_ENROLLMENT_REQUIRED" | "REVOKED";
type CheckStatus = "NOT_RUN" | "PENDING" | "PASSED" | "FAILED" | "UNAVAILABLE";
type Person = { employeeCode: string; firstName: string; lastName: string; status: string; profilePhotoDocumentId: string | null; department: { name: string } | null; designation: { name: string } | null };
type Audit = { action: string; reason: string | null; details?: unknown; createdAt: string; actor: { firstName: string; lastName: string } };
type Enrollment = { id: string; employeeId: string; status: EnrollmentStatus; verificationStatus: CheckStatus; verificationProvider: string | null; verificationScore: number | null; livenessStatus: CheckStatus; livenessProvider: string | null; livenessScore: number | null; consentedAt: string | null; submittedAt: string | null; reenrollmentRequestedAt: string | null; reviewedAt: string | null; rejectionReason: string | null; revokedAt: string | null; revocationReason: string | null; createdAt: string; updatedAt: string; captureCount: number; profilePhotoUrl: string | null; employee: Person; audit: Audit[] };
type Capture = { id: string; step: string; bytes: number; createdAt: string; imageUrl: string };
type Detail = Omit<Enrollment, "captureCount" | "audit"> & { captures: Capture[]; audit: Audit[] };
type ReviewTab = "evidence" | "details" | "history";
type DecisionAction = "approve" | "reject" | "revoke" | "request-reenrollment";
type DecisionCopy = { title: string; submitLabel: string; explanation: string; destructive: boolean; requiredReason: boolean };

const PAGE_SIZE = 20;
const inputClass = "h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-[#9D174D] focus:ring-2 focus:ring-[#9D174D]/15 disabled:cursor-not-allowed disabled:bg-slate-50";
const primaryButton = "inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#9D174D] px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-[#831341] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60";
const secondaryButton = "inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D] disabled:cursor-not-allowed disabled:opacity-60";

function human(value: unknown, fallback = "Not available") { return typeof value === "string" && value ? value.toLowerCase().split("_").map((part) => part ? part[0].toUpperCase() + part.slice(1) : "").join(" ") : fallback; }
function employeeName(employee: Person | null | undefined) { return employee ? `${employee.firstName} ${employee.lastName}`.trim() : "Employee"; }
function initials(employee: Person | null | undefined) { return `${employee?.firstName?.[0] || "E"}${employee?.lastName?.[0] || ""}`.toUpperCase(); }
function dateTime(value: string | null | undefined, includeTime = false) {
  if (!value) return "Not recorded";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not recorded";
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", ...(includeTime ? { hour: "2-digit", minute: "2-digit" } : {}) }).format(date);
}
function responseMessage(error: unknown) {
  const response = (error as { response?: { status?: number; data?: { error?: string | { message?: string }; message?: string } } } | null)?.response;
  const raw = response?.data?.error;
  if (typeof raw === "string" && raw.length < 300) return raw;
  if (typeof raw === "object" && raw?.message) return raw.message;
  if (response?.data?.message) return response.data.message;
  if (response?.status === 401) return "Your session has expired. Please sign in again.";
  if (response?.status === 403) return "You do not have permission to review this enrollment.";
  if (response?.status === 404) return "This enrollment or its evidence is no longer available.";
  if (response?.status === 409) return "The enrollment changed or is not eligible for this action. Refresh and review it again.";
  return response ? "The request could not be completed. Please try again." : "Unable to reach the server. Check your connection and try again.";
}
function decisionCopy(action: DecisionAction, requiredReason: boolean): DecisionCopy {
  if (action === "approve") return { title: "Approve enrollment?", submitLabel: "Approve enrollment", explanation: requiredReason ? "You are approving after Super Admin manual review because one or more provider checks did not pass or were unavailable. Review the evidence and record why this enrollment is approved." : "Confirm that you reviewed the reference photograph and enrollment capture before approving. Provider checks passed; this records the enrollment as approved.", destructive: false, requiredReason };
  if (action === "reject") return { title: "Reject enrollment?", submitLabel: "Reject enrollment", explanation: "This submission will be marked rejected. The decision and reason will be recorded in the enrollment audit history.", destructive: true, requiredReason: true };
  if (action === "revoke") return { title: "Revoke approved enrollment?", submitLabel: "Revoke enrollment", explanation: "Revocation removes this record as the employee’s active attendance face enrollment. The decision and reason will be recorded in audit history.", destructive: true, requiredReason: true };
  return { title: "Request re-enrollment?", submitLabel: "Request re-enrollment", explanation: "This marks the enrollment as requiring a new submission and removes it from active attendance enrollment use. The request and any reason will be recorded.", destructive: false, requiredReason: false };
}

export default function FaceEnrollmentAdmin() {
  const [items, setItems] = useState<Enrollment[]>([]);
  const [manualReviewEnabled, setManualReviewEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">("newest");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Enrollment | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [reviewTab, setReviewTab] = useState<ReviewTab>("evidence");
  const [decision, setDecision] = useState<DecisionAction | null>(null);
  const [decisionReason, setDecisionReason] = useState("");
  const [decisionError, setDecisionError] = useState("");
  const [decisionBusy, setDecisionBusy] = useState(false);
  const [evidenceKey, setEvidenceKey] = useState(0);
  const listRequest = useRef(0);
  const reviewRequest = useRef(0);
  const actionBusy = useRef(false);

  const load = useCallback(async () => {
    const requestId = ++listRequest.current;
    setLoading(true); setError("");
    try {
      const response = await api.get("/api/hrms/face-enrollments", { headers: { "Cache-Control": "no-store" } });
      if (requestId !== listRequest.current) return;
      setItems(Array.isArray(response.data.items) ? response.data.items : []);
      setManualReviewEnabled(response.data.manualReviewEnabled === true);
    } catch (requestError) { if (requestId === listRequest.current) setError(responseMessage(requestError)); }
    finally { if (requestId === listRequest.current) setLoading(false); }
  }, []);

  useEffect(() => {
    void load();
    const onVisibility = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => { listRequest.current += 1; reviewRequest.current += 1; document.removeEventListener("visibilitychange", onVisibility); };
  }, [load]);

  const departments = useMemo(() => Array.from(new Set(items.map((item) => item.employee.department?.name || "Unassigned"))).sort((a, b) => a.localeCompare(b)), [items]);
  const stats = useMemo(() => ({
    all: items.length,
    pending: items.filter((item) => item.status === "PENDING_APPROVAL" || item.status === "PENDING_VERIFICATION").length,
    approved: items.filter((item) => item.status === "APPROVED").length,
    reenrollment: items.filter((item) => item.status === "RE_ENROLLMENT_REQUIRED").length,
  }), [items]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return items.filter((item) => {
      const matchesText = !needle || `${employeeName(item.employee)} ${item.employee.employeeCode}`.toLocaleLowerCase().includes(needle);
      const matchesDepartment = !departmentFilter || (item.employee.department?.name || "Unassigned") === departmentFilter;
      const matchesStatus = !statusFilter || item.status === statusFilter;
      return matchesText && matchesDepartment && matchesStatus;
    }).sort((a, b) => {
      const aDate = new Date(a.submittedAt || a.createdAt).getTime();
      const bDate = new Date(b.submittedAt || b.createdAt).getTime();
      return sortOrder === "newest" ? bDate - aDate : aDate - bDate;
    });
  }, [departmentFilter, items, query, sortOrder, statusFilter]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageItems = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const activeDecisionNeedsReason = decision === "approve" && detail ? requiresManualFaceEnrollmentApprovalReason(detail.status, detail.verificationStatus, detail.livenessStatus) : decision === "reject" || decision === "revoke";
  const currentDecision = decision ? decisionCopy(decision, activeDecisionNeedsReason) : null;
  const canApprove = detail ? canApproveFaceEnrollment(detail.status, detail.verificationStatus, detail.livenessStatus, manualReviewEnabled) : false;

  function changeFilter(setter: (value: string) => void, value: string) { setPage(1); setter(value); }
  async function openReview(item: Enrollment) {
    const requestId = ++reviewRequest.current;
    setSelected(item); setDetail(null); setDetailError(""); setDetailLoading(true); setReviewTab("evidence"); setDecision(null); setEvidenceKey((key) => key + 1);
    try {
      const response = await api.get(`/api/hrms/face-enrollments/${item.id}`, { headers: { "Cache-Control": "no-store" } });
      if (requestId === reviewRequest.current) { setDetail(response.data.item); setManualReviewEnabled(response.data.manualReviewEnabled === true); }
    } catch (requestError) { if (requestId === reviewRequest.current) setDetailError(responseMessage(requestError)); }
    finally { if (requestId === reviewRequest.current) setDetailLoading(false); }
  }
  function closeReview() {
    if (decisionBusy) return;
    reviewRequest.current += 1; setSelected(null); setDetail(null); setDecision(null); setDecisionReason(""); setDetailError("");
  }
  function openDecision(action: DecisionAction) { setDecision(action); setDecisionReason(""); setDecisionError(""); }
  async function submitDecision(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!decision || !detail || actionBusy.current) return;
    if (currentDecision?.requiredReason && !decisionReason.trim()) { setDecisionError("Enter a reason before submitting this decision."); return; }
    actionBusy.current = true; setDecisionBusy(true); setDecisionError("");
    const action = decision;
    try {
      const response = await api.post(`/api/hrms/face-enrollments/${detail.id}/${action}`, { reason: decisionReason.trim() || undefined, ...(action === "approve" ? { reviewedProfilePhotoDocumentId: detail.employee.profilePhotoDocumentId } : {}) });
      const updated = response.data.item as Partial<Detail>;
      setItems((current) => current.map((item) => item.id === detail.id ? { ...item, ...updated, status: updated.status || item.status } : item));
      setSelected((current) => current?.id === detail.id ? { ...current, ...updated, status: updated.status || current.status } as Enrollment : current);
      setDetail((current) => current?.id === detail.id ? { ...current, ...updated, status: updated.status || current.status } as Detail : current);
      setDecision(null); setDecisionReason("");
      toast.success(action === "approve" ? "Enrollment approved." : action === "reject" ? "Enrollment rejected." : action === "revoke" ? "Enrollment revoked." : "Re-enrollment requested.");
      try {
        const refreshed = await api.get(`/api/hrms/face-enrollments/${detail.id}`, { headers: { "Cache-Control": "no-store" } });
        if (selected?.id === detail.id) { setDetail(refreshed.data.item); setManualReviewEnabled(refreshed.data.manualReviewEnabled === true); }
      } catch { toast.error("The decision was saved, but audit history could not be refreshed. Reopen the review to retry."); }
    } catch (requestError) { setDecisionError(responseMessage(requestError)); toast.error(responseMessage(requestError)); }
    finally { actionBusy.current = false; setDecisionBusy(false); }
  }

  return <main className="min-w-0 space-y-5 text-slate-800">
    <header className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-6"><div className="flex min-w-0 items-center gap-4"><span className="flex size-14 shrink-0 items-center justify-center rounded-2xl border border-pink-100 bg-pink-50 text-[#9D174D]"><ScanFace aria-hidden="true" className="size-7" /></span><div className="min-w-0"><p className="text-[11px] font-semibold uppercase tracking-[0.17em] text-[#9D174D]">Human Resources</p><h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 sm:text-[28px]">Face Enrollments</h1><p className="mt-1 text-sm text-slate-500">Review biometric enrollment requests and manage verification status.</p></div></div></header>

    <section aria-label="Enrollment summary" className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-4"><Metric title="Latest submissions" value={loading && !items.length ? null : stats.all} note="Records returned by current API" icon={Fingerprint} tone="bg-rose-50 text-[#9D174D]" /><Metric title="Pending review" value={loading && !items.length ? null : stats.pending} note="Pending records in latest 100" icon={Clock3} tone="bg-amber-50 text-amber-700" /><Metric title="Approved records" value={loading && !items.length ? null : stats.approved} note="Approved records in latest 100" icon={BadgeCheck} tone="bg-emerald-50 text-emerald-700" /><Metric title="Re-enrollment required" value={loading && !items.length ? null : stats.reenrollment} note="Records in latest 100" icon={RefreshCw} tone="bg-blue-50 text-blue-700" /></section>
    <p className="-mt-3 px-1 text-xs text-slate-500">Summary counts reflect enrollment submissions, not unique employees. The existing directory API returns the latest 100 submissions.</p>

    <section role="status" className={`flex flex-col gap-3 rounded-2xl border p-4 sm:flex-row sm:items-center sm:justify-between ${manualReviewEnabled ? "border-emerald-200 bg-emerald-50/70" : "border-amber-200 bg-amber-50/70"}`}><div className="flex min-w-0 items-start gap-3"><span className={`grid size-9 shrink-0 place-items-center rounded-xl bg-white ${manualReviewEnabled ? "text-emerald-700" : "text-amber-700"}`}>{manualReviewEnabled ? <ShieldCheck aria-hidden="true" className="size-5" /> : <LockKeyhole aria-hidden="true" className="size-5" />}</span><div className="min-w-0"><h2 className="text-sm font-semibold text-slate-900">{manualReviewEnabled ? "Manual review enabled" : "Manual review disabled"}</h2><p className="mt-1 text-sm text-slate-600">{manualReviewEnabled ? "Eligible pending enrollments can be reviewed by an authorized Super Admin after reviewing evidence. A reason is required when provider checks have not passed or are unavailable." : "Pending-verification enrollments cannot be manually approved. Approval is available only when both configured provider checks pass; server-side eligibility rules still apply."}</p></div></div><span className={`inline-flex shrink-0 items-center gap-1.5 self-start rounded-full px-2.5 py-1 text-xs font-semibold sm:self-center ${manualReviewEnabled ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}><span className={`size-1.5 rounded-full ${manualReviewEnabled ? "bg-emerald-600" : "bg-amber-600"}`} />{manualReviewEnabled ? "Enabled" : "Disabled"}</span></section>

    <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-100 p-4 sm:p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">People operations</p><h2 className="mt-1 text-lg font-semibold text-slate-900">Enrollment directory</h2><p className="mt-1 text-sm text-slate-500">Manage submitted enrollment records and verification decisions.</p></div><p className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700">{loading ? "Loading records…" : error ? "Count unavailable" : `${filtered.length} matched · ${items.length} in latest 100`}</p></div>
      <div className="mt-4 grid gap-2.5 lg:grid-cols-[minmax(220px,1fr)_190px_210px_180px]"><label className="flex h-10 min-w-0 items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-3 transition focus-within:border-rose-300 focus-within:ring-2 focus-within:ring-rose-100"><Search aria-hidden="true" className="size-4 shrink-0 text-slate-400" /><input value={query} onChange={(event) => changeFilter(setQuery, event.target.value)} placeholder="Search employee name or ID" className="min-w-0 flex-1 bg-transparent text-sm text-slate-800 outline-none placeholder:text-slate-400" aria-label="Search employee name or ID" />{query && <button type="button" aria-label="Clear search" className="rounded p-1 text-slate-400 hover:bg-slate-100" onClick={() => changeFilter(setQuery, "")}><X aria-hidden="true" className="size-3.5" /></button>}</label><label><span className="sr-only">Filter by department</span><select className={inputClass} value={departmentFilter} onChange={(event) => changeFilter(setDepartmentFilter, event.target.value)}><option value="">All departments</option>{departments.map((name) => <option key={name} value={name}>{name}</option>)}</select></label><label><span className="sr-only">Filter by enrollment status</span><select className={inputClass} value={statusFilter} onChange={(event) => changeFilter(setStatusFilter, event.target.value)}><option value="">All enrollment statuses</option>{["IN_PROGRESS", "PENDING_VERIFICATION", "PENDING_APPROVAL", "APPROVED", "REJECTED", "RE_ENROLLMENT_REQUIRED", "REVOKED"].map((status) => <option key={status} value={status}>{human(status)}</option>)}</select></label><label><span className="sr-only">Sort by submission date</span><select className={inputClass} value={sortOrder} onChange={(event) => changeFilter((value) => setSortOrder(value as "newest" | "oldest"), event.target.value)}><option value="newest">Newest submitted</option><option value="oldest">Oldest submitted</option></select></label></div></div>
      {error && <div role="alert" className="m-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"><span>{error}</span><button type="button" onClick={() => void load()} className="rounded-md border border-rose-300 bg-white px-3 py-2 font-semibold">Retry</button></div>}
      {loading && !items.length && !error ? <TableSkeleton /> : !loading && !error && !pageItems.length ? <EmptyState query={query || departmentFilter || statusFilter} onReset={() => { setQuery(""); setDepartmentFilter(""); setStatusFilter(""); setPage(1); }} /> : !error && <><div className="admin-scrollbar overflow-x-auto"><table className="w-full min-w-[960px] text-left text-sm"><thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-500"><tr><th scope="col" className="px-4 py-3">Employee</th><th scope="col" className="px-4 py-3">Department / Designation</th><th scope="col" className="px-4 py-3">Submitted</th><th scope="col" className="px-4 py-3">Enrollment status</th><th scope="col" className="px-4 py-3">Verification checks</th><th scope="col" className="px-4 py-3 text-right">Actions</th></tr></thead><tbody className="divide-y divide-slate-100">{pageItems.map((item) => <tr key={item.id} className="transition hover:bg-slate-50/70"><td className="px-4 py-3.5"><div className="flex items-center gap-3"><span className="grid size-9 shrink-0 place-items-center rounded-full bg-rose-50 text-xs font-bold text-[#9D174D]">{initials(item.employee)}</span><div className="min-w-0"><p className="font-semibold text-slate-900">{employeeName(item.employee)}</p><p className="mt-0.5 text-xs text-slate-500">{item.employee.employeeCode}</p></div></div></td><td className="px-4 py-3.5"><p className="font-medium text-slate-800">{item.employee.department?.name || "Unassigned"}</p><p className="mt-0.5 text-xs text-slate-500">{item.employee.designation?.name || "Unassigned"}</p></td><td className="px-4 py-3.5"><p className="whitespace-nowrap font-medium text-slate-800">{dateTime(item.submittedAt || item.createdAt)}</p><p className="mt-0.5 whitespace-nowrap text-xs text-slate-500">{dateTime(item.submittedAt || item.createdAt, true)}</p></td><td className="px-4 py-3.5"><StatusBadge status={item.status} />{item.reenrollmentRequestedAt && <p className="mt-1.5 text-xs text-blue-700">Re-enrollment requested</p>}</td><td className="px-4 py-3.5"><div className="flex flex-wrap gap-1.5"><CompactCheck label="Face" status={item.verificationStatus} /><CompactCheck label="Live" status={item.livenessStatus} /></div></td><td className="px-4 py-3.5 text-right"><button type="button" onClick={() => void openReview(item)} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:border-[#9D174D] hover:text-[#9D174D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D]" aria-label={`Review enrollment for ${employeeName(item.employee)}`}><Eye aria-hidden="true" className="size-4" />Review</button></td></tr>)}</tbody></table></div><footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/60 px-4 py-3 text-sm"><p className="text-xs text-slate-500">{filtered.length ? `Showing ${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, filtered.length)} of ${filtered.length} matching records` : "No matching records"} · latest 100 submissions</p><div className="flex items-center gap-2"><button type="button" aria-label="Previous page" disabled={page <= 1} className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 disabled:cursor-not-allowed disabled:opacity-40" onClick={() => setPage((value) => value - 1)}><ChevronLeft aria-hidden="true" className="size-4" />Previous</button><span className="min-w-20 text-center text-xs text-slate-600">Page {page} of {pageCount}</span><button type="button" aria-label="Next page" disabled={page >= pageCount} className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 disabled:cursor-not-allowed disabled:opacity-40" onClick={() => setPage((value) => value + 1)}>Next<ChevronRight aria-hidden="true" className="size-4" /></button></div></footer></>}
    </section>

    <ReviewDialog open={Boolean(selected)} onOpenChange={(open) => { if (!open) closeReview(); }} selected={selected} detail={detail} detailLoading={detailLoading} detailError={detailError} manualReviewEnabled={manualReviewEnabled} tab={reviewTab} setTab={setReviewTab} onDecision={openDecision} canApprove={canApprove} onRetry={() => selected && void openReview(selected)} evidenceKey={evidenceKey} onClose={closeReview} />
    <DecisionDialog action={decision} employee={detail?.employee || selected?.employee || null} enrollmentStatus={detail?.status || selected?.status} reason={decisionReason} setReason={setDecisionReason} error={decisionError} busy={decisionBusy} copy={currentDecision} onOpenChange={(open) => { if (!open && !decisionBusy) { setDecision(null); setDecisionReason(""); setDecisionError(""); } }} onSubmit={submitDecision} />
  </main>;
}

function Metric({ title, value, note, icon: Icon, tone }: { title: string; value: number | null; note: string; icon: LucideIcon; tone: string }) {
  return <section className="flex min-w-0 items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><span className={`grid size-10 shrink-0 place-items-center rounded-xl ${tone}`}><Icon aria-hidden="true" className="size-5" /></span><div className="min-w-0"><p className="text-xs font-medium text-slate-500">{title}</p><p className="mt-0.5 text-xl font-bold tabular-nums text-slate-900">{value === null ? "—" : value.toLocaleString("en-IN")}</p><p className="mt-0.5 truncate text-[10px] text-slate-400">{note}</p></div></section>;
}

function StatusBadge({ status }: { status: string }) {
  const styles: Record<EnrollmentStatus, string> = { IN_PROGRESS: "bg-blue-50 text-blue-700 ring-blue-600/15", PENDING_VERIFICATION: "bg-amber-50 text-amber-800 ring-amber-600/15", PENDING_APPROVAL: "bg-amber-50 text-amber-800 ring-amber-600/15", APPROVED: "bg-emerald-50 text-emerald-700 ring-emerald-600/15", REJECTED: "bg-rose-50 text-rose-700 ring-rose-600/15", RE_ENROLLMENT_REQUIRED: "bg-blue-50 text-blue-700 ring-blue-600/15", REVOKED: "bg-slate-100 text-slate-700 ring-slate-500/15" };
  const known = status in styles;
  return <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${known ? styles[status as EnrollmentStatus] : "bg-slate-100 text-slate-700 ring-slate-500/15"}`}>{human(status)}</span>;
}

function CompactCheck({ label, status }: { label: string; status: CheckStatus }) {
  const result = checkPresentation(status);
  return <span title={`${label}: ${result.label}`} className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-semibold ${result.compact}`}><result.icon aria-hidden="true" className="size-3" />{label} · {result.short}</span>;
}

function checkPresentation(status: CheckStatus): { label: string; short: string; compact: string; detail: string; icon: LucideIcon } {
  if (status === "PASSED") return { label: "Passed", short: "Pass", compact: "bg-emerald-50 text-emerald-700", detail: "border-emerald-200 bg-emerald-50/70 text-emerald-800", icon: CheckCircle2 };
  if (status === "FAILED") return { label: "Failed", short: "Fail", compact: "bg-rose-50 text-rose-700", detail: "border-rose-200 bg-rose-50/70 text-rose-800", icon: XCircle };
  if (status === "PENDING") return { label: "Pending", short: "Pending", compact: "bg-amber-50 text-amber-800", detail: "border-amber-200 bg-amber-50/70 text-amber-800", icon: Clock3 };
  if (status === "NOT_RUN") return { label: "Not run", short: "Not run", compact: "bg-slate-100 text-slate-600", detail: "border-slate-200 bg-slate-50 text-slate-700", icon: CircleHelp };
  return { label: "Unavailable", short: "N/A", compact: "bg-slate-100 text-slate-600", detail: "border-slate-200 bg-slate-50 text-slate-700", icon: CircleHelp };
}

function TableSkeleton() { return <div className="space-y-2 p-4" aria-label="Loading enrollment submissions">{[0, 1, 2, 3].map((row) => <div key={row} className="grid grid-cols-4 gap-3 py-3 sm:grid-cols-6">{Array.from({ length: 6 }, (_, cell) => <div key={cell} className={`h-8 animate-pulse rounded-lg bg-slate-100 ${cell > 2 ? "hidden sm:block" : ""}`} />)}</div>)}</div>; }
function EmptyState({ query, onReset }: { query: string; onReset: () => void }) { return <div className="px-5 py-12 text-center"><span className="mx-auto grid size-11 place-items-center rounded-full bg-slate-100 text-slate-500"><ScanFace aria-hidden="true" className="size-5" /></span><h3 className="mt-3 font-semibold text-slate-900">{query ? "No matching enrollments" : "No face enrollment submissions"}</h3><p className="mt-1 text-sm text-slate-500">{query ? "Try another search or adjust the filters." : "Enrollment submissions will appear here when employees complete the existing enrollment workflow."}</p>{query && <button type="button" className="mt-3 text-sm font-semibold text-[#9D174D] hover:underline" onClick={onReset}>Clear filters</button>}</div>; }

function ReviewDialog({ open, onOpenChange, selected, detail, detailLoading, detailError, manualReviewEnabled, tab, setTab, onDecision, canApprove, onRetry, evidenceKey, onClose }: { open: boolean; onOpenChange: (open: boolean) => void; selected: Enrollment | null; detail: Detail | null; detailLoading: boolean; detailError: string; manualReviewEnabled: boolean; tab: ReviewTab; setTab: (tab: ReviewTab) => void; onDecision: (action: DecisionAction) => void; canApprove: boolean; onRetry: () => void; evidenceKey: number; onClose: () => void }) {
  const employee = detail?.employee || selected?.employee || null;
  const tabs: [ReviewTab, string][] = [["evidence", "Verification evidence"], ["details", "Enrollment details"], ["history", "Audit history"]];
  const actions: { action: DecisionAction; label: string; icon: LucideIcon; kind: "primary" | "outline" | "danger" }[] = [];
  if (detail) {
    if (canApprove) actions.push({ action: "approve", label: "Approve enrollment", icon: Check, kind: "primary" });
    if (["PENDING_APPROVAL", "PENDING_VERIFICATION"].includes(detail.status)) actions.push({ action: "reject", label: "Reject", icon: XCircle, kind: "danger" });
    if (detail.status === "APPROVED") actions.push({ action: "revoke", label: "Revoke enrollment", icon: Ban, kind: "danger" });
    if (["APPROVED", "REJECTED", "REVOKED", "PENDING_VERIFICATION"].includes(detail.status)) actions.push({ action: "request-reenrollment", label: "Request re-enrollment", icon: RefreshCw, kind: "outline" });
  }
  const blockedManualApproval = detail?.status === "PENDING_VERIFICATION" && !manualReviewEnabled;
  return <Dialog open={open} onOpenChange={(value) => { if (!value) onOpenChange(false); }}><DialogContent aria-describedby="enrollment-review-description" className="flex max-h-[94dvh] w-[calc(100vw-1rem)] max-w-6xl flex-col gap-0 overflow-hidden rounded-2xl border-slate-200 bg-white p-0 text-slate-800 shadow-2xl sm:w-[calc(100vw-2rem)]"><DialogHeader className="shrink-0 border-b border-slate-200 px-4 py-4 pr-12 text-left sm:px-6"><div className="flex min-w-0 items-start gap-3"><span className="grid size-11 shrink-0 place-items-center rounded-xl bg-rose-50 text-sm font-bold text-[#9D174D]">{initials(employee)}</span><div className="min-w-0"><p className="text-[10px] font-bold uppercase tracking-[0.15em] text-[#9D174D]">Biometric enrollment review</p><DialogTitle className="mt-1 truncate text-lg font-semibold text-slate-900 sm:text-xl">{employeeName(employee)}</DialogTitle><DialogDescription id="enrollment-review-description" className="mt-1 truncate text-xs text-slate-500">{employee?.employeeCode || "Employee details loading"} · {employee?.department?.name || "Department unassigned"} · {employee?.designation?.name || "Designation unassigned"}</DialogDescription></div>{(detail || selected) && <div className="ml-auto mr-2 hidden shrink-0 sm:block"><StatusBadge status={(detail || selected)!.status} /></div>}</div></DialogHeader>
      <div className="admin-scrollbar min-h-0 flex-1 overflow-y-auto px-4 sm:px-6"><nav role="tablist" aria-label="Enrollment review sections" className="admin-scrollbar sticky top-0 z-10 -mx-4 flex gap-1 overflow-x-auto border-b border-slate-200 bg-white px-4 sm:-mx-6 sm:px-6">{tabs.map(([key, name]) => <button key={key} role="tab" id={`face-review-tab-${key}`} aria-selected={tab === key} aria-controls={`face-review-panel-${key}`} type="button" onClick={() => setTab(key)} className={`shrink-0 border-b-2 px-3 py-3 text-xs font-semibold transition sm:px-4 sm:text-sm ${tab === key ? "border-[#9D174D] text-[#9D174D]" : "border-transparent text-slate-500 hover:text-slate-800"}`}>{name}</button>)}</nav>
        {detailLoading && <div className="space-y-4 py-5" role="status"><div className="h-20 animate-pulse rounded-xl bg-slate-100" /><div className="grid gap-3 md:grid-cols-2"><div className="aspect-[4/3] animate-pulse rounded-xl bg-slate-100" /><div className="aspect-[4/3] animate-pulse rounded-xl bg-slate-100" /></div><p className="text-sm text-slate-500">Loading authorized enrollment details…</p></div>}
        {!detailLoading && detailError && <div role="alert" className="my-5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"><p>{detailError}</p><button type="button" className="mt-3 rounded-lg border border-rose-300 bg-white px-3 py-2 font-semibold" onClick={onRetry}>Retry loading review</button></div>}
        {!detailLoading && !detailError && detail && <>
          <div id="face-review-panel-evidence" role="tabpanel" aria-labelledby="face-review-tab-evidence" hidden={tab !== "evidence"} className="space-y-4 py-4">
            <div className="grid gap-3 sm:grid-cols-3"><VerificationCard title="Face match" status={detail.verificationStatus} score={detail.verificationScore} provider={detail.verificationProvider} /><VerificationCard title="Liveness" status={detail.livenessStatus} score={detail.livenessScore} provider={detail.livenessProvider} /><article className="rounded-xl border border-slate-200 bg-slate-50 p-3.5"><div className="flex items-center gap-2 text-sm font-semibold text-slate-900"><CheckCircle2 aria-hidden="true" className="size-4 text-blue-700" />Consent recorded</div><p className="mt-2 text-sm font-semibold text-slate-700">{detail.consentedAt ? "Consent recorded" : "Not recorded"}</p><p className="mt-1 text-xs text-slate-500">{detail.consentedAt ? dateTime(detail.consentedAt, true) : "No consent timestamp available"}</p><p className="mt-2 text-[11px] text-slate-500">Consent is a separate record, not a biometric verification result.</p></article></div>
            <div className="grid min-w-0 gap-4 lg:grid-cols-2"><EvidencePanel key={`reference-${evidenceKey}`} title="Registered profile reference" subtitle="Current authorized employee profile photograph" imageUrl={detail.profilePhotoUrl} emptyMessage="No authorized profile reference is available." /><PrimaryCapture key={`capture-${detail.id}-${evidenceKey}`} captures={detail.captures} /></div>
            {detail.captures.filter((capture) => capture !== primaryCapture(detail.captures)).length > 0 && <section className="rounded-xl border border-slate-200 bg-white p-4"><h3 className="text-sm font-semibold text-slate-900">Additional enrollment captures</h3><p className="mt-1 text-xs text-slate-500">Additional stored captures, if present in this enrollment record.</p><div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{detail.captures.filter((capture) => capture !== primaryCapture(detail.captures)).map((capture) => <figure key={capture.id}><EvidenceImage imageUrl={capture.imageUrl} alt={`Enrollment capture ${human(capture.step)}`} emptyMessage="Capture unavailable" /><figcaption className="mt-2 text-xs font-medium text-slate-700">{human(capture.step)} · {Math.ceil(capture.bytes / 1024)} KB</figcaption><p className="mt-1 text-[11px] text-slate-500">Captured {dateTime(capture.createdAt, true)}</p></figure>)}</div></section>}
            {detail.rejectionReason && <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">Recorded rejection reason: {detail.rejectionReason}</p>}{detail.revocationReason && <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">Recorded revocation reason: {detail.revocationReason}</p>}
          </div>
          <div id="face-review-panel-details" role="tabpanel" aria-labelledby="face-review-tab-details" hidden={tab !== "details"} className="py-4"><div className="grid gap-3 sm:grid-cols-2"><DetailCard title="Enrollment" icon={Fingerprint} rows={[["Enrollment reference", detail.id], ["Employee ID", detail.employee.employeeCode], ["Employee name", employeeName(detail.employee)], ["Department", detail.employee.department?.name || "Unassigned"], ["Designation", detail.employee.designation?.name || "Unassigned"], ["Submission", dateTime(detail.submittedAt || detail.createdAt, true)], ["Current status", human(detail.status)]]} /><DetailCard title="Verification and consent" icon={ShieldCheck} rows={[["Face-match result", human(detail.verificationStatus)], ["Face-match provider", detail.verificationProvider || "Not recorded"], ["Face-match score", detail.verificationScore === null ? "Not available" : String(detail.verificationScore)], ["Liveness result", human(detail.livenessStatus)], ["Liveness provider", detail.livenessProvider || "Not recorded"], ["Liveness score", detail.livenessScore === null ? "Not available" : String(detail.livenessScore)], ["Consent", detail.consentedAt ? "Recorded" : "Not recorded"], ["Consent timestamp", dateTime(detail.consentedAt, true)]]} /><ReviewDecisionDetail detail={detail} /><DetailCard title="Other enrollment dates" icon={CalendarClock} rows={[["Enrollment record created", dateTime(detail.createdAt, true)], ["Last updated", dateTime(detail.updatedAt, true)], ["Re-enrollment requested", dateTime(detail.reenrollmentRequestedAt, true)], ["Revoked", dateTime(detail.revokedAt, true)]]} /></div></div>
          <div id="face-review-panel-history" role="tabpanel" aria-labelledby="face-review-tab-history" hidden={tab !== "history"} className="py-4"><AuditTimeline audit={detail.audit} /></div>
        </>}
      </div>
      <footer className="flex shrink-0 flex-col gap-3 border-t border-slate-200 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6"><div className="flex flex-wrap items-center gap-2">{actions.map(({ action, label, icon: Icon, kind }) => <button key={action} type="button" disabled={detailLoading || Boolean(detailError)} onClick={() => onDecision(action)} className={`${kind === "primary" ? primaryButton : kind === "danger" ? "inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-rose-700 px-4 text-sm font-semibold text-white transition hover:bg-rose-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-700 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50" : secondaryButton}`}><Icon aria-hidden="true" className="size-4" />{label}</button>)}{blockedManualApproval && <span className="basis-full text-xs text-amber-800">Manual approval is disabled; provider verification must pass before approval.</span>}{!detailLoading && detail && !actions.length && <span className="text-xs text-slate-500">No lifecycle action is available for this enrollment status.</span>}</div><button type="button" className={secondaryButton} onClick={onClose}>Close</button></footer>
    </DialogContent></Dialog>;
}

function VerificationCard({ title, status, score, provider }: { title: string; status: CheckStatus; score: number | null; provider: string | null }) {
  const result = checkPresentation(status); const Icon = result.icon;
  return <article className={`rounded-xl border p-3.5 ${result.detail}`}><div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold">{title}</h3><Icon aria-hidden="true" className="size-4" /></div><p className="mt-2 text-sm font-semibold">{result.label}</p><p className="mt-1 text-xs">{score === null ? "Score not available" : `Provider score: ${score}`}</p><p className="mt-1 truncate text-[11px] opacity-75">{provider ? `Provider: ${provider}` : "Provider not recorded"}</p></article>;
}

function PrimaryCapture({ captures }: { captures: Capture[] }) {
  const capture = primaryCapture(captures);
  return <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-3.5"><div className="mb-3 flex flex-wrap items-start justify-between gap-2"><div><h3 className="text-sm font-semibold text-slate-900">Enrollment photograph</h3><p className="mt-0.5 text-xs text-slate-500">Submitted face capture · {human(capture?.step || "STRAIGHT")}</p></div>{capture && <span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-medium text-slate-600">{Math.ceil(capture.bytes / 1024)} KB</span>}</div>{capture ? <EvidenceImage imageUrl={capture.imageUrl} alt="Submitted face enrollment capture" emptyMessage="The submitted capture is unavailable." /> : <EvidenceImage imageUrl={null} alt="Submitted enrollment capture" emptyMessage="No enrollment capture is available." />}{capture && <p className="mt-2 text-[11px] text-slate-500">Captured {dateTime(capture.createdAt, true)}</p>}</section>;
}
function primaryCapture(captures: Capture[]) { return captures.find((capture) => capture.step === "STRAIGHT") || captures[0] || null; }

function EvidencePanel({ title, subtitle, imageUrl, emptyMessage }: { title: string; subtitle: string; imageUrl: string | null; emptyMessage: string }) {
  return <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-3.5"><div className="mb-3"><h3 className="text-sm font-semibold text-slate-900">{title}</h3><p className="mt-0.5 text-xs text-slate-500">{subtitle}</p></div><EvidenceImage imageUrl={imageUrl} alt={title} emptyMessage={emptyMessage} /></section>;
}

function EvidenceImage({ imageUrl, alt, emptyMessage }: { imageUrl: string | null; alt: string; emptyMessage: string }) {
  const [state, setState] = useState<"loading" | "loaded" | "unavailable">(imageUrl ? "loading" : "unavailable");
  useEffect(() => { setState(imageUrl ? "loading" : "unavailable"); }, [imageUrl]);
  return <div className="relative aspect-[4/3] min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-100"><div className="absolute inset-0 grid place-items-center p-4 text-center">{state === "loading" ? <span className="text-xs text-slate-500">Loading private evidence…</span> : <span className="max-w-xs text-xs text-slate-500">{state === "unavailable" ? emptyMessage : "Evidence unavailable"}</span>}</div>{imageUrl && <Image unoptimized fill src={imageUrl} alt={alt} referrerPolicy="no-referrer" className={`object-contain ${state === "loaded" ? "opacity-100" : "opacity-0"}`} onLoad={() => setState("loaded")} onError={() => setState("unavailable")} />}</div>;
}

function DetailCard({ title, icon: Icon, rows }: { title: string; icon: LucideIcon; rows: [string, string][] }) {
  return <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-4"><h3 className="mb-4 flex items-center gap-2 text-sm font-semibold text-slate-900"><span className="grid size-8 place-items-center rounded-lg bg-rose-50 text-[#9D174D]"><Icon aria-hidden="true" className="size-4" /></span>{title}</h3><dl className="grid gap-3 sm:grid-cols-2">{rows.map(([name, value]) => <div key={name} className="min-w-0"><dt className="text-[11px] font-medium text-slate-500">{name}</dt><dd className="mt-1 break-words text-xs font-medium text-slate-800">{value}</dd></div>)}</dl></section>;
}

function ReviewDecisionDetail({ detail }: { detail: Detail }) {
  const decision = [...detail.audit].reverse().find((event) => ["APPROVED", "REJECTED", "REVOKED", "REENROLLMENT_REQUIRED"].includes(event.action));
  const details = decision?.details && typeof decision.details === "object" ? decision.details as Record<string, unknown> : null;
  const reviewer = decision?.actor ? `${decision.actor.firstName} ${decision.actor.lastName}` : "Not recorded";
  const decisionLabel = details?.manualReview === true ? "Approved by Super Admin manual review" : detail.status === "APPROVED" ? "Approved after provider verification" : decision ? human(decision.action) : "No review decision recorded";
  return <DetailCard title="Review decision" icon={KeyRound} rows={[["Decision", decisionLabel], ["Reviewer", reviewer], ["Review timestamp", dateTime(detail.reviewedAt || decision?.createdAt, true)], ["Recorded reason", decision?.reason || detail.rejectionReason || detail.revocationReason || "No reason recorded"]]} />;
}

function AuditTimeline({ audit }: { audit: Audit[] }) {
  const events = [...audit].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  if (!events.length) return <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-5 py-10 text-center"><History aria-hidden="true" className="mx-auto size-6 text-slate-400" /><h3 className="mt-3 text-sm font-semibold text-slate-900">No audit events</h3><p className="mt-1 text-sm text-slate-500">Recorded enrollment activity will appear here.</p></div>;
  return <ol className="relative ml-2 space-y-0 border-l border-slate-200">{events.map((event, index) => { const icon = auditIcon(event.action); const Icon = icon.icon; return <li key={`${event.action}-${event.createdAt}-${index}`} className="relative pb-5 pl-7 last:pb-0"><span className={`absolute -left-[15px] top-0 grid size-7 place-items-center rounded-full ring-4 ring-white ${icon.tone}`}><Icon aria-hidden="true" className="size-3.5" /></span><div className="flex flex-wrap items-center gap-x-3 gap-y-1"><h3 className="text-sm font-semibold text-slate-900">{human(event.action)}</h3><span className="text-xs text-slate-500">{dateTime(event.createdAt, true)}</span></div><p className="mt-1 text-xs text-slate-600">{event.actor ? `${event.actor.firstName} ${event.actor.lastName}` : "System"}</p>{event.reason && <p className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">Reason: {event.reason}</p>}</li>; })}</ol>;
}
function auditIcon(action: string): { icon: LucideIcon; tone: string } {
  if (action === "APPROVED") return { icon: BadgeCheck, tone: "bg-emerald-100 text-emerald-700" };
  if (action === "REJECTED" || action === "REVOKED") return { icon: ShieldX, tone: "bg-rose-100 text-rose-700" };
  if (action.includes("REENROLLMENT")) return { icon: RefreshCw, tone: "bg-blue-100 text-blue-700" };
  if (action === "EVIDENCE_VIEWED") return { icon: Eye, tone: "bg-violet-100 text-violet-700" };
  if (action === "VERIFICATION_FAILED") return { icon: XCircle, tone: "bg-amber-100 text-amber-800" };
  return { icon: Info, tone: "bg-slate-100 text-slate-600" };
}

function DecisionDialog({ action, employee, enrollmentStatus, reason, setReason, error, busy, copy, onOpenChange, onSubmit }: { action: DecisionAction | null; employee: Person | null; enrollmentStatus?: string; reason: string; setReason: (reason: string) => void; error: string; busy: boolean; copy: DecisionCopy | null; onOpenChange: (open: boolean) => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) {
  return <Dialog open={action !== null} onOpenChange={onOpenChange}><DialogContent className="w-[calc(100vw-1rem)] max-w-lg rounded-2xl border-slate-200 bg-white text-slate-800 shadow-2xl"><DialogHeader className="pr-8 text-left"><DialogTitle className="text-lg font-semibold text-slate-900">{copy?.title || "Confirm enrollment action"}</DialogTitle><DialogDescription className="mt-1 text-sm text-slate-500">{employeeName(employee)} · {employee?.employeeCode || "Employee"} · {human(enrollmentStatus)}</DialogDescription></DialogHeader><form onSubmit={onSubmit} className="mt-2 space-y-4"><div className={`rounded-xl border p-3 text-sm ${copy?.destructive ? "border-rose-200 bg-rose-50 text-rose-800" : "border-slate-200 bg-slate-50 text-slate-700"}`}>{copy?.explanation}</div>{action === "approve" && <p className="text-xs text-slate-500">Review the reference photo and submitted capture in the evidence tab before confirming.</p>}<label className="block text-sm"><span className="mb-1.5 block text-xs font-semibold text-slate-700">Reason {copy?.requiredReason ? <span className="text-rose-600">(required)</span> : <span className="font-normal text-slate-400">(optional)</span>}</span><textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={1000} required={copy?.requiredReason} className="min-h-24 w-full resize-y rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-[#9D174D] focus:ring-2 focus:ring-[#9D174D]/15" placeholder={copy?.requiredReason ? "Enter the decision reason" : "Add a note if needed"} /></label>{error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}<div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4"><button type="button" className={secondaryButton} disabled={busy} onClick={() => onOpenChange(false)}>Cancel</button><button type="submit" disabled={busy} className={copy?.destructive ? "inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-rose-700 px-4 text-sm font-semibold text-white hover:bg-rose-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-700 disabled:opacity-60" : primaryButton}>{busy ? "Submitting…" : copy?.submitLabel || "Confirm"}</button></div></form></DialogContent></Dialog>;
}
