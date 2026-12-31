"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, Eye, EyeOff, LoaderCircle, UserPlus, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import api from "@/lib/axios";
import { toast } from "sonner";
import { validatePasswordStrength } from "@/lib/password-policy";
import { EMPLOYEE_LOGIN_ROLES, type EmployeeLoginRole } from "@/lib/hrms/employee-account";
import { WEEKDAYS } from "@/lib/hrms/schedule";

type Row = { id: string; [key: string]: unknown };
type Values = Record<string, string>;
type StepErrors = Record<string, string>;
type FieldProps = { name: string; title: string; required?: boolean; children: ReactNode; hint?: string; errors: StepErrors };
type Props = { presentation: "dialog" | "page"; onCancel?: () => void; onCreated?: (employee: { id: string; employeeCode: string }) => void | Promise<void> };

const steps = ["Personal details", "Employment details", "Login account", "Additional details"] as const;
const input = "h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-[#9D174D] focus:ring-2 focus:ring-[#9D174D]/15 disabled:cursor-not-allowed disabled:bg-slate-50";
const label = "mb-1.5 block text-xs font-semibold text-slate-700";
const primary = "inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#9D174D] px-4 text-sm font-semibold text-white transition hover:bg-[#831341] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60";
const secondary = "inline-flex h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D] disabled:opacity-60";
const initialValues: Values = { firstName: "", lastName: "", gender: "", mobile: "", email: "", joiningDate: "", employmentType: "FULL_TIME", departmentId: "", designationId: "", reportingManagerId: "", shiftId: "", weeklyOffDay: "", accountMode: "create", userId: "", loginRole: "SALES_MANAGER", password: "", confirmPassword: "", workLocation: "", address: "", emergencyContactName: "", emergencyRelationship: "", emergencyMobile: "", emergencyAddress: "" };
const roleLabels: Record<EmployeeLoginRole, string> = { SALES_MANAGER: "Sales manager", SALES_EXECUTIVE: "Sales executive", ACCOUNTS: "Accounts", INVENTORY: "Inventory", PURCHASE: "Purchase", HR_MANAGER: "HR manager", POS_CASHIER: "POS cashier", EMPLOYEE: "Employee" };

function message(error: unknown) {
  const response = (error as { response?: { data?: { error?: string | { message?: string } } } } | null)?.response;
  const errorValue = response?.data?.error;
  return typeof errorValue === "string" ? errorValue : errorValue?.message || "Could not create employee. Check the details and try again.";
}

