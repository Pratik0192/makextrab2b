"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import api from "@/lib/axios";
import { toast } from "sonner";
import { Banknote, CalendarCheck, CalendarDays, Calculator, Check, ChevronDown, ChevronUp, Clock3, Eye, FileClock, FileText, LockKeyhole, MoreHorizontal, RotateCcw, Search, ShieldAlert, SlidersHorizontal, Timer, UserCheck, UserRoundX, Users, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import type { LucideIcon } from "lucide-react";

type DayResult = {
  date: string;
  status: string;
  scheduledStart: string | null;
  scheduledEnd: string | null;
  actualCheckInAt: string | null;
  actualCheckOutAt: string | null;
  policyVersion: string | null;
  checkoutSource: string | null;
  automaticCheckoutProcessedAt: string | null;
  attendanceDurationMinutes: number | null;
  scheduledWorkingMinutes: number | null;
  grossWorkedMinutes: number | null;
  netWorkedMinutes: number | null;
  actualLateMinutes: number | null;
  chargeableLateMinutes: number | null;
  actualEarlyDepartureMinutes: number | null;
  chargeableEarlyDepartureMinutes: number | null;
  potentialOvertimeMinutes: number | null;
  approvedOvertimeMinutes: number;
  paidDayContribution: number | null;
  unpaidDayContribution: number | null;
  lateDeduction: string | null;
  earlyDepartureDeduction: string | null;
  exception: string | null;
};
type SummaryEmployee = {
  id: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  department: { name: string } | null;
  designation: { name: string } | null;
};
type Result = {
  employee: {
    id: string;
    employeeCode: string;
    firstName: string;
    lastName: string;
    department: string | null;
    designation: string | null;
  };
  counts: Record<string, number>;
  totals: Record<string, number>;
  monthlyPolicy?: { policyVersion: string; selectedMonth: string; totalCalendarDays: number; weeklyOffDates: string[]; applicableWeeklyOffDays: number; salaryDivisor: number | null; eligibleWorkingDays: number; referenceRule: string };
  salary: Record<string, string | number | null>;
  days: DayResult[];
};
type Summary = {
  id: string;
  month: string;
  status: string;
  calculationStatus: string;
  blockingIssues: unknown;
  approvalBlockers?: string[];
  configurationSnapshot?: unknown;
  result: Result;
  paidDays: string;
  totalAttendanceImpact: string;
  calculatedAt: string;
  reviewedAt: string | null;
  approvedAt: string | null;
  lockedAt: string | null;
  version: number;
  employee: SummaryEmployee;
};
type Master = { id: string; name: string };
const monthToday = () =>
  new Date()
    .toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })
    .slice(0, 7);
const fieldClass = "mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-rose-300 focus:ring-2 focus:ring-rose-100";
const dayStatuses = ["PRESENT", "LATE", "ABSENT", "HALF_DAY", "SHORT_ATTENDANCE", "PAID_LEAVE", "UNPAID_LEAVE", "WEEKLY_OFF", "IN_PROGRESS", "NOT_EMPLOYED", "FUTURE", "BLOCKED", "EXCEPTION", "CORRECTION_PENDING", "MISSING_CHECK_IN", "MISSING_CHECK_OUT", "MISSING_AUTO_CHECKOUT", "INVALID_SEQUENCE", "PUBLIC_HOLIDAY", "OTHER_PAYABLE"];
function formatMonth(value: string) {
  const [year, month] = value.split("-").map(Number);
  return Number.isInteger(year) && Number.isInteger(month)
    ? new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, 1)))
    : value;
}
function titleCase(value: string) {
  return value.toLowerCase().replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}
