"use client";

import { useCallback, useEffect, useState } from "react";
import api from "@/lib/axios";
import { toast } from "sonner";
import HrmsDashboard from "@/components/hrms/HrmsDashboard";
import EmployeeDetailsWorkspace from "@/components/hrms/EmployeeDetailsWorkspace";
import HrmsMasterDataWorkspace from "@/components/hrms/HrmsMasterDataWorkspace";

type Mode = "dashboard" | "departments" | "designations" | "employee";
type Props = { mode: Mode; employeeId?: string };
type RecordRow = Record<string, unknown> & { id: string };

export default function AdminWorkspace({ mode, employeeId }: Props) {
  const [loading, setLoading] = useState(false); const [stats, setStats] = useState<Record<string, number>>({}); const [salary, setSalary] = useState<number | null>(null); const [detail, setDetail] = useState<RecordRow | null>(null); const [departments, setDepartments] = useState<RecordRow[]>([]); const [designations, setDesignations] = useState<RecordRow[]>([]); const [shifts, setShifts] = useState<RecordRow[]>([]); const [users, setUsers] = useState<RecordRow[]>([]); const [managers, setManagers] = useState<RecordRow[]>([]);
  const [dashboardSummary, setDashboardSummary] = useState<{ today?: { date: string; present: number; absent: number | null; absenceUnavailableReason?: string; onLeave: number; late: number; pendingCorrections: number; pendingLeave: number }; payroll?: { id: string; month: string; status: string; employeesIncluded: number; calculatedEmployees: number; exceptions: number; calculatedNet: number; deductions: number; finalisedPayable: number; effectivePaid: number; outstanding: number } | null }>({});
  const [dashboardError, setDashboardError] = useState<string | null>(null); const [salaryError, setSalaryError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      if (mode === "dashboard") {
        const [dashboardResult, salaryResult] = await Promise.allSettled([api.get("/api/hrms/dashboard", { headers: { "Cache-Control": "no-store" } }), api.get("/api/hrms/config", { headers: { "Cache-Control": "no-store" } })]);
        if (dashboardResult.status === "fulfilled") { setStats(dashboardResult.value.data.stats); setDashboardSummary(dashboardResult.value.data); setDashboardError(null); }
        else { const message = (dashboardResult.reason as { response?: { data?: { error?: string } } }).response?.data?.error || "Could not load HRMS dashboard metrics."; setDashboardError(message); toast.error(message); }
        if (salaryResult.status === "fulfilled") { setSalary(salaryResult.value.data.fixedMonthlySalary); setSalaryError(null); }
        else { const message = (salaryResult.reason as { response?: { data?: { error?: string } } }).response?.data?.error || "Could not load salary configuration."; setSalaryError(message); toast.error(message); }
      }
      if (mode === "employee" && employeeId) { const [r, d, g, s, u, e] = await Promise.all([api.get(`/api/hrms/employees/${employeeId}`), api.get("/api/hrms/departments"), api.get("/api/hrms/designations"), api.get("/api/hrms/shifts"), api.get("/api/hrms/users", { params: { employeeId } }), api.get("/api/hrms/employees", { params: { status: "ACTIVE", pageSize: 100 } })]); setDetail(r.data.item); setDepartments(d.data.items.filter((x: RecordRow) => x.isActive)); setDesignations(g.data.items.filter((x: RecordRow) => x.isActive)); setShifts(s.data.items); setUsers(u.data.items); setManagers(e.data.items.filter((x: RecordRow) => x.id !== employeeId)); }
    } catch (e) { toast.error((e as { response?: { data?: { error?: string } } }).response?.data?.error || "Could not load HRMS data."); }
    finally { setLoading(false); }
  }, [mode, employeeId]);
  useEffect(() => { if (mode !== "departments" && mode !== "designations") void load(); }, [load, mode]);

  if (mode === "dashboard") return <HrmsDashboard stats={stats} summary={dashboardSummary} salary={salary} loading={loading} dashboardError={dashboardError} salaryError={salaryError} onRetry={() => void load()} />;

  if (mode === "departments" || mode === "designations") return <HrmsMasterDataWorkspace kind={mode} />;



  if (!detail) return <p className="text-sm text-slate-500">{loading ? "Loading employee…" : "Employee not found."}</p>;
  return <EmployeeDetailsWorkspace employee={detail} departments={departments} designations={designations} shifts={shifts} users={users} managers={managers} onRefresh={load} />;
}