function weekday(day: string) { return day ? `${day[0]}${day.slice(1).toLowerCase()}` : ""; }
function dateLabel(day: string) {
  if (!day) return "—";
  const date = new Date(`${day}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).format(date);
}

function Field({ name, title, required = false, children, hint, errors }: FieldProps) {
  return <label className="block min-w-0 text-sm"><span className={label}>{title}{required && <span className="ml-1 text-rose-600" aria-hidden="true">*</span>}</span>{children}{hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}{errors[name] && <span role="alert" className="mt-1 block text-xs font-medium text-rose-700">{errors[name]}</span>}</label>;
}

export default function EmployeeOnboardingForm({ presentation, onCancel, onCreated }: Props) {
  const router = useRouter();
  const [values, setValues] = useState<Values>(initialValues);
  const [step, setStep] = useState(0);
  const [errors, setErrors] = useState<StepErrors>({});
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [departments, setDepartments] = useState<Row[]>([]);
  const [designations, setDesignations] = useState<Row[]>([]);
  const [shifts, setShifts] = useState<Row[]>([]);
  const [users, setUsers] = useState<Row[]>([]);
  const [managers, setManagers] = useState<Row[]>([]);
  const [employeeCodePreview, setEmployeeCodePreview] = useState<string | null>(null);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [open, setOpen] = useState(presentation === "dialog");
  const submittingRef = useRef(false);
  const accountMode = values.accountMode;
  const dirty = Object.keys(initialValues).some((key) => values[key] !== initialValues[key]);

  const loadOptions = useCallback(async () => {
    setOptionsLoading(true); setOptionsError(null);
    try {
      const [departmentsResult, designationsResult, shiftsResult, usersResult, employeesResult, codeResult] = await Promise.all([
        api.get("/api/hrms/departments"), api.get("/api/hrms/designations"), api.get("/api/hrms/shifts", { params: { active: true } }), api.get("/api/hrms/users"), api.get("/api/hrms/employees", { params: { status: "ACTIVE", pageSize: 100 } }), api.get("/api/hrms/employees/next-code"),
      ]);
      setDepartments(departmentsResult.data.items.filter((item: Row) => item.isActive)); setDesignations(designationsResult.data.items.filter((item: Row) => item.isActive)); setShifts(shiftsResult.data.items); setUsers(usersResult.data.items); setManagers(employeesResult.data.items); setEmployeeCodePreview(codeResult.data.preview || null);
    } catch (error) { setOptionsError(message(error)); }
    finally { setOptionsLoading(false); }
  }, []);

  useEffect(() => { void loadOptions(); }, [loadOptions]);

  function setValue(name: string, value: string) {
    setValues((current) => ({ ...current, [name]: value }));
    setErrors((current) => { if (!(name in current)) return current; const next = { ...current }; delete next[name]; return next; });
  }

  function validateStep(index: number): StepErrors {
    const next: StepErrors = {};
    if (index === 0) {
      if (!values.firstName.trim()) next.firstName = "Enter the employee’s first name.";
      if (!values.lastName.trim()) next.lastName = "Enter the employee’s last name.";
      if (!values.joiningDate) next.joiningDate = "Choose the joining date.";
      if (values.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) next.email = "Enter a valid email address.";
    }
    if (index === 1) {
      if (!values.employmentType) next.employmentType = "Choose an employment type.";
      if (!values.shiftId) next.shiftId = "Choose an active shift.";
      if (!values.weeklyOffDay) next.weeklyOffDay = "Choose the weekly off day.";
    }
    if (index === 2) {
      if (accountMode === "link" && !values.userId) next.userId = "Choose an existing user account.";
      if (accountMode === "create") {
        if (!values.email.trim()) next.email = "An email address is required to create a login.";
        else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) next.email = "Enter a valid email address.";
        const passwordError = validatePasswordStrength(values.password);
        if (passwordError) next.password = passwordError;
        if (!values.confirmPassword) next.confirmPassword = "Confirm the initial password.";
        else if (values.password !== values.confirmPassword) next.confirmPassword = "Passwords do not match.";
      }
    }
    return next;
  }

  function advance() {
    const next = validateStep(step); setErrors(next);
    if (Object.keys(next).length) return;
    setStep((current) => Math.min(current + 1, steps.length - 1));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) return;
    if (step < steps.length - 1) { advance(); return; }
    const validation = [0, 1, 2].reduce<StepErrors>((all, index) => ({ ...all, ...validateStep(index) }), {});
    if (Object.keys(validation).length) { setErrors(validation); const firstStep = validation.firstName || validation.lastName || validation.joiningDate || validation.email ? 0 : validation.employmentType || validation.shiftId || validation.weeklyOffDay ? 1 : 2; setStep(firstStep); return; }
    const payload: Record<string, string> = { ...values };
    if (accountMode !== "link") delete payload.userId;
    if (accountMode !== "create") for (const key of ["loginRole", "password", "confirmPassword"]) delete payload[key];
    for (const key of ["departmentId", "designationId", "reportingManagerId", "userId", "gender", "shiftId", "email", "mobile", "address", "workLocation", "emergencyContactName", "emergencyRelationship", "emergencyMobile", "emergencyAddress"]) if (!payload[key]?.trim()) delete payload[key];
    submittingRef.current = true; setSubmitting(true);
    try {
      const result = await api.post("/api/hrms/employees", payload);
      const employee = result.data.item as { id: string; employeeCode: string };
      toast.success(`Employee onboarding record created (${employee.employeeCode}).`);
      setValues(initialValues); setErrors({}); setStep(0); setPasswordVisible(false);
      if (presentation === "dialog") { setOpen(false); await onCreated?.(employee); }
      else if (onCreated) await onCreated(employee);
      else router.push(`/admin/hrms/employees/${employee.id}`);
    } catch (error) { toast.error(message(error)); }
    finally { submittingRef.current = false; setSubmitting(false); }
  }

  function requestClose() {
    if (submittingRef.current) return;
    if (dirty) { setDiscardOpen(true); return; }
    if (presentation === "dialog") { setOpen(false); onCancel?.(); } else router.push("/admin/hrms/employees");
  }

  function confirmDiscard() {
    setDiscardOpen(false);
    if (presentation === "dialog") { setOpen(false); onCancel?.(); } else router.push("/admin/hrms/employees");
  }

  const optionsPending = optionsLoading ? <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-500">Loading departments, designations, shifts and accounts…</div> : null;
  const formContent = <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
    <div className="sticky top-0 z-10 shrink-0 border-b border-slate-100 bg-white px-5 pb-3 pt-4 pr-14 sm:px-6 sm:pr-14">
      <div className="mb-2 flex items-start justify-between gap-8"><div className="min-w-0"><p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#9D174D]">Employee onboarding</p><h2 className="mt-0.5 text-lg font-semibold tracking-tight text-slate-900">Add an employee</h2><p className="mt-0.5 text-xs text-slate-500">Create an onboarding record and configure its employment schedule and account.</p></div>{presentation === "page" && <Link href="/admin/hrms/employees" className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium text-slate-700 hover:bg-slate-50"><ArrowLeft className="h-4 w-4" />Directory</Link>}</div>
      <ol aria-label="Onboarding steps" className="hidden items-center gap-1 sm:flex">{steps.map((name, index) => <li key={name} className="flex min-w-0 flex-1 items-center"><button type="button" disabled={index > step || submitting} onClick={() => index <= step && setStep(index)} aria-current={index === step ? "step" : undefined} className="flex min-w-0 items-center gap-2 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D] disabled:cursor-default"><span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold ${index < step ? "border-emerald-600 bg-emerald-600 text-white" : index === step ? "border-[#9D174D] bg-[#9D174D] text-white" : "border-slate-200 bg-white text-slate-400"}`}>{index < step ? <Check aria-hidden="true" className="h-4 w-4" /> : index + 1}</span><span className={`truncate text-xs ${index === step ? "font-semibold text-slate-900" : index < step ? "text-emerald-800" : "text-slate-400"}`}>{name}</span></button>{index < steps.length - 1 && <span aria-hidden="true" className={`mx-2 h-px flex-1 ${index < step ? "bg-emerald-400" : "bg-slate-200"}`} />}</li>)}</ol>
      <div className="flex items-center justify-between sm:hidden"><p className="text-sm font-semibold text-slate-800">Step {step + 1} of 4 <span className="font-normal text-slate-500">· {steps[step]}</span></p><span className="text-xs text-slate-500">{Math.round(((step + 1) / steps.length) * 100)}%</span></div><div className="mt-2 h-1 overflow-hidden rounded-full bg-slate-100 sm:hidden"><div className="h-full rounded-full bg-[#9D174D] transition-[width] motion-reduce:transition-none" style={{ width: `${((step + 1) / steps.length) * 100}%` }} /></div>
    </div>

    <div className="admin-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-6 pt-4 sm:px-6 sm:pt-4">
      {optionsError && <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-800"><span>{optionsError}</span><button type="button" disabled={optionsLoading} onClick={() => void loadOptions()} className="rounded-md border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold disabled:opacity-50">Retry options</button></div>}
      {step === 0 && <div className="space-y-4"><div className="flex items-center gap-3 rounded-xl border border-pink-100 bg-pink-50/70 p-3"><span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white text-[#9D174D]"><UserPlus className="h-4 w-4" /></span><div><p className="text-[10px] font-semibold uppercase tracking-wide text-[#831341]">Employee ID preview</p><p className="mt-0.5 text-sm font-semibold text-slate-900">{employeeCodePreview || "Unavailable"}</p><p className="mt-0.5 text-[11px] text-slate-600">Preview only. The server assigns the final employee ID when saved.</p></div></div><div className="grid gap-4 sm:grid-cols-2">
        <Field errors={errors} name="firstName" title="First name" required><input autoFocus name="firstName" autoComplete="given-name" value={values.firstName} onChange={(event) => setValue("firstName", event.target.value)} className={input} /></Field>
        <Field errors={errors} name="lastName" title="Last name" required><input name="lastName" autoComplete="family-name" value={values.lastName} onChange={(event) => setValue("lastName", event.target.value)} className={input} /></Field>
        <Field errors={errors} name="gender" title="Gender"><select name="gender" value={values.gender} onChange={(event) => setValue("gender", event.target.value)} className={input}><option value="">Not specified</option><option value="FEMALE">Female</option><option value="MALE">Male</option><option value="NON_BINARY">Non-binary</option><option value="PREFER_NOT_TO_SAY">Prefer not to say</option></select></Field>
        <Field errors={errors} name="mobile" title="Mobile"><input name="mobile" type="tel" autoComplete="tel" value={values.mobile} onChange={(event) => setValue("mobile", event.target.value)} className={input} /></Field>
        <Field errors={errors} name="joiningDate" title="Joining date" required><input name="joiningDate" type="date" value={values.joiningDate} onChange={(event) => setValue("joiningDate", event.target.value)} className={input} /></Field>
        <Field errors={errors} name="email" title="Email" hint="Required when creating a new login account."><input name="email" type="email" autoComplete="email" value={values.email} onChange={(event) => setValue("email", event.target.value)} className={input} /></Field>
      </div></div>}

      {step === 1 && <div className="space-y-4"><p className="text-sm text-slate-600">Set the employee&apos;s organizational assignments and working schedule. No default shift or weekly off is assigned.</p>{optionsPending}<div className="grid gap-4 sm:grid-cols-2">
        <Field errors={errors} name="employmentType" title="Employment type" required><select name="employmentType" value={values.employmentType} onChange={(event) => setValue("employmentType", event.target.value)} className={input}>{[["FULL_TIME", "Full-time"], ["PART_TIME", "Part-time"], ["CONTRACT", "Contract"], ["INTERN", "Intern"]].map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></Field>
        <Field errors={errors} name="departmentId" title="Department"><select name="departmentId" value={values.departmentId} onChange={(event) => setValue("departmentId", event.target.value)} className={input}><option value="">Unassigned</option>{departments.map((item) => <option key={item.id} value={item.id}>{String(item.name)}</option>)}</select>{!optionsLoading && departments.length === 0 && <span className="mt-1 block text-xs text-amber-700">No active departments are configured.</span>}</Field>
        <Field errors={errors} name="designationId" title="Designation"><select name="designationId" value={values.designationId} onChange={(event) => setValue("designationId", event.target.value)} className={input}><option value="">Unassigned</option>{designations.map((item) => <option key={item.id} value={item.id}>{String(item.name)}</option>)}</select>{!optionsLoading && designations.length === 0 && <span className="mt-1 block text-xs text-amber-700">No active designations are configured.</span>}</Field>
        <Field errors={errors} name="reportingManagerId" title="Reporting manager"><select name="reportingManagerId" value={values.reportingManagerId} onChange={(event) => setValue("reportingManagerId", event.target.value)} className={input}><option value="">No manager yet</option>{managers.map((item) => <option key={item.id} value={item.id}>{String(item.employeeCode)} · {String(item.firstName)} {String(item.lastName)}</option>)}</select>{!optionsLoading && managers.length === 0 && <span className="mt-1 block text-xs text-slate-500">No active managers are available.</span>}</Field>
        <Field errors={errors} name="shiftId" title="Shift" required><select name="shiftId" value={values.shiftId} onChange={(event) => setValue("shiftId", event.target.value)} className={input}><option value="">Choose an active shift</option>{shifts.filter((item) => item.isActive).map((item) => <option key={item.id} value={item.id}>{String(item.name)} · {String(item.startTime)}–{String(item.endTime)} · {String(item.gracePeriodMinutes)} min grace</option>)}</select>{!optionsLoading && shifts.length === 0 && <span className="mt-1 block text-xs text-amber-700">Create an active shift before onboarding an employee.</span>}</Field>
        <Field errors={errors} name="weeklyOffDay" title="Weekly off" required><select name="weeklyOffDay" value={values.weeklyOffDay} onChange={(event) => setValue("weeklyOffDay", event.target.value)} className={input}><option value="">Choose a day</option>{WEEKDAYS.map((day) => <option key={day} value={day}>{weekday(day)}</option>)}</select></Field>
      </div></div>}

      {step === 2 && <div className="space-y-5"><div><label className={label} htmlFor="accountMode">Login account</label><select id="accountMode" name="accountMode" value={accountMode} onChange={(event) => { setValue("accountMode", event.target.value); setErrors({}); }} className={input}><option value="create">Create a new login account</option><option value="link">Link an existing internal user</option><option value="none">Employee does not need login access yet</option></select></div>
        {accountMode === "create" && <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4"><p className="text-sm text-slate-600">The employee&apos;s email address will be used as the login username.</p><div className="grid gap-4 sm:grid-cols-2"><Field errors={errors} name="loginRole" title="Login role" required><select name="loginRole" value={values.loginRole} onChange={(event) => setValue("loginRole", event.target.value)} className={input}>{EMPLOYEE_LOGIN_ROLES.map((role) => <option key={role} value={role}>{roleLabels[role]}</option>)}</select></Field><div className="hidden sm:block" /><Field errors={errors} name="password" title="Initial password" required><div className="relative"><input name="password" type={passwordVisible ? "text" : "password"} autoComplete="new-password" minLength={12} maxLength={128} value={values.password} onChange={(event) => setValue("password", event.target.value)} className={`${input} pr-11`} /><button type="button" aria-label={passwordVisible ? "Hide password" : "Show password"} onClick={() => setPasswordVisible((current) => !current)} className="absolute inset-y-0 right-0 inline-flex w-10 items-center justify-center rounded-r-lg text-slate-500 hover:text-[#9D174D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#9D174D]"><span aria-hidden="true">{passwordVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</span></button></div>{!errors.password && <span className="mt-1 block text-xs text-slate-500">12–128 characters with uppercase, lowercase, a number and a symbol.</span>}</Field>
          <Field errors={errors} name="confirmPassword" title="Confirm password" required><div className="relative"><input name="confirmPassword" type={passwordVisible ? "text" : "password"} autoComplete="new-password" minLength={12} maxLength={128} value={values.confirmPassword} onChange={(event) => setValue("confirmPassword", event.target.value)} className={`${input} pr-10`} />{values.confirmPassword && values.password === values.confirmPassword && <Check aria-label="Passwords match" className="absolute right-3 top-3 h-4 w-4 text-emerald-700" />}</div>{!errors.confirmPassword && values.confirmPassword && values.password !== values.confirmPassword && <span className="mt-1 block text-xs text-rose-700">Passwords do not match.</span>}{!errors.confirmPassword && values.confirmPassword && values.password === values.confirmPassword && <span className="mt-1 block text-xs text-emerald-700">Passwords match.</span>}</Field>
        </div>{values.password && !validatePasswordStrength(values.password) && <p className="text-xs font-medium text-emerald-700">Password meets the current requirements.</p>}</div>}
        {accountMode === "link" && <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4"><Field errors={errors} name="userId" title="Existing user account" required><select name="userId" value={values.userId} onChange={(event) => setValue("userId", event.target.value)} className={input}><option value="">Choose an account</option>{users.map((item) => <option key={item.id} value={item.id}>{String(item.firstName)} {String(item.lastName)} · {String(item.email)} ({String(item.role).replaceAll("_", " ")})</option>)}</select>{!optionsLoading && users.length === 0 && <span className="mt-1 block text-xs text-amber-700">No unlinked internal user accounts are available.</span>}</Field><p className="mt-2 text-xs text-slate-500">Linking an existing account does not ask for or change its password.</p></div>}
        {accountMode === "none" && <div className="rounded-xl border border-blue-100 bg-blue-50/70 p-4 text-sm text-blue-900">No application login will be created or linked for this employee.</div>}
      </div>}

      {step === 3 && <div className="space-y-5"><div className="grid gap-5 sm:grid-cols-2"><section className="space-y-4 rounded-xl border border-slate-200 p-4"><h3 className="text-sm font-semibold text-slate-900">Work information</h3><Field errors={errors} name="workLocation" title="Work location"><input name="workLocation" value={values.workLocation} onChange={(event) => setValue("workLocation", event.target.value)} className={input} /></Field><Field errors={errors} name="address" title="Address"><textarea name="address" rows={3} value={values.address} onChange={(event) => setValue("address", event.target.value)} className={`${input} h-auto py-2`} /></Field></section><section className="space-y-4 rounded-xl border border-slate-200 p-4"><h3 className="text-sm font-semibold text-slate-900">Emergency contact</h3><Field errors={errors} name="emergencyContactName" title="Contact name"><input name="emergencyContactName" autoComplete="name" value={values.emergencyContactName} onChange={(event) => setValue("emergencyContactName", event.target.value)} className={input} /></Field><Field errors={errors} name="emergencyRelationship" title="Relationship"><input name="emergencyRelationship" value={values.emergencyRelationship} onChange={(event) => setValue("emergencyRelationship", event.target.value)} className={input} /></Field><Field errors={errors} name="emergencyMobile" title="Mobile"><input name="emergencyMobile" type="tel" value={values.emergencyMobile} onChange={(event) => setValue("emergencyMobile", event.target.value)} className={input} /></Field><Field errors={errors} name="emergencyAddress" title="Address"><textarea name="emergencyAddress" rows={2} value={values.emergencyAddress} onChange={(event) => setValue("emergencyAddress", event.target.value)} className={`${input} h-auto py-2`} /></Field></section></div><section className="rounded-xl border border-slate-200 bg-slate-50 p-4"><h3 className="text-sm font-semibold text-slate-900">Review employee details</h3><dl className="mt-3 grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2"><div><dt className="text-xs text-slate-500">Employee</dt><dd className="font-medium text-slate-800">{values.firstName || "—"} {values.lastName}</dd></div><div><dt className="text-xs text-slate-500">Employee ID preview</dt><dd className="font-medium text-slate-800">{employeeCodePreview || "Assigned by server"}</dd></div><div><dt className="text-xs text-slate-500">Joining date</dt><dd className="font-medium text-slate-800">{dateLabel(values.joiningDate)}</dd></div><div><dt className="text-xs text-slate-500">Account setup</dt><dd className="font-medium capitalize text-slate-800">{accountMode === "none" ? "No login yet" : accountMode === "link" ? "Link existing user" : `Create ${values.loginRole.replaceAll("_", " ")}`}</dd></div></dl><p className="mt-3 text-xs text-slate-500">The server will create this employee as an onboarding record. Password values are not included in this summary.</p></section></div>}
    </div>

    <footer className="sticky bottom-0 z-10 flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-white px-5 py-3 sm:px-6"><span className="text-xs font-medium text-slate-500">Step {step + 1} of 4</span><div className="ml-auto flex flex-wrap items-center justify-end gap-2"><button type="button" disabled={submitting} onClick={requestClose} className={secondary}>Cancel</button>{step > 0 && <button type="button" disabled={submitting} onClick={() => { setErrors({}); setStep((current) => Math.max(0, current - 1)); }} className={secondary}><ArrowLeft aria-hidden="true" className="h-4 w-4" />Back</button>}{step < steps.length - 1 ? <button type="button" onClick={advance} className={primary}>Continue<ArrowRight aria-hidden="true" className="h-4 w-4" /></button> : <button type="submit" disabled={submitting} className={primary}>{submitting ? <><LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />Creating employee…</> : "Create employee"}</button>}</div></footer>
  </form>;

  if (presentation === "page") return <><main className="mx-auto w-full max-w-4xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">{formContent}</main><ConfirmDialog open={discardOpen} onOpenChange={setDiscardOpen} title="Discard onboarding details?" description="Your unsaved employee and login details will be cleared." cancelText="Keep editing" confirmText="Discard details" variant="destructive" onConfirm={confirmDiscard} /></>;

  return <><Dialog open={open} onOpenChange={(next) => { if (next) { setOpen(true); return; } if (submittingRef.current) return; if (dirty) setDiscardOpen(true); else { setOpen(false); onCancel?.(); } }}><DialogContent className="fixed inset-0 left-0 top-0 flex h-[100dvh] w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 bg-white p-0 shadow-2xl [&>button:last-child]:hidden sm:inset-4 sm:left-1/2 sm:top-1/2 sm:h-[88dvh] sm:max-h-[88dvh] sm:w-[min(100%,960px)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:border"><DialogHeader className="sr-only"><DialogTitle>Employee onboarding</DialogTitle><DialogDescription>Complete the four steps to create a new employee onboarding record.</DialogDescription></DialogHeader>{formContent}<button type="button" aria-label="Close employee onboarding" disabled={submitting} onClick={requestClose} className="absolute right-4 top-4 z-20 inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D] disabled:opacity-50"><X aria-hidden="true" className="h-5 w-5" /></button></DialogContent></Dialog><ConfirmDialog open={discardOpen} onOpenChange={setDiscardOpen} title="Discard onboarding details?" description="Your unsaved employee and login details will be cleared." cancelText="Keep editing" confirmText="Discard details" variant="destructive" onConfirm={confirmDiscard} /></>;
}