function dateOnly(value: string) {
  const date = new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).format(date);
}
function weekdayName(value: string) {
  const date = new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("en-IN", { weekday: "long", timeZone: "UTC" }).format(date);
}
function clockTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }).format(date);
}
function dateTimeInKolkata(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }).format(date);
}
type SummaryAction = "approve" | "protect" | "reopen";
function transitionHeading(action: SummaryAction) {
  return action === "approve" ? "Approve this attendance summary" : action === "protect" ? "Complete payroll protection" : "Reopen this attendance summary";
}
function transitionConsequence(action: SummaryAction) {
  return action === "approve" ? "Approving this attendance summary will protect the calculated records and make them available for payroll preparation." : action === "protect" ? "This previously approved summary will be protected for payroll. Its original approving administrator and timestamp will be preserved." : "Reopening clears approval and protection, then marks this summary as needing recalculation. A reason is required; finalized payroll safeguards remain enforced by the server.";
}
type BulkPreview = { month: string; scope: string; total: number; eligible: number; blocked: number; alreadyApproved: number; requiresCalculation: number; legacyProtection: number; candidates: Array<{ id: string; version: number }> };
type BulkResult = { month: string; scope: string; total: number; approved: Array<{ employee: string }>; skipped: Array<{ employee: string; reason: string }>; failed: Array<{ employee: string; reason: string }> };
const readableMinutes = (value: number | null | undefined) => {
  if (value === null || value === undefined) return "—";
  const hours = Math.floor(value / 60),
    minutes = value % 60;
  return `${hours ? `${hours}h ` : ""}${minutes}m`;
};
const inr = (value: unknown) =>
  typeof value === "string" || typeof value === "number"
    ? `₹${Number(value).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : "—";
const errorText = (error: unknown) =>
  (() => { const raw = (error as { response?: { data?: { error?: string | { message?: string } } } })?.response?.data?.error; return typeof raw === "string" ? raw : raw?.message || "The attendance summary request failed."; })();
const blockersFor = (item: Summary) =>
  item.approvalBlockers?.length ? item.approvalBlockers : Array.isArray(item.blockingIssues)
    ? item.blockingIssues.filter((issue): issue is string => typeof issue === "string")
    : [];
function snapshotLabel(value: string) {
  return value.replaceAll("_", " ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/\b\w/g, (letter) => letter.toUpperCase());
}
function SnapshotDetails({ value }: { value: unknown }) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return <p className="mt-2 text-xs text-slate-500">No configuration details available.</p>;
  const entries = Object.entries(value as Record<string, unknown>);
  if (!entries.length) return <p className="mt-2 text-xs text-slate-500">No configuration details available.</p>;
  return <dl className="mt-2 grid gap-2 sm:grid-cols-2">{entries.map(([key, entry]) => {
    const nested = entry !== null && typeof entry === "object";
    const display = entry === null || entry === undefined ? "Not set" : typeof entry === "boolean" ? entry ? "Yes" : "No" : Array.isArray(entry) ? entry.length ? entry.map((item) => typeof item === "string" || typeof item === "number" ? String(item) : "Configured item").join(", ") : "None" : typeof entry === "object" ? "Configured" : String(entry);
    return <div key={key} className="min-w-0 rounded-lg border border-slate-200 bg-white p-2.5"><dt className="text-[10px] font-medium text-slate-500">{snapshotLabel(key)}</dt><dd className="mt-1 break-words text-xs font-semibold text-slate-800">{display}</dd>{nested && !Array.isArray(entry) && <dd className="mt-2 border-t border-slate-100 pt-2"><SnapshotDetails value={entry} /></dd>}</div>;
  })}</dl>;
}
const usesAutomaticPolicyOnly = (days: DayResult[]) => days.length > 0 && days.every((day) => day.policyVersion === "CHECK_IN_LATE_DEDUCTION_V1" || day.status === "NOT_EMPLOYED" || day.status === "FUTURE");

export default function AttendanceSummaryAdmin({ initialMonth, initialQuery = "" }: { initialMonth?: string; initialQuery?: string }) {
  const [month, setMonth] = useState(initialMonth || monthToday());
  const [query, setQuery] = useState(initialQuery);
  const [status, setStatus] = useState("");
  const [calculationStatus, setCalculationStatus] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [designationId, setDesignationId] = useState("");
  const [departments, setDepartments] = useState<Master[]>([]);
  const [designations, setDesignations] = useState<Master[]>([]);
  const [items, setItems] = useState<Summary[]>([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [pendingExceptions, setPendingExceptions] = useState(0);
  const [pendingCorrections, setPendingCorrections] = useState(0);
  const [approvalEligible, setApprovalEligible] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [transitioning, setTransitioning] = useState<{ id: string; action: SummaryAction } | null>(null);
  const [detail, setDetail] = useState<Summary | null>(null);
  const [detailLoadingId, setDetailLoadingId] = useState<string | null>(null);
  const [dayStatusFilter, setDayStatusFilter] = useState("ALL");
  const [hideNotEmployed, setHideNotEmployed] = useState(false);
  const [detailedDays, setDetailedDays] = useState(false);
  const [expandedDay, setExpandedDay] = useState<string | null>(null);
  const [pendingTransition, setPendingTransition] = useState<{ item: Summary; action: SummaryAction } | null>(null);
  const [transitionReason, setTransitionReason] = useState("");
  const [transitionError, setTransitionError] = useState("");
  const [pendingCalculation, setPendingCalculation] = useState<{ employee?: SummaryEmployee } | null>(null);
  const [calculationError, setCalculationError] = useState("");
  const [openMoreId, setOpenMoreId] = useState<string | null>(null);
  const [bulkPreview, setBulkPreview] = useState<BulkPreview | null>(null);
  const [bulkResult, setBulkResult] = useState<BulkResult | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkError, setBulkError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await api.get("/api/hrms/attendance/summaries", {
        params: {
          month,
          page,
          q: query,
          status: status || undefined,
          calculationStatus: calculationStatus || undefined,
          departmentId: departmentId || undefined,
          designationId: designationId || undefined,
        },
        headers: { "Cache-Control": "no-store" },
      });
      setItems(response.data.items || []);
      setPages(response.data.pagination?.pages || 1);
      setTotal(response.data.pagination?.total || 0);
      setPendingExceptions(response.data.pendingExceptions || 0);
      setPendingCorrections(response.data.pendingCorrections || 0);
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setLoading(false);
    }
  }, [
    month,
    page,
    query,
    status,
    calculationStatus,
    departmentId,
    designationId,
  ]);
  const refreshApprovalCount = useCallback(async () => {
    try {
      const response = await api.get<BulkPreview>("/api/hrms/attendance/summaries/bulk-approve", { params: { month }, headers: { "Cache-Control": "no-store" } });
      setApprovalEligible(response.data.eligible);
    } catch { setApprovalEligible(null); }
  }, [month]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    void refreshApprovalCount();
  }, [refreshApprovalCount]);
  useEffect(() => {
    const refresh = () => {
      void load();
      void refreshApprovalCount();
    };
    window.addEventListener("hrms-attendance-summary-refresh", refresh);
    return () =>
      window.removeEventListener("hrms-attendance-summary-refresh", refresh);
  }, [load, refreshApprovalCount]);
  useEffect(() => {
    void Promise.all([
      api.get("/api/hrms/departments"),
      api.get("/api/hrms/designations"),
    ])
      .then(([d, g]) => {
        setDepartments(d.data.items || []);
        setDesignations(g.data.items || []);
      })
      .catch(() => undefined);
  }, []);

  function requestCalculation(employee?: SummaryEmployee) {
    setPendingCalculation({ employee });
    setCalculationError("");
  }

  async function calculate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const response = await api.post(
        "/api/hrms/attendance/summaries/calculate",
        { month, ...(pendingCalculation?.employee ? { employeeId: pendingCalculation.employee.id } : {}) },
      );
      toast.success(
        `Calculated ${response.data.calculated} employee ${response.data.calculated === 1 ? "summary" : "summaries"}.`,
      );
      setPendingCalculation(null);
      await load();
      await refreshApprovalCount();
    } catch (error) {
      const message = errorText(error);
      setCalculationError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  }

  async function openDetail(item: Summary) {
    setDetailLoadingId(item.id);
    try {
      const response = await api.get(
        `/api/hrms/attendance/summaries/${item.id}`,
        { headers: { "Cache-Control": "no-store" } },
      );
      setDayStatusFilter("ALL");
      setHideNotEmployed(false);
      setDetailedDays(false);
      setExpandedDay(null);
      setDetail({ ...response.data.item, approvalBlockers: item.approvalBlockers });
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setDetailLoadingId(null);
    }
  }

  async function transition(
    item: Summary,
    action: SummaryAction,
  ) {
    if (action === "approve" && item.calculationStatus !== "READY") {
      const blockers = blockersFor(item);
      toast.error(
        blockers.length
          ? `This summary cannot be approved yet: ${blockers.join(" · ")}`
          : "This summary has calculation blockers. Recalculate it and resolve the listed blockers before continuing.",
      );
      return;
    }
    setPendingTransition({ item, action });
    setTransitionReason("");
    setTransitionError("");
  }

  async function submitTransition(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!pendingTransition || busy) return;
    const { item, action } = pendingTransition;
    const reason = transitionReason.trim();
    if (action === "reopen" && !reason) { setTransitionError("A reopening reason is required."); return; }
    setBusy(true);
    setTransitioning({ id: item.id, action });
    try {
      const response = await api.post(
        `/api/hrms/attendance/summaries/${item.id}`,
        { action, version: item.version, reason },
      );
      toast.success(action === "approve" ? "Attendance approved and protected for payroll." : action === "protect" ? "Legacy approval protection completed." : "Attendance summary reopened.");
      setPendingTransition(null);
      if (detail?.id === item.id) setDetail(response.data.item);
      await load();
      await refreshApprovalCount();
    } catch (error) {
      const message = errorText(error);
      setTransitionError(message);
      toast.error(message);
    } finally {
      setTransitioning(null);
      setBusy(false);
    }
  }

  async function requestBulkApproval() {
    if (busy || bulkBusy) return;
    setBulkBusy(true); setBulkError(""); setBulkResult(null);
    try {
      const response = await api.get<BulkPreview>("/api/hrms/attendance/summaries/bulk-approve", { params: { month }, headers: { "Cache-Control": "no-store" } });
      setBulkPreview(response.data);
    } catch (error) { const message = errorText(error); setBulkError(message); toast.error(message); }
    finally { setBulkBusy(false); }
  }

  async function approveAllReady() {
    if (busy || bulkBusy) return;
    setBulkBusy(true); setBulkError("");
    try {
      if (!bulkPreview) return;
      const response = await api.post<BulkResult>("/api/hrms/attendance/summaries/bulk-approve", { month: bulkPreview.month, previewTotal: bulkPreview.total, candidates: bulkPreview.candidates });
      setBulkResult(response.data);
      const approvedCount = response.data.approved.length;
      toast.success(`Approved and protected ${approvedCount} ${approvedCount === 1 ? "summary" : "summaries"}; ${response.data.skipped.length} skipped, ${response.data.failed.length} failed.`);
      await load();
      await refreshApprovalCount();
    } catch (error) { const message = errorText(error); setBulkError(message); toast.error(message); }
    finally { setBulkBusy(false); }
  }

  const overview = useMemo(
    () =>
      items.reduce(
        (totals, item) => {
          const result = item.result;
          for (const key of [
            "presentDays",
            "absentDays",
            "halfDays",
            "paidLeaveDays",
            "unpaidLeaveDays",
            "weeklyOffs",
            "lateArrivals",
            "actualLateMinutes",
            "actualEarlyDepartureMinutes",
            "potentialOvertimeMinutes",
          ]) {
            const source = key in result.counts ? result.counts : result.totals;
            totals[key] = (totals[key] || 0) + (Number(source[key]) || 0);
          }
          totals.totalAttendanceImpact =
            (totals.totalAttendanceImpact || 0) +
            (Number(item.totalAttendanceImpact) || 0);
          return totals;
        },
        {} as Record<string, number>,
      ),
    [items],
  );
  const automaticPolicyOnly = items.length > 0 && items.every((item) => usesAutomaticPolicyOnly(item.result.days));
  const filtersApplied = Boolean(query || status || calculationStatus || departmentId || designationId);
  const visibleDays = useMemo(() => (detail?.result.days ?? []).filter((day) => (dayStatusFilter === "ALL" || day.status === dayStatusFilter) && (!hideNotEmployed || day.status !== "NOT_EMPLOYED")), [detail, dayStatusFilter, hideNotEmployed]);
  const dayFiltersApplied = dayStatusFilter !== "ALL" || hideNotEmployed;
  const dayFilterDescription = [dayStatusFilter !== "ALL" ? titleCase(dayStatusFilter) : null, hideNotEmployed ? "Not employed hidden" : null].filter(Boolean).join(" · ");
  function clearDayFilters() {
    setDayStatusFilter("ALL");
    setHideNotEmployed(false);
    setExpandedDay(null);
  }
  function clearFilters() {
    setQuery(""); setStatus(""); setCalculationStatus(""); setDepartmentId(""); setDesignationId(""); setPage(1);
  }

  return (
    <section className="mt-6 min-w-0 space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5" style={{ colorScheme: "light" }}>
      <header className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3"><span className="grid size-11 shrink-0 place-items-center rounded-xl border border-pink-100 bg-pink-50 text-[#9D174D]"><Calculator aria-hidden="true" className="size-5" /></span><div><h2 className="text-lg font-semibold text-slate-900">Monthly attendance summary</h2><p className="mt-1 text-xs text-slate-500">Payroll preparation estimates · selected month in Asia/Kolkata (IST)</p></div></div>
        <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={busy || bulkBusy || loading} onClick={() => void requestBulkApproval()} className="h-10 shrink-0 gap-2 rounded-lg border-slate-200 px-3 text-sm font-semibold text-slate-700">{bulkBusy && !bulkPreview ? <span className="size-4 animate-spin rounded-full border-2 border-slate-300 border-t-slate-700" /> : <Check aria-hidden="true" className="size-4" />}Approve all ready</Button><Button type="button" disabled={busy || bulkBusy || loading} onClick={() => requestCalculation()} className="h-10 shrink-0 rounded-lg bg-[#9D174D] px-4 text-sm font-semibold text-white shadow-sm hover:bg-[#831341]">{busy ? <span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> : <Calculator aria-hidden="true" className="size-4" />}{busy ? "Working…" : "Calculate month"}</Button></div>
      </header>
      <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-sm font-semibold text-slate-900">{formatMonth(month)}</p><p className="text-xs text-slate-500">Attendance and deduction estimates are not payroll payments.</p></div>{filtersApplied && <Button type="button" variant="ghost" onClick={clearFilters} className="h-9 gap-1.5 px-2.5 text-xs text-slate-600 hover:text-[#9D174D]"><X className="size-3.5" />Clear filters</Button>}</div>
      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
        <Filter label="Month"><input type="month" value={month} disabled={bulkBusy} onChange={(event) => { setMonth(event.target.value); setPage(1); setBulkPreview(null); setBulkResult(null); }} className={fieldClass} /></Filter>
        <Filter label="Employee"><div className="relative"><Search aria-hidden="true" className="absolute left-3 top-3 size-4 text-slate-400" /><input value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} placeholder="Name or employee ID" className={`${fieldClass} pl-9`} /></div></Filter>
        <Filter label="Department"><select value={departmentId} onChange={(event) => { setDepartmentId(event.target.value); setPage(1); }} className={fieldClass}><option value="">All departments</option>{departments.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Filter>
        <Filter label="Designation"><select value={designationId} onChange={(event) => { setDesignationId(event.target.value); setPage(1); }} className={fieldClass}><option value="">All designations</option>{designations.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Filter>
        <Filter label="Workflow status"><select value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }} className={fieldClass}><option value="">All statuses</option><option value="DRAFT">Draft</option><option value="CALCULATED">Calculated</option><option value="APPROVED">Approved</option></select></Filter>
        <Filter label="Calculation status"><select value={calculationStatus} onChange={(event) => { setCalculationStatus(event.target.value); setPage(1); }} className={fieldClass}><option value="">All calculations</option><option value="READY">Ready</option><option value="BLOCKED">Blocked</option></select></Filter>
      </div>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-6">
        <SummaryMetric label="Employees" value={total.toLocaleString("en-IN")} note="Filtered summaries" icon={Users} tone="blue" />
        <SummaryMetric label="Present days" value={overview.presentDays ?? 0} note="Employee-days · current page" icon={UserCheck} tone="green" />
        <SummaryMetric label="Absent days" value={overview.absentDays ?? 0} note="Employee-days · current page" icon={UserRoundX} tone="red" />
        <SummaryMetric label="Paid leave" value={overview.paidLeaveDays ?? 0} note="Employee-days · current page" icon={CalendarCheck} tone="violet" />
        <SummaryMetric label="Unpaid leave" value={overview.unpaidLeaveDays ?? 0} note="Employee-days · current page" icon={CalendarDays} tone="amber" />
        <SummaryMetric label="Late minutes" value={readableMinutes(overview.actualLateMinutes)} note="Actual time · current page" icon={Clock3} tone="amber" />
        <SummaryMetric label="Early minutes" value={automaticPolicyOnly ? "Not tracked" : readableMinutes(overview.actualEarlyDepartureMinutes)} note={automaticPolicyOnly ? "Historical policy only" : "Historical policy · current page"} icon={Clock3} tone="slate" />
        <SummaryMetric label="Potential overtime" value={automaticPolicyOnly ? "Not tracked" : readableMinutes(overview.potentialOvertimeMinutes)} note="Historical policy · not compensation" icon={Timer} tone="blue" />
        <SummaryMetric label="Estimated attendance deduction" value={inr(overview.totalAttendanceImpact)} note="Current page · estimate" icon={Banknote} tone="red" />
        <SummaryMetric label="Open exceptions" value={pendingExceptions} note="Selected month" icon={ShieldAlert} tone="amber" />
        <SummaryMetric label="Pending corrections" value={pendingCorrections} note="Selected month" icon={FileClock} tone="violet" />
        <SummaryMetric label="Ready to approve" value={approvalEligible ?? "—"} note="Selected month · all employees" icon={Check} tone="green" />
      </div>
      <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm" aria-label="Monthly employee summaries">
        {loading && <div role="status" className="border-b border-slate-100 px-4 py-2 text-xs text-slate-500">Refreshing monthly summaries…</div>}
        <div className="admin-scrollbar overflow-x-auto">
          <table className="w-full min-w-[1260px] text-left text-xs">
            <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-500"><tr>{["Employee", "Working", "Present", "Absent", "Half-days", "Paid days", "Late", "Early", "Potential OT", "Estimated impact", "Workflow / readiness", "Actions"].map((name) => <th key={name} scope="col" className={`whitespace-nowrap px-3 py-3 ${["Working", "Present", "Absent", "Half-days", "Paid days", "Late", "Early", "Potential OT", "Estimated impact"].includes(name) ? "text-right" : ""}`}>{name}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((item) => {
                const result = item.result;
                const totals = result.totals;
                const counts = result.counts;
                const revisedPolicy = usesAutomaticPolicyOnly(result.days);
                const needsCalculation = item.status === "DRAFT";
                const hasApprovalBlockers = Boolean(item.approvalBlockers?.length);
                const nextAction: SummaryAction | null = ["CALCULATED", "REVIEWED"].includes(item.status) && item.calculationStatus === "READY" && !hasApprovalBlockers ? "approve" : item.status === "APPROVED" && !item.lockedAt && !hasApprovalBlockers ? "protect" : null;
                const canShowBlockers = item.status !== "DRAFT" && (item.calculationStatus === "BLOCKED" || hasApprovalBlockers);
                return <tr key={item.id} className="align-middle transition-colors hover:bg-slate-50/80">
                  <td className="px-3 py-3"><div className="flex min-w-[210px] items-center gap-2.5"><span className="grid size-9 shrink-0 place-items-center rounded-full bg-rose-50 text-[11px] font-bold text-[#9D174D]">{item.employee.firstName.slice(0, 1)}{item.employee.lastName.slice(0, 1)}</span><div className="min-w-0"><p className="truncate font-semibold text-slate-900">{item.employee.firstName} {item.employee.lastName}</p><p className="mt-0.5 truncate text-[10px] text-slate-500">{item.employee.employeeCode} · {item.employee.department?.name || "No department"}</p></div></div></td>
                  <NumericCell value={counts.scheduledWorkingDays ?? "—"} />
                  <NumericCell value={counts.presentDays ?? "—"} />
                  <NumericCell value={counts.absentDays ?? "—"} />
                  <NumericCell value={counts.halfDays ?? "—"} />
                  <NumericCell value={item.paidDays} />
                  <NumericCell value={readableMinutes(totals.actualLateMinutes)} />
                  <NumericCell value={revisedPolicy ? "Not tracked" : readableMinutes(totals.actualEarlyDepartureMinutes)} />
                  <NumericCell value={revisedPolicy ? "Not tracked" : readableMinutes(totals.potentialOvertimeMinutes)} />
                  <NumericCell value={inr(item.totalAttendanceImpact)} />
                  <td className="whitespace-nowrap px-3 py-3"><div className="flex flex-col items-start gap-1.5"><WorkflowBadge status={item.status} lockedAt={item.lockedAt} /><ReadinessBadge status={hasApprovalBlockers ? "BLOCKED" : item.calculationStatus} workflowStatus={item.status} /></div></td>
                  <td className="px-3 py-3"><div className="flex min-w-[195px] items-center gap-1.5">
                    <Button type="button" variant={canShowBlockers ? "default" : "outline"} size="sm" disabled={busy || bulkBusy || detailLoadingId === item.id} onClick={() => void openDetail(item)} className={`h-8 gap-1.5 rounded-lg px-2.5 text-[11px] ${canShowBlockers ? "bg-[#9D174D] text-white hover:bg-[#831341]" : "border-slate-200 text-slate-700"}`}>{detailLoadingId === item.id ? <span className="size-3.5 animate-spin rounded-full border-2 border-slate-300 border-t-slate-700" /> : canShowBlockers ? <ShieldAlert aria-hidden="true" className="size-3.5" /> : <FileText aria-hidden="true" className="size-3.5" />}{detailLoadingId === item.id ? "Opening…" : canShowBlockers ? "View blockers" : "Breakdown"}</Button>
                    {(needsCalculation || nextAction) && <Button type="button" disabled={busy || bulkBusy} onClick={() => needsCalculation ? requestCalculation(item.employee) : nextAction && void transition(item, nextAction)} className={`h-8 rounded-lg px-2.5 text-[11px] text-white ${nextAction === "protect" ? "bg-emerald-700 hover:bg-emerald-800" : "bg-[#9D174D] hover:bg-[#831341]"}`}>{transitioning?.id === item.id ? <span className="size-3 animate-spin rounded-full border-2 border-white/40 border-t-white" /> : needsCalculation ? <Calculator className="size-3.5" /> : nextAction === "protect" ? <LockKeyhole className="size-3.5" /> : <Check className="size-3.5" />}{transitioning?.id === item.id ? "Working…" : needsCalculation ? "Calculate" : nextAction === "protect" ? "Complete protection" : "Approve"}</Button>}
                    <Popover open={openMoreId === item.id} onOpenChange={(open) => setOpenMoreId(open ? item.id : null)}><PopoverTrigger asChild><Button type="button" variant="outline" size="icon" disabled={busy || bulkBusy} aria-label={`More actions for ${item.employee.firstName} ${item.employee.lastName}`} className="size-8 shrink-0 rounded-lg border-slate-200"><MoreHorizontal aria-hidden="true" className="size-4" /></Button></PopoverTrigger><PopoverContent align="end" side="bottom" className="z-[70] w-52 rounded-xl border-slate-200 bg-white p-1.5 shadow-xl">{!['APPROVED', 'LOCKED'].includes(item.status) && <button type="button" disabled={busy || bulkBusy} onClick={() => { setOpenMoreId(null); requestCalculation(item.employee); }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"><RotateCcw aria-hidden="true" className="size-3.5 text-slate-500" />{item.status === "DRAFT" ? "Calculate summary" : "Recalculate summary"}</button>}{["APPROVED", "LOCKED"].includes(item.status) && <button type="button" disabled={busy || bulkBusy} onClick={() => { setOpenMoreId(null); void transition(item, "reopen"); }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"><RotateCcw aria-hidden="true" className="size-3.5" />Reopen summary</button>}</PopoverContent></Popover>
                  </div></td>
                </tr>;
              })}
              {!loading && !items.length && <tr><td colSpan={12} className="px-6 py-12 text-center"><span className="mx-auto grid size-10 place-items-center rounded-xl bg-slate-100 text-slate-500"><CalendarDays className="size-5" /></span><p className="mt-3 text-sm font-semibold text-slate-900">No monthly summaries found</p><p className="mt-1 text-xs text-slate-500">Adjust your filters or calculate this month to create summaries from attendance records.</p>{filtersApplied && <Button type="button" variant="outline" onClick={clearFilters} className="mt-3 h-9 rounded-lg">Clear filters</Button>}</td></tr>}
            </tbody>
          </table>
        </div>
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-3"><span className="text-xs text-slate-500">Showing {items.length ? (page - 1) * 50 + 1 : 0}–{Math.min(page * 50, total)} of {total} summaries · Page {page} of {pages}</span><div className="flex gap-2"><Button type="button" variant="outline" size="sm" disabled={page <= 1 || loading} onClick={() => setPage((value) => Math.max(1, value - 1))}>Previous</Button><Button type="button" variant="outline" size="sm" disabled={page >= pages || loading} onClick={() => setPage((value) => Math.min(pages, value + 1))}>Next</Button></div></footer>
      </section>
      {detail && (
        <section aria-label="Employee attendance breakdown" className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.13em] text-[#9D174D]">Employee breakdown</p>
              <h3 className="mt-1 font-semibold text-slate-900">{detail.employee.firstName} {detail.employee.lastName} · {formatMonth(detail.month.slice(0, 7))}</h3>
              <p className="mt-1 text-xs text-slate-500">{detail.employee.employeeCode} · {detail.employee.department?.name || "No department"} · version {detail.version} · calculated {new Date(detail.calculatedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })}</p>
              <div className="mt-2 flex flex-wrap gap-1.5"><WorkflowBadge status={detail.status} lockedAt={detail.lockedAt} /><ReadinessBadge status={detail.calculationStatus} workflowStatus={detail.status} /></div>
            </div>
            <Button type="button" variant="outline" onClick={() => setDetail(null)} className="h-9 shrink-0 rounded-lg">Close breakdown</Button>
          </div>
          {(detail.approvalBlockers?.length ? detail.approvalBlockers : Array.isArray(detail.blockingIssues) ? detail.blockingIssues : []).length > 0 && (
              <div className="rounded border border-amber-300 bg-amber-50 p-3 text-sm">
                <strong>Approval blockers</strong>
                <ul className="mt-1 list-disc pl-5">
                  {(detail.approvalBlockers?.length ? detail.approvalBlockers : Array.isArray(detail.blockingIssues) ? detail.blockingIssues : []).map((issue, index) => (
                    <li key={index}>{String(issue)}</li>
                  ))}
                </ul>
              </div>
            )}
          <p className="text-sm">
            Fixed salary {inr(detail.result.salary.monthlyFixedSalary)} · Daily
            rate {inr(detail.result.salary.dailySalaryRate)} · Per minute{" "}
            {inr(detail.result.salary.perMinuteRate)} · Estimated earned fixed
            salary {inr(detail.result.salary.estimatedEarnedFixedSalary)} ·
            Estimated after time deductions{" "}
            {inr(detail.result.salary.estimatedAfterTimeDeductions)}
          </p>
          {detail.result.monthlyPolicy && (
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
              {[
                ["Selected month", detail.result.monthlyPolicy.selectedMonth],
                ["Calendar days", detail.result.monthlyPolicy.totalCalendarDays],
                ["Applicable weekly offs", detail.result.monthlyPolicy.applicableWeeklyOffDays],
                ["Monthly working-day divisor", detail.result.monthlyPolicy.salaryDivisor ?? "Blocked: schedule unresolved"],
                ["Employee eligible working days", detail.result.monthlyPolicy.eligibleWorkingDays],
                ["Present days", detail.result.counts.presentDays],
                ["Paid leave days", detail.result.counts.paidLeaveDays],
                ["Half-day payable contribution", detail.result.days.filter((day) => day.status === "HALF_DAY").reduce((sum, day) => sum + (day.paidDayContribution ?? 0), 0)],
                ["Total payable days", detail.result.totals.paidDays],
                ["Fixed monthly salary", inr(detail.result.salary.monthlyFixedSalary)],
                ["Daily salary rate", inr(detail.result.salary.dailySalaryRate)],
                ["Per-minute salary rate", inr(detail.result.salary.perMinuteRate)],
                ["Estimated earned salary", inr(detail.result.salary.estimatedEarnedFixedSalary)],
                ["Applicable attendance deductions", inr(detail.result.salary.totalAttendanceImpact)],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded border bg-white p-2">
                  <p className="text-xs text-slate-500">{String(label)}</p>
                  <p className="mt-1 text-sm font-medium">{String(value ?? "—")}</p>
                </div>
              ))}
            </div>
          )}
          <p className="text-xs text-slate-600">
            Absence, unpaid leave, and half-day reductions are informational
            because those days already change paid days. Formula: monthly salary
            ÷ divisor × paid days; time deductions are added only when
            configured and not overlapping a partial-day reduction.
          </p>
          <p className="text-xs text-slate-500">For automatic-checkout policy rows, attendance duration is calculated from check-in to scheduled shift end and does not prove continuous physical presence.</p>
          {detail.configurationSnapshot !== undefined && (
            <details className="text-xs">
              <summary className="cursor-pointer">
                Calculation configuration snapshot
              </summary>
              <SnapshotDetails value={detail.configurationSnapshot} />
            </details>
          )}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4"><div className="mb-3 flex items-center gap-2"><CalendarDays aria-hidden="true" className="size-4 text-[#9D174D]" /><h3 className="text-sm font-semibold text-slate-900">Monthly attendance calendar</h3><span className="text-xs text-slate-500">Calculated day outcomes</span></div><div className="grid grid-cols-7 gap-1.5">{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((weekday) => <span key={weekday} className="py-1 text-center text-[10px] font-semibold uppercase text-slate-500">{weekday}</span>)}{Array.from({ length: new Date(`${detail.month.slice(0, 7)}-01T00:00:00Z`).getUTCDay() }, (_, index) => <span key={`blank-${index}`} aria-hidden="true" />)}{detail.result.days.map((day) => <div key={`calendar-${day.date}`} title={`${day.date} · ${day.status} · paid day ${day.paidDayContribution ?? "—"}`} className={`min-h-14 rounded-lg border p-1.5 text-center ${day.status === "PRESENT" || day.status === "LATE" ? "border-emerald-200 bg-emerald-50" : day.status === "ABSENT" ? "border-rose-200 bg-rose-50" : day.status === "WEEKLY_OFF" ? "border-slate-200 bg-white" : day.status === "FUTURE" || day.status === "NOT_EMPLOYED" ? "border-slate-200 bg-slate-100" : "border-amber-200 bg-amber-50"}`}><span className="block text-[10px] font-semibold text-slate-700">{Number(day.date.slice(-2))}</span><span className="mt-1 block truncate text-[9px] text-slate-600">{day.status.replaceAll("_", " ")}</span></div>)}</div></div>
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3"><div><h4 className="text-sm font-semibold text-slate-900">Daily attendance breakdown</h4><p className="mt-0.5 text-[11px] text-slate-500">{detail.employee.employeeCode} · {formatMonth(detail.month.slice(0, 7))} · {detail.result.monthlyPolicy?.totalCalendarDays ?? detail.result.days.length} calendar days</p></div><span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-semibold tabular-nums text-slate-600">Showing {visibleDays.length} of {detail.result.days.length} days</span></header>
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-3 py-2.5"><label className="min-w-44 text-[10px] font-semibold text-slate-600">Filter days<select value={dayStatusFilter} onChange={(event) => { setDayStatusFilter(event.target.value); setExpandedDay(null); }} className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-800 outline-none focus:border-rose-300 focus:ring-2 focus:ring-rose-100"><option value="ALL">All days</option>{dayStatuses.map((value) => <option key={value} value={value}>{titleCase(value)}</option>)}</select></label><button type="button" aria-pressed={hideNotEmployed} onClick={() => { setHideNotEmployed((value) => !value); setExpandedDay(null); }} className={`mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-semibold transition ${hideNotEmployed ? "border-[#9D174D] bg-rose-50 text-[#9D174D]" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}><SlidersHorizontal className="size-3.5" />Hide not employed</button><button type="button" aria-pressed={detailedDays} onClick={() => setDetailedDays((value) => !value)} className={`mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-semibold transition ${detailedDays ? "border-[#9D174D] bg-rose-50 text-[#9D174D]" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}><Eye className="size-3.5" />{detailedDays ? "Detailed view" : "Compact view"}</button>{dayFiltersApplied && <Button type="button" variant="ghost" onClick={clearDayFilters} className="mt-4 h-9 gap-1 px-2 text-[11px] text-slate-600 hover:text-[#9D174D]"><X className="size-3.5" />Clear filters</Button>}</div>
            <div className="admin-scrollbar max-h-[60vh] overflow-auto">
              <table className={`w-full text-left text-xs ${detailedDays ? "min-w-[1500px]" : "min-w-[1040px]"}`}>
                <thead className="sticky top-0 z-20 bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500"><tr>{(detailedDays ? ["Date", "Status", "Scheduled shift", "Check-in", "Check-out", "Duration", "Late actual", "Late chargeable", "Early actual", "Early chargeable", "Potential OT", "Payable day", "Late deduction", "Early deduction", "Exception", "Details"] : ["Date", "Status", "Scheduled shift", "Check-in", "Check-out", "Duration", "Late arrival", "Payable day", "Attendance deductions", "Details"]).map((label, index) => <th key={label} scope="col" className={`whitespace-nowrap border-b border-slate-200 px-3 py-3 ${index === 0 ? "sticky left-0 z-30 bg-slate-50" : ""} ${["Duration", "Late actual", "Late chargeable", "Early actual", "Early chargeable", "Potential OT", "Payable day", "Late deduction", "Early deduction"].includes(label) ? "text-right" : ""}`}>{label}</th>)}</tr></thead>
                <tbody className="divide-y divide-slate-100">{visibleDays.map((day) => {
                  const muted = day.status === "NOT_EMPLOYED" || day.status === "WEEKLY_OFF" || day.status === "FUTURE";
                  const checkoutSource = day.checkoutSource === "SYSTEM_AUTO_CHECKOUT" ? "System automatic" : day.checkoutSource === "ADMIN_CORRECTION" ? "Administrator correction" : day.actualCheckOutAt && !day.checkoutSource ? "Historical · source not recorded" : null;
                  const attendanceDeductionPresent = day.lateDeduction !== null || day.earlyDepartureDeduction !== null;
                  const dayRow = <tr key={`day-${day.date}`} className={`align-middle transition-colors hover:bg-slate-50 ${muted ? "bg-slate-50/60" : "bg-white"}`}>
                    <td className={`sticky left-0 z-10 whitespace-nowrap border-r border-slate-100 px-3 py-2.5 ${muted ? "bg-slate-50" : "bg-white"}`}><time dateTime={day.date} className="block font-semibold text-slate-800">{dateOnly(day.date)}</time><span className="mt-0.5 block text-[10px] text-slate-500">{weekdayName(day.date)}</span></td>
                    <td className="whitespace-nowrap px-3 py-2.5"><DayStatusBadge status={day.status} /></td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-slate-700">{day.scheduledStart && day.scheduledEnd ? `${clockTime(day.scheduledStart)}–${clockTime(day.scheduledEnd)}` : "—"}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-slate-700">{day.actualCheckInAt ? clockTime(day.actualCheckInAt) : "—"}</td>
                    <td className="whitespace-nowrap px-3 py-2.5"><span className="tabular-nums text-slate-700">{day.actualCheckOutAt ? clockTime(day.actualCheckOutAt) : "—"}</span>{checkoutSource && <small className="mt-0.5 block text-[10px] text-slate-500">{checkoutSource}{day.checkoutSource === "SYSTEM_AUTO_CHECKOUT" && <span className="block">Scheduled shift end; not proof of presence</span>}</small>}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-slate-700">{readableMinutes(day.attendanceDurationMinutes ?? day.netWorkedMinutes)}</td>
                    {detailedDays ? <><td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{readableMinutes(day.actualLateMinutes)}</td><td className={`whitespace-nowrap px-3 py-2.5 text-right tabular-nums ${day.chargeableLateMinutes ? "font-semibold text-amber-800" : "text-slate-600"}`}>{readableMinutes(day.chargeableLateMinutes)}</td><td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{day.policyVersion === "CHECK_IN_LATE_DEDUCTION_V1" ? "Not tracked" : readableMinutes(day.actualEarlyDepartureMinutes)}</td><td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{day.policyVersion === "CHECK_IN_LATE_DEDUCTION_V1" ? "Not tracked" : readableMinutes(day.chargeableEarlyDepartureMinutes)}</td><td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{day.policyVersion === "CHECK_IN_LATE_DEDUCTION_V1" ? "Not tracked" : readableMinutes(day.potentialOvertimeMinutes)}</td><td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums font-semibold text-slate-800">{day.paidDayContribution ?? "—"}</td><td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{day.lateDeduction === null ? "—" : inr(day.lateDeduction)}</td><td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{day.earlyDepartureDeduction === null ? "—" : inr(day.earlyDepartureDeduction)}</td><td className="max-w-64 px-3 py-2.5 text-slate-600">{day.exception || "—"}</td></> : <><td className="whitespace-nowrap px-3 py-2.5">{day.chargeableLateMinutes === null ? <span className="text-slate-400">—</span> : <><span className={day.chargeableLateMinutes > 0 ? "font-semibold text-amber-800" : "text-slate-600"}>{readableMinutes(day.chargeableLateMinutes)} chargeable</span><small className="mt-0.5 block text-[10px] text-slate-500">{readableMinutes(day.actualLateMinutes)} actual</small></>}</td><td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums font-semibold text-slate-800">{day.paidDayContribution ?? "—"}</td><td className="min-w-40 px-3 py-2.5 text-[10px] leading-4 text-slate-600">{attendanceDeductionPresent ? <><span className="block">Late: {day.lateDeduction === null ? "—" : inr(day.lateDeduction)}</span><span className="block">Early: {day.earlyDepartureDeduction === null ? "—" : inr(day.earlyDepartureDeduction)}</span></> : "—"}</td></>}
                    <td className="whitespace-nowrap px-3 py-2.5"><button type="button" aria-expanded={expandedDay === day.date} aria-controls={`day-detail-${day.date}`} onClick={() => setExpandedDay((current) => current === day.date ? null : day.date)} className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200">{expandedDay === day.date ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}{expandedDay === day.date ? "Hide" : "Details"}</button></td>
                  </tr>;
                  return <Fragment key={day.date}>{dayRow}{expandedDay === day.date && <tr id={`day-detail-${day.date}`} className="bg-slate-50"><td colSpan={detailedDays ? 16 : 10} className="border-t border-slate-200 p-3 sm:p-4"><div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">{[["Attendance policy", day.policyVersion ? titleCase(day.policyVersion) : "Unavailable"], ["Checkout source", checkoutSource || (day.actualCheckOutAt ? "Source not recorded" : "No checkout recorded")], ["Automatic checkout processed", day.automaticCheckoutProcessedAt ? dateTimeInKolkata(day.automaticCheckoutProcessedAt) : day.checkoutSource === "SYSTEM_AUTO_CHECKOUT" ? "Timestamp unavailable" : "Not applicable"], ["Attendance duration", readableMinutes(day.attendanceDurationMinutes ?? day.netWorkedMinutes)], ["Actual late", readableMinutes(day.actualLateMinutes)], ["Chargeable late", readableMinutes(day.chargeableLateMinutes)], ["Actual early departure", day.policyVersion === "CHECK_IN_LATE_DEDUCTION_V1" ? "Not tracked" : readableMinutes(day.actualEarlyDepartureMinutes)], ["Chargeable early departure", day.policyVersion === "CHECK_IN_LATE_DEDUCTION_V1" ? "Not tracked" : readableMinutes(day.chargeableEarlyDepartureMinutes)], ["Potential overtime", day.policyVersion === "CHECK_IN_LATE_DEDUCTION_V1" ? "Not tracked" : readableMinutes(day.potentialOvertimeMinutes)], ["Payable day contribution", day.paidDayContribution ?? "—"], ["Late deduction", day.lateDeduction === null ? "—" : inr(day.lateDeduction)], ["Early departure deduction", day.earlyDepartureDeduction === null ? "—" : inr(day.earlyDepartureDeduction)], ["Exception / calculation note", day.exception || "None recorded"]].map(([label, value]) => <div key={String(label)} className="min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2"><p className="text-[10px] font-medium text-slate-500">{String(label)}</p><p className="mt-0.5 break-words text-xs font-semibold text-slate-800">{String(value)}</p></div>)}</div></td></tr>}</Fragment>;
                })}{!visibleDays.length && <tr><td colSpan={detailedDays ? 16 : 10} className="px-4 py-10 text-center text-xs text-slate-500">No days match this filter. Clear filters to show the full calendar.</td></tr>}</tbody>
              </table>
            </div>
            <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-3 py-2.5"><span className="text-[11px] text-slate-500">Showing <strong className="font-semibold text-slate-700">{visibleDays.length}</strong> of {detail.result.days.length} days{dayFiltersApplied ? ` · Filter: ${dayFilterDescription}` : " · All days"}</span><div className="flex flex-wrap items-center gap-2">{dayFiltersApplied && <Button type="button" variant="ghost" onClick={clearDayFilters} className="h-8 px-2 text-[10px] text-slate-600">Clear filters</Button>}<Link href="/admin/hrms/attendance?tab=corrections" className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-50"><FileClock className="size-3.5" />Open corrections</Link></div></footer>
          </section>
        </section>
      )}
      <Dialog open={Boolean(pendingTransition)} onOpenChange={(open) => { if (!open && !busy) { setPendingTransition(null); setTransitionError(""); } }}>
        <DialogContent className="flex max-h-[90dvh] w-[calc(100vw-1rem)] max-w-lg flex-col overflow-hidden rounded-2xl border-slate-200 bg-white p-0 text-slate-800 shadow-2xl">
          <DialogHeader className="shrink-0 border-b border-slate-100 px-5 py-4 text-left"><DialogTitle className="text-lg font-semibold text-slate-900">{pendingTransition ? pendingTransition.action === "approve" ? "Approve attendance summary?" : pendingTransition.action === "protect" ? "Complete attendance protection?" : "Reopen attendance summary?" : "Attendance summary action"}</DialogTitle><DialogDescription>{pendingTransition ? `${pendingTransition.item.employee.firstName} ${pendingTransition.item.employee.lastName} · ${pendingTransition.item.employee.employeeCode} · ${formatMonth(pendingTransition.item.month.slice(0, 7))}` : ""}</DialogDescription></DialogHeader>
          {pendingTransition && <form onSubmit={(event) => void submitTransition(event)} className="admin-scrollbar min-h-0 space-y-4 overflow-y-auto p-5"><div className="flex flex-wrap gap-2"><WorkflowBadge status={pendingTransition.item.status} lockedAt={pendingTransition.item.lockedAt} /><ReadinessBadge status={pendingTransition.item.calculationStatus} workflowStatus={pendingTransition.item.status} /></div>{pendingTransition.action === "approve" && <dl className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs sm:grid-cols-3"><Metric label="Present days" value={pendingTransition.item.result.counts.presentDays ?? 0} /><Metric label="Absent days" value={pendingTransition.item.result.counts.absentDays ?? 0} /><Metric label="Paid leave" value={pendingTransition.item.result.counts.paidLeaveDays ?? pendingTransition.item.result.totals.approvedPaidLeaveDays ?? 0} /><Metric label="Payable days" value={pendingTransition.item.paidDays} /><Metric label="Estimated attendance deduction" value={inr(pendingTransition.item.totalAttendanceImpact)} /></dl>}<div className={`rounded-xl border p-3 text-sm ${pendingTransition.action === "reopen" ? "border-amber-200 bg-amber-50 text-amber-900" : "border-slate-200 bg-slate-50 text-slate-700"}`}><p className="font-semibold">{transitionHeading(pendingTransition.action)}</p><p className="mt-1 text-xs leading-5">{transitionConsequence(pendingTransition.action)}</p></div>{pendingTransition.action === "reopen" && <label className="block text-xs font-semibold text-slate-700">Reason for reopening <span className="text-rose-600">(required)</span><textarea required maxLength={1000} value={transitionReason} onChange={(event) => { setTransitionReason(event.target.value); setTransitionError(""); }} className="mt-1 min-h-24 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal outline-none focus:border-rose-300 focus:ring-2 focus:ring-rose-100" /></label>}{transitionError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{transitionError}</p>}<footer className="flex justify-end gap-2 border-t border-slate-100 pt-4"><Button type="button" variant="outline" disabled={busy} onClick={() => setPendingTransition(null)}>Cancel</Button><Button type="submit" disabled={busy} className="bg-[#9D174D] text-white hover:bg-[#831341]">{busy ? "Submitting…" : pendingTransition.action === "approve" ? "Approve attendance" : pendingTransition.action === "protect" ? "Complete protection" : "Reopen summary"}</Button></footer></form>}
        </DialogContent>
      </Dialog>
      <Dialog open={Boolean(bulkPreview)} onOpenChange={(open) => { if (!open && !bulkBusy) { setBulkPreview(null); setBulkResult(null); setBulkError(""); } }}>
        <DialogContent className="flex max-h-[90dvh] w-[calc(100vw-1rem)] max-w-2xl flex-col overflow-hidden rounded-2xl border-slate-200 bg-white p-0 text-slate-800 shadow-2xl">
          <DialogHeader className="shrink-0 border-b border-slate-100 px-5 py-4 pr-12 text-left"><DialogTitle>{bulkResult ? "Monthly approval results" : "Approve all ready summaries?"}</DialogTitle><DialogDescription>{formatMonth(month)} · Entire selected month · all matching summaries, independent of filters and pagination.</DialogDescription></DialogHeader>
          <div className="admin-scrollbar min-h-0 space-y-4 overflow-y-auto p-5">
            {bulkPreview && !bulkResult && <><div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{[["Summaries in scope", bulkPreview.total], ["Eligible to approve", bulkPreview.eligible], ["Blocked", bulkPreview.blocked], ["Already approved", bulkPreview.alreadyApproved], ["Need calculation", bulkPreview.requiresCalculation]].map(([label, value]) => <article key={String(label)} className="rounded-xl border border-slate-200 bg-slate-50 p-3"><p className="text-[10px] font-medium text-slate-500">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">{value}</p></article>)}</div><p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">The server rechecks each employee’s current calculation, policy snapshot, pending corrections and unresolved exceptions. Blocked or changed summaries will be skipped with a reason. Existing approved but not protected records ({bulkPreview.legacyProtection}) are not included and require the separate protection action.</p></>}
            {bulkError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{bulkError}</p>}
            {bulkResult && <><div className="grid grid-cols-3 gap-2">{[["Approved and protected", bulkResult.approved.length], ["Skipped", bulkResult.skipped.length], ["Failed", bulkResult.failed.length]].map(([label, value]) => <article key={String(label)} className="rounded-xl border border-slate-200 bg-slate-50 p-3"><p className="text-[10px] font-medium text-slate-500">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">{value}</p></article>)}</div>{(bulkResult.skipped.length > 0 || bulkResult.failed.length > 0) && <div className="space-y-2">{[...bulkResult.skipped.map((row) => ({ ...row, kind: "Skipped" })), ...bulkResult.failed.map((row) => ({ ...row, kind: "Failed" }))].slice(0, 40).map((row, index) => <article key={`${row.kind}-${row.employee}-${index}`} className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs"><p className="font-semibold text-slate-900">{row.kind} · {row.employee}</p><p className="mt-1 text-amber-900">{row.reason}</p></article>)}{bulkResult.skipped.length + bulkResult.failed.length > 40 && <p className="text-xs text-slate-500">Showing first 40 of {bulkResult.skipped.length + bulkResult.failed.length} skipped or failed summaries.</p>}</div>}</>}
          </div>
          <footer className="flex shrink-0 justify-end gap-2 border-t border-slate-100 px-5 py-3"><Button type="button" variant="outline" disabled={bulkBusy} onClick={() => { setBulkPreview(null); setBulkResult(null); setBulkError(""); }}>{bulkResult ? "Close" : "Cancel"}</Button>{!bulkResult && <Button type="button" disabled={bulkBusy || !bulkPreview?.eligible} onClick={() => void approveAllReady()} className="bg-[#9D174D] text-white hover:bg-[#831341]">{bulkBusy ? "Approving…" : `Approve ${bulkPreview?.eligible ?? 0} ready`}</Button>}</footer>
        </DialogContent>
      </Dialog>
      <Dialog open={Boolean(pendingCalculation)} onOpenChange={(open) => { if (!open && !busy) { setPendingCalculation(null); setCalculationError(""); } }}>
        <DialogContent className="flex max-h-[90dvh] w-[calc(100vw-1rem)] max-w-lg flex-col overflow-hidden rounded-2xl border-slate-200 bg-white p-0 text-slate-800 shadow-2xl">
          <DialogHeader className="shrink-0 border-b border-slate-100 px-5 py-4 text-left"><DialogTitle className="text-lg font-semibold text-slate-900">Calculate {pendingCalculation?.employee ? "employee summary" : "monthly summaries"}?</DialogTitle><DialogDescription>{pendingCalculation?.employee ? `${pendingCalculation.employee.firstName} ${pendingCalculation.employee.lastName} · ${pendingCalculation.employee.employeeCode}` : "All eligible employee summaries"} · {formatMonth(month)} · Asia/Kolkata (IST)</DialogDescription></DialogHeader>
          <form onSubmit={(event) => void calculate(event)} className="admin-scrollbar min-h-0 space-y-4 overflow-y-auto p-5"><div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><p className="font-semibold">Calculation refreshes the selected summary data.</p><p className="mt-1 text-xs leading-5">{pendingCalculation?.employee ? "This recomputes this employee’s summary and returns an unlocked summary to Calculated status. Any prior approval/protection state must be reopened first." : "This recomputes all eligible employee summaries for the month. Unlocked summaries return to Calculated status. Approved summaries must be reopened with a reason first; protected or finalized payroll records remain subject to server safeguards."}</p></div>{calculationError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{calculationError}</p>}<footer className="flex justify-end gap-2 border-t border-slate-100 pt-4"><Button type="button" variant="outline" disabled={busy} onClick={() => { setPendingCalculation(null); setCalculationError(""); }}>Cancel</Button><Button type="submit" disabled={busy} className="bg-[#9D174D] text-white hover:bg-[#831341]">{busy ? "Calculating…" : "Confirm calculation"}</Button></footer></form>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function Filter({ label, children }: { label: string; children: ReactNode }) {
  return <label className="min-w-0 text-[11px] font-semibold text-slate-600">{label}{children}</label>;
}

function SummaryMetric({ label, value, note, icon: Icon, tone }: { label: string; value: string | number; note: string; icon: LucideIcon; tone: string }) {
  const tones: Record<string, string> = { blue: "bg-blue-50 text-blue-700", green: "bg-emerald-50 text-emerald-700", red: "bg-rose-50 text-rose-700", violet: "bg-violet-50 text-violet-700", amber: "bg-amber-50 text-amber-800", slate: "bg-slate-100 text-slate-600" };
  return <article className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 shadow-sm"><div className="flex items-start justify-between gap-2"><p className="text-[11px] font-medium leading-4 text-slate-500">{label}</p><span className={`grid size-8 shrink-0 place-items-center rounded-lg ${tones[tone]}`}><Icon aria-hidden="true" className="size-4" /></span></div><p className="mt-2 truncate text-lg font-semibold tabular-nums text-slate-900">{value}</p><p className="mt-1 truncate text-[10px] text-slate-400">{note}</p></article>;
}

function NumericCell({ value }: { value: string | number }) {
  return <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-slate-700">{value}</td>;
}

function WorkflowBadge({ status, lockedAt }: { status: string; lockedAt?: string | null }) {
  const tone = status === "APPROVED" && !lockedAt ? "border-amber-200 bg-amber-50 text-amber-800" : status === "APPROVED" || status === "LOCKED" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : status === "REVIEWED" || status === "CALCULATED" ? "border-blue-200 bg-blue-50 text-blue-800" : "border-slate-200 bg-white text-slate-700";
  const label = status === "LOCKED" ? "Approved" : status === "APPROVED" && !lockedAt ? "Approved · protection needed" : status === "APPROVED" ? "Approved" : status === "REVIEWED" ? "Calculated" : titleCase(status);
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] font-semibold leading-none ${tone}`}>{(status === "LOCKED" || status === "APPROVED") && <LockKeyhole aria-hidden="true" className="size-3" />}{label}</span>;
}

