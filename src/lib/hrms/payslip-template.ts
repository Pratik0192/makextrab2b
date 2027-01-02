import { safeCompanyLogoUrl } from "@/lib/invoice-pdf-template";

export const PAYSLIP_TEMPLATE_VERSION = "payslip-a4-v4";

export type PayslipViewModel = {
  reference: string;
  version: number;
  generatedAt: string;
  period: string;
  company: { name: string; logoUrl: string | null; address: string | null; phone: string | null; email: string | null; website: string | null; gstin: string | null; pan: string | null; registrationDetails: string | null };
  employee: { employeeCode: string; name: string; department: string | null; designation: string | null; joiningDate: string | null };
  attendance: { salaryDivisor: string; calendarDays: string; weeklyOffDays: string; eligibleWorkingDays: string; scheduledDays: string; presentDays: string; absentDays: string; halfDays: string; paidLeaveDays: string; unpaidLeaveDays: string; payableDays: string; lateMinutes: string; earlyMinutes: string; overtimeMinutes: string };
  salary: { monthlyFixedSalary: string; dailySalaryRate: string; perMinuteRate: string; earnedFixedSalary: string; incentive: string; overtime: string; otherEarnings: string; totalAdditionalEarnings: string; totalEarnings: string; lateDeduction: string; earlyDeduction: string; otherDeductions: string; totalDeductions: string; netPayable: string };
  settlement: { status: string; effectivePaidAmount: string; outstandingAmount: string; payments: Array<{ amount: string; date: string; method: string; reference: string; reversed: boolean; reversalReason: string | null }> };
};

