import Link from "next/link";

const reports = [
  ["Employee report", "Employee master, department, designation and lifecycle filters.", "/admin/hrms/employees"],
  ["Daily attendance", "Daily register, attendance status, late minutes, exceptions and correction review.", "/admin/hrms/attendance"],
  ["Monthly attendance", "Chapter 7 monthly summaries, calculation readiness and approval states.", "/admin/hrms/attendance"],
  ["Late arrivals", "Recorded late minutes and exceptions in the attendance register.", "/admin/hrms/attendance"],
  ["Leave report", "Applications, paid/unpaid classification, balances and leave ledger.", "/admin/hrms/leave"],
  ["Payroll register", "Stored payroll snapshots, deductions, provisional/final status and employee filters.", "/admin/payroll"],
  ["Salary deductions", "Earned fixed salary and additional deductions from stored payroll values.", "/admin/payroll"],
  ["Payment report", "Finalised payable, effective payments, outstanding balance and reversals.", "/employee/hrms/payroll-payments"],
  ["Payslip report", "Generated payslip versions and publication status within the selected payroll run.", "/admin/payroll"],
] as const;

export default function HrmsReportsPage() {
  return <main className="space-y-5"><header><h1 className="text-2xl font-semibold">HRMS reports</h1><p className="mt-1 text-sm text-slate-600">Open the existing HRMS registers. Their filters and permission checks remain the source of truth for report data.</p></header><div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{reports.map(([title, description, href]) => <Link key={title} href={href} className="rounded-lg border bg-white p-4 transition hover:border-slate-400"><h2 className="font-semibold">{title}</h2><p className="mt-2 text-sm text-slate-600">{description}</p><span className="mt-3 inline-block text-sm text-[#7f303a] underline">Open register</span></Link>)}</div><p className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">The current registers do not provide a shared filtered export workflow. No export button is shown here because a partial-page export could omit filtered records or expose data beyond the active register permission.</p></main>;
}