function ReadinessBadge({ status, workflowStatus }: { status: string; workflowStatus?: string }) {
  const label = workflowStatus === "DRAFT" ? "Needs calculation" : status === "READY" ? "Ready" : status === "BLOCKED" ? "Blocked" : "Needs recalculation";
  const tone = label === "Ready" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : label === "Blocked" ? "border-rose-200 bg-rose-50 text-rose-800" : "border-amber-200 bg-amber-50 text-amber-800";
  return <span className={`inline-flex rounded-full border px-2.5 py-1 text-[10px] font-semibold leading-none ${tone}`}>{label}</span>;
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return <div><dt className="text-[10px] font-medium text-slate-500">{label}</dt><dd className="mt-1 text-sm font-semibold tabular-nums text-slate-900">{value}</dd></div>;
}

function DayStatusBadge({ status }: { status: string }) {
  const tone = status === "PRESENT" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : status === "LATE" ? "border-amber-200 bg-amber-50 text-amber-800" : status === "ABSENT" || status.startsWith("MISSING_") || status === "EXCEPTION" || status === "INVALID_SEQUENCE" || status === "BLOCKED" ? "border-rose-200 bg-rose-50 text-rose-800" : status === "PAID_LEAVE" ? "border-blue-200 bg-blue-50 text-blue-800" : status === "UNPAID_LEAVE" ? "border-orange-200 bg-orange-50 text-orange-800" : status === "WEEKLY_OFF" ? "border-slate-200 bg-slate-100 text-slate-700" : status === "NOT_EMPLOYED" || status === "FUTURE" ? "border-slate-200 bg-white text-slate-600" : status === "IN_PROGRESS" ? "border-sky-200 bg-sky-50 text-sky-800" : status === "PUBLIC_HOLIDAY" ? "border-cyan-200 bg-cyan-50 text-cyan-800" : "border-amber-200 bg-amber-50 text-amber-800";
  return <span className={`inline-flex whitespace-nowrap rounded-full border px-2 py-1 text-[10px] font-semibold ${tone}`}>{titleCase(status)}</span>;
}