function escape(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}
function text(value: unknown): string { const result = String(value ?? "").trim(); return result ? escape(result) : "—"; }
function number(value: unknown): number { const parsed = Number(String(value ?? 0)); return Number.isFinite(parsed) ? parsed : 0; }
function money(value: unknown): string { return `₹${number(value).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; }
function date(value: string | null | undefined): string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "—";
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, day)));
}

const css = `
@page { size: A4 portrait; margin: 13mm 12mm 19mm; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; color: #202936; font-family: Arial, Helvetica, sans-serif; font-size: 9.4px; }
body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.sheet { width: 100%; }
.company { display: grid; grid-template-columns: 68px minmax(0,1fr) 170px; gap: 12px; align-items: center; padding-bottom: 11px; border-bottom: 2px solid #9D174D; }
.logo { max-width: 68px; max-height: 52px; object-fit: contain; }
.brand { margin: 0 0 4px; font-size: 16px; font-weight: 700; color: #9D174D; overflow-wrap: anywhere; }
.company-lines { color: #596273; line-height: 1.45; overflow-wrap: anywhere; }
.title { text-align: right; }
.title h1 { margin: 0; color: #9D174D; font-size: 19px; letter-spacing: .04em; }
.title p { margin: 4px 0 0; color: #596273; }
.meta { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; margin: 12px 0; padding: 9px 10px; background: #f4f1ef; border: 1px solid #e5dedb; }
.meta div, .cell { min-width: 0; overflow-wrap: anywhere; }
.label { display: block; margin-bottom: 2px; color: #6b7280; font-size: 7px; text-transform: uppercase; letter-spacing: .06em; }
.value { font-weight: 600; }
.section { margin-top: 12px; break-inside: avoid; page-break-inside: avoid; }
.section h2 { margin: 0 0 6px; padding-bottom: 4px; color: #9D174D; border-bottom: 1px solid #d9c9c7; font-size: 9px; letter-spacing: .06em; text-transform: uppercase; }
.employee { display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap: 8px 12px; padding: 8px 10px; border: 1px solid #e0e3e8; }
.attendance { display: grid; grid-template-columns: repeat(4, minmax(0,1fr)); gap: 8px 10px; }
.attendance .cell { padding: 6px 8px; border: 1px solid #e0e3e8; }
.payroll { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
table { width: 100%; border-collapse: collapse; table-layout: fixed; }
thead { display: table-header-group; }
tr { break-inside: avoid; page-break-inside: avoid; }
th { padding: 6px 7px; background: #f0ecea; color: #3d3030; text-align: left; border-bottom: 1px solid #cdbdbb; font-size: 8px; }
td { padding: 6px 7px; border-bottom: 1px solid #e7e8eb; vertical-align: top; overflow-wrap: anywhere; }
.amt { text-align: right; white-space: nowrap; }
.total td { font-weight: 700; border-top: 1px solid #9c8582; }
.net { margin-top: 12px; padding: 12px 14px; border: 1px solid #cdbdbb; background: #f7f2f0; display: flex; justify-content: space-between; align-items: center; gap: 12px; break-inside: avoid; page-break-inside: avoid; }
.net strong { color: #9D174D; font-size: 17px; }
.status { padding: 4px 7px; border-radius: 3px; background: #eee8e6; font-weight: 700; }
.payment-grid { display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap: 8px 12px; padding: 8px 10px; border: 1px solid #e0e3e8; }
.muted { color: #6b7280; }
.footer { margin-top: 14px; padding-top: 7px; border-top: 1px solid #ddd; color: #6b7280; font-size: 7px; line-height: 1.4; break-inside: avoid; }
@media print { .section, tr, .net, .payment-grid { break-inside: avoid; page-break-inside: avoid; } }
`;

export function renderPayslipHtml(model: PayslipViewModel): string {
  const logo = safeCompanyLogoUrl(model.company.logoUrl);
  const companyAddress = model.company.address ? `<div>${text(model.company.address)}</div>` : "";
  const contact = [model.company.phone ? `Phone: ${model.company.phone}` : "", model.company.email ? `Email: ${model.company.email}` : "", model.company.website ? model.company.website : ""].filter(Boolean).join(" · ");
  const registrations = [model.company.gstin ? `GSTIN: ${model.company.gstin}` : "", model.company.pan ? `PAN: ${model.company.pan}` : "", model.company.registrationDetails || ""].filter(Boolean).join(" · ");
  const attendanceRows: Array<[string, string]> = [
    ["Salary divisor", model.attendance.salaryDivisor], ["Calendar days", model.attendance.calendarDays], ["Applicable weekly offs", model.attendance.weeklyOffDays], ["Eligible working days", model.attendance.eligibleWorkingDays], ["Scheduled working days", model.attendance.scheduledDays], ["Present days", model.attendance.presentDays], ["Absent days", model.attendance.absentDays],
    ["Half-days", model.attendance.halfDays], ["Approved paid leave", model.attendance.paidLeaveDays], ["Approved unpaid leave", model.attendance.unpaidLeaveDays], ["Total payable days", model.attendance.payableDays],
    ["Late arrival minutes", model.attendance.lateMinutes], ["Early departure minutes", model.attendance.earlyMinutes], ["Approved overtime minutes", model.attendance.overtimeMinutes],
  ];
  const earnings: Array<[string, string]> = [["Earned fixed salary", model.salary.earnedFixedSalary], ["Approved incentives", model.salary.incentive], ["Approved overtime compensation", model.salary.overtime], ["Other authorized earnings", model.salary.otherEarnings]];
  const deductions: Array<[string, string]> = [["Late arrival deduction", model.salary.lateDeduction], ["Early departure deduction", model.salary.earlyDeduction], ["Other authorized deductions", model.salary.otherDeductions]];
  const table = (rows: Array<[string, string]>, totalLabel: string, total: string) => `<table><thead><tr><th>${totalLabel === "Total earnings" ? "Earnings" : "Deductions"}</th><th class="amt">Amount (INR)</th></tr></thead><tbody>${rows.filter(([label, value]) => number(value) !== 0 || (totalLabel === "Total earnings" && label === "Earned fixed salary")).map(([label, value]) => `<tr><td>${text(label)}</td><td class="amt">${money(value)}</td></tr>`).join("")}<tr class="total"><td>${text(totalLabel)}</td><td class="amt">${money(total)}</td></tr></tbody></table>`;
  const payments = model.settlement.payments.length ? `<div class="section"><h2>Payment transactions captured</h2><table><thead><tr><th>Date</th><th>Method</th><th>Reference</th><th class="amt">Amount (INR)</th><th>Status</th></tr></thead><tbody>${model.settlement.payments.map((payment) => `<tr><td>${date(payment.date)}</td><td>${text(payment.method.replaceAll("_", " "))}</td><td>${text(payment.reference)}</td><td class="amt">${money(payment.amount)}</td><td>${payment.reversed ? `Reversed${payment.reversalReason ? ` · ${text(payment.reversalReason)}` : ""}` : "Confirmed"}</td></tr>`).join("")}</tbody></table></div>` : "";
  const logoColumn = logo ? `<img class="logo" src="${escape(logo)}" alt="Company logo">` : `<span></span>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https://res.cloudinary.com data:; style-src 'unsafe-inline'; font-src data:"><title>Salary Payslip ${text(model.reference)}</title><style>${css}</style></head><body><main class="sheet">
    <header class="company">${logoColumn}<div><p class="brand">${text(model.company.name)}</p><div class="company-lines">${companyAddress}${contact ? `<div>${text(contact)}</div>` : ""}${registrations ? `<div>${text(registrations)}</div>` : ""}</div></div><div class="title"><h1>SALARY PAYSLIP</h1><p>${text(model.period)}</p></div></header>
    <section class="meta"><div><span class="label">Payslip reference</span><span class="value">${text(model.reference)}</span></div><div><span class="label">Document version</span><span class="value">v${model.version}</span></div><div><span class="label">Generated</span><span class="value">${date(model.generatedAt.slice(0, 10))}</span></div></section>
    <section class="section"><h2>Employee information</h2><div class="employee"><div><span class="label">Employee name</span><span class="value">${text(model.employee.name)}</span></div><div><span class="label">Employee code</span><span class="value">${text(model.employee.employeeCode)}</span></div><div><span class="label">Department</span><span class="value">${text(model.employee.department)}</span></div><div><span class="label">Designation</span><span class="value">${text(model.employee.designation)}</span></div><div><span class="label">Joining date</span><span class="value">${date(model.employee.joiningDate)}</span></div></div></section>
    <section class="section"><h2>Attendance summary</h2><div class="attendance">${attendanceRows.map(([label, value]) => `<div class="cell"><span class="label">${text(label)}</span><span class="value">${text(value)}</span></div>`).join("")}</div><p class="muted">Salary divisor and payable days follow the approved attendance summary. Absence and unpaid leave reductions already reflected in earned salary are not deducted again below.</p></section>
    <section class="section"><h2>Salary reference</h2><div class="payment-grid"><div><span class="label">Monthly fixed salary</span><span class="value">${money(model.salary.monthlyFixedSalary)}</span></div><div><span class="label">Monthly working-day divisor</span><span class="value">${text(model.attendance.salaryDivisor)} days</span></div><div><span class="label">Daily salary rate</span><span class="value">${money(model.salary.dailySalaryRate)}</span></div><div><span class="label">Per-minute salary rate</span><span class="value">${money(model.salary.perMinuteRate)}</span></div><div><span class="label">Total payable days</span><span class="value">${text(model.attendance.payableDays)}</span></div></div></section>
    <section class="section payroll"><div>${table(earnings, "Total earnings", model.salary.totalEarnings)}</div><div>${table(deductions, "Total deductions", model.salary.totalDeductions)}</div></section>
    <section class="net"><span><span class="label">Net payable salary</span><span class="muted">Finalised amount from payroll</span></span><strong>${money(model.salary.netPayable)}</strong></section>
    <section class="section"><h2>Payment information at document generation</h2><div class="payment-grid"><div><span class="label">Payment status</span><span class="status">${text(model.settlement.status.replaceAll("_", " "))}</span></div><div><span class="label">Effective paid amount</span><span class="value">${money(model.settlement.effectivePaidAmount)}</span></div><div><span class="label">Outstanding amount</span><span class="value">${money(model.settlement.outstandingAmount)}</span></div></div>${payments}</section>
    <footer class="footer">Attendance-based salary calculation. Statutory deductions and compliance are managed outside this module. Salary figures are taken from the finalised payroll snapshot. Payment information reflects the settlement state captured for this document version. Reference ${text(model.reference)} · Version ${model.version} · Template ${text(PAYSLIP_TEMPLATE_VERSION)}.</footer>
  </main></body></html>`;
}

