"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { CalendarCheck, CalendarDays, ChartNoAxesColumn, ClipboardList, Clock3, Layers3, Settings2, ShieldAlert, Wallet, XCircle } from "lucide-react";
import api from "@/lib/axios";
import { toast } from "sonner";
import LeaveApplicationsPanel from "@/components/hrms/LeaveApplicationsPanel";
import LeaveTypesPanel from "@/components/hrms/LeaveTypesPanel";
import LeaveBalancesPanel from "@/components/hrms/LeaveBalancesPanel";
import LeaveCalendarPanel from "@/components/hrms/LeaveCalendarPanel";
import LeaveMonthlySummaryPanel from "@/components/hrms/LeaveMonthlySummaryPanel";
import LeavePolicyPanel from "@/components/hrms/LeavePolicyPanel";

type Row = Record<string, unknown>;
type Tab = "applications" | "types" | "balances" | "calendar" | "summary" | "policy";
const message = (error: unknown) => { const value = (error as { response?: { data?: { error?: unknown } } })?.response?.data?.error; return typeof value === "string" ? value : "Could not complete the leave request."; };

export default function LeaveAdmin() {
  const [tab, setTab] = useState<Tab>("applications");
  const [overview, setOverview] = useState<Row>({});
  const [applicationJump, setApplicationJump] = useState<{ id?: string; employeeId?: string; from?: string; to?: string; token: number } | null>(null);

  const loadOverview = useCallback(async () => { try { const response = await api.get("/api/hrms/leave/overview", { headers: { "Cache-Control": "no-store" } }); setOverview(response.data); } catch (error) { toast.error(message(error)); } }, []);

  useEffect(() => { void loadOverview(); }, [loadOverview]);
  const applicationToken = useRef(0);
  const openApplicationById = useCallback((id: string) => { setApplicationJump({ id, token: ++applicationToken.current }); setTab("applications"); }, []);
  const openEmployeeApplications = useCallback((filter: { employeeId: string; month: string }) => { const [year, monthNumber] = filter.month.split("-").map(Number); const from = `${filter.month}-01`; const to = new Date(Date.UTC(year, monthNumber, 0)).toISOString().slice(0, 10); setApplicationJump({ employeeId: filter.employeeId, from, to, token: ++applicationToken.current }); setTab("applications"); }, []);
  const tabs: Array<[Tab, string, typeof CalendarCheck]> = [["applications", "Applications", ClipboardList], ["types", "Leave types", Layers3], ["balances", "Balances", Wallet], ["calendar", "Calendar", CalendarDays], ["summary", "Monthly summary", ChartNoAxesColumn], ["policy", "Policy", Settings2]];
  function moveTab(event: KeyboardEvent<HTMLButtonElement>, index: number) { if (event.key !== "ArrowLeft" && event.key !== "ArrowRight" && event.key !== "Home" && event.key !== "End") return; event.preventDefault(); const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (index + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length; setTab(tabs[next][0]); document.getElementById(`leave-tab-${tabs[next][0]}`)?.focus(); }
  const kpis: Array<{ label: string; key: string; note: string; icon: typeof CalendarCheck; tone: string }> = [
    { label: "On leave today", key: "employeesOnApprovedLeaveToday", note: "Employees · approved leave", icon: CalendarCheck, tone: "emerald" },
    { label: "Pending applications", key: "pendingApplications", note: "Applications awaiting review", icon: ClipboardList, tone: "amber" },
    { label: "Pending cancellations", key: "pendingCancellationRequests", note: "Requests awaiting review", icon: XCircle, tone: "rose" },
    { label: "Upcoming leave", key: "upcomingApprovedApplications", note: "Approved applications · next 30 days", icon: Clock3, tone: "blue" },
    { label: "Paid leave this month", key: "approvedPaidLeaveDaysThisMonth", note: "Approved leave days", icon: Wallet, tone: "emerald" },
    { label: "Unpaid leave this month", key: "approvedUnpaidLeaveDaysThisMonth", note: "Approved leave days", icon: Wallet, tone: "orange" },
    { label: "Leave-attendance conflicts", key: "unresolvedLeaveAttendanceConflicts", note: "Unresolved conflicts", icon: ShieldAlert, tone: "rose" },
  ];
  return <div className="min-w-0 space-y-5">
    <header className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-6"><div className="flex min-w-0 items-center gap-4"><span className="grid size-14 shrink-0 place-items-center rounded-2xl border border-pink-100 bg-pink-50 text-[#9D174D]"><CalendarDays aria-hidden="true" className="size-7"/></span><div className="min-w-0"><p className="text-[11px] font-semibold uppercase tracking-[0.17em] text-[#9D174D]">Human Resources</p><h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 sm:text-[28px]">Leave Management</h1><p className="mt-1 text-sm text-slate-500">Manage leave applications, employee balances and leave policies.</p></div></div><Link href="/admin/hrms" className="inline-flex h-10 shrink-0 items-center justify-center gap-2 self-start rounded-lg border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D]/20 sm:self-center">HRMS overview</Link></header>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{kpis.map(({ label, key, note, icon: Icon, tone }) => { const value = overview[key]; const formatted = typeof value === "number" && Number.isFinite(value) ? value.toLocaleString("en-IN", { maximumFractionDigits: 2 }) : "—"; const color = tone === "emerald" ? "bg-emerald-50 text-emerald-700" : tone === "amber" ? "bg-amber-50 text-amber-800" : tone === "rose" ? "bg-rose-50 text-rose-700" : tone === "blue" ? "bg-blue-50 text-blue-700" : "bg-orange-50 text-orange-700"; return <article key={key} className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4"><div className="flex items-start justify-between gap-2"><p className="text-xs font-medium leading-4 text-slate-500">{label}</p><span className={`grid size-8 shrink-0 place-items-center rounded-lg ${color}`}><Icon aria-hidden="true" className="size-4"/></span></div><p className="mt-2 text-xl font-semibold tabular-nums text-slate-900">{formatted}</p><p className="mt-1 text-[10px] text-slate-400">{note}</p></article>; })}</div>
    <nav aria-label="Leave management sections" className="admin-scrollbar flex min-w-0 gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm">{tabs.map(([key, label, Icon], index) => <button id={`leave-tab-${key}`} key={key} type="button" aria-current={key === tab ? "page" : undefined} onKeyDown={(event) => moveTab(event, index)} onClick={() => setTab(key)} className={`inline-flex h-10 shrink-0 items-center gap-2 rounded-lg px-3 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D]/20 ${key === tab ? "bg-rose-50 text-[#9D174D] shadow-sm" : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"}`}><Icon aria-hidden="true" className="size-4"/>{label}{key === "applications" && Number(overview.pendingApplications) > 0 && <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-800">{String(overview.pendingApplications)}</span>}</button>)}</nav>
    <div id="leave-panel-applications" role="tabpanel" aria-labelledby="leave-tab-applications"><LeaveApplicationsPanel hidden={tab !== "applications"} onChanged={loadOverview} openApplication={applicationJump?.id ? { id: applicationJump.id, token: applicationJump.token } : null} applicationFilter={applicationJump?.employeeId && applicationJump.from && applicationJump.to ? { employeeId: applicationJump.employeeId, from: applicationJump.from, to: applicationJump.to, token: applicationJump.token } : null} /></div>
    <LeaveTypesPanel hidden={tab !== "types"} />
    <LeaveBalancesPanel hidden={tab !== "balances"} />
    <LeaveCalendarPanel hidden={tab !== "calendar"} onViewApplication={openApplicationById} />
    <LeaveMonthlySummaryPanel hidden={tab !== "summary"} onViewApplications={openEmployeeApplications} />
    <LeavePolicyPanel hidden={tab !== "policy"} />
  </div>;
}
