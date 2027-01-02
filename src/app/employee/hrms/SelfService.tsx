"use client";

import { useEffect, useState } from "react";
import api from "@/lib/axios";
import { toast } from "sonner";
import FaceEnrollmentWizard from "@/app/employee/hrms/FaceEnrollmentWizard";
import AttendanceCapture from "@/app/employee/hrms/AttendanceCapture";
import EmployeeAttendanceSummary from "@/components/hrms/EmployeeAttendanceSummary";
import EmployeeLeaveManagement from "@/components/hrms/EmployeeLeaveManagement";
import EmployeeAttendanceHistory from "@/components/hrms/EmployeeAttendanceHistory";
import EmployeeAttendanceCorrections from "@/components/hrms/EmployeeAttendanceCorrections";
import EmployeePayrollSummary from "@/components/hrms/EmployeePayrollSummary";

type SelfProfile = {
  employeeCode: string;
  firstName: string;
  lastName: string;
  status: string;
  profilePhotoUrl: string | null;
  mobile: string | null;
  email: string | null;
  address: string | null;
  emergencyContactName: string | null;
  emergencyRelationship: string | null;
  emergencyMobile: string | null;
  emergencyAddress: string | null;
  joiningDate: string;
  employmentType: string;
  workLocation: string | null;
  shiftAssignment: string | null;
  weeklyOff: string | null;
  department: { name: string } | null;
  designation: { name: string } | null;
  reportingManager: { firstName: string; lastName: string } | null;
  documents: {
    id: string;
    type: string;
    fileName: string;
    createdAt: string;
  }[];
  history: {
    changeType: string;
    previousDepartment: string | null;
    newDepartment: string | null;
    previousDesignation: string | null;
    newDesignation: string | null;
    effectiveDate: string;
  }[];
};

export default function SelfService() {
  const [activeTab, setActiveTab] = useState<"today" | "history" | "leave" | "salary">("today");
  const [item, setItem] = useState<SelfProfile | null>(null);
  const [error, setError] = useState("");
  const [editingContacts, setEditingContacts] = useState(false);
  const [profileBusy, setProfileBusy] = useState(false);
  useEffect(() => {
    void api
      .get("/api/hrms/me", { headers: { "Cache-Control": "no-store" } })
      .then((response) => setItem(response.data.item))
      .catch((requestError) =>
        setError(
          requestError.response?.data?.error?.message ||
            requestError.response?.data?.error ||
            "Could not load your employee profile.",
        ),
      );
  }, []);
  async function saveContacts(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!item || profileBusy) return;
    const form = event.currentTarget; const values = new FormData(form); setProfileBusy(true);
    try {
      const response = await api.patch("/api/hrms/me", { mobile: values.get("mobile"), address: values.get("address"), emergencyContactName: values.get("emergencyContactName"), emergencyRelationship: values.get("emergencyRelationship"), emergencyMobile: values.get("emergencyMobile"), emergencyAddress: values.get("emergencyAddress") });
      setItem((current) => current ? { ...current, ...response.data.item } : current); setEditingContacts(false); toast.success("Contact information updated.");
    } catch (requestError) { const responseError = requestError as { response?: { data?: { error?: string } } }; toast.error(responseError.response?.data?.error || "Contact information could not be updated."); }
    finally { setProfileBusy(false); }
  }
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <header>
        <h1 className="text-2xl font-semibold">My HRMS</h1>
        <p className="text-sm text-slate-500">Your employee information and attendance setup.</p>
      </header>
      {error && <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{error} Attendance, leave and payroll sections load independently below.</p>}
      {!item && !error && <p className="text-sm text-slate-500">Loading your employee profile…</p>}
      {item && <>
      <section className="grid gap-3 md:gap-4 rounded-xl border bg-white p-5 sm:grid-cols-[auto_1fr]">
        {item!.profilePhotoUrl ? (
          <img
            src={item!.profilePhotoUrl}
            alt="Your employee profile"
            className="h-24 w-24 rounded-full bg-slate-100 object-cover"
          />
        ) : (
          <div
            aria-label="No profile photo"
            className="h-24 w-24 rounded-full bg-slate-100"
          />
        )}
        <div>
          <h2 className="text-xl font-semibold">
            {item!.firstName} {item!.lastName}
          </h2>
          <p className="text-sm text-slate-500">
            Employee ID: {item!.employeeCode}
          </p>
          <p className="mt-2"><span className="font-bold">Department:</span> {item.department?.name || "—"}</p>
          <p className="mt-2"><span className="font-bold">Designation:</span> {item!.designation?.name || "—"}</p> 
        </div>
        <div>
          <p>
            <strong>Employment:</strong> {item!.employmentType}
          </p>
          <p>
            <strong>Joining date:</strong>{" "}
            {new Date(item!.joiningDate).toLocaleDateString()}
          </p>
          <p>
            <strong>Work location:</strong> {item!.workLocation || "—"}
          </p>
          <p>
            <strong>Shift:</strong> {item!.shiftAssignment || "—"} ·{" "}
            <strong>Weekly off:</strong> {item!.weeklyOff || "—"}
          </p>
        </div>
        <div>
          <p>
            <strong>Mobile:</strong> {item!.mobile || "—"}
          </p>
          <p>
            <strong>Email:</strong> {item!.email || "—"}
          </p>
          <p>
            <strong>Address:</strong> {item!.address || "—"}
          </p>
        </div>
      </section>
      <section className="rounded-xl border bg-white p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3"><div><h2 className="font-semibold">Contact information</h2><p className="text-xs text-slate-500">Email and login identifiers are read-only. Contact updates do not change your account credentials.</p></div><button type="button" onClick={() => setEditingContacts((value) => !value)} className="rounded border px-3 py-2 text-sm">{editingContacts ? "Cancel" : "Edit contacts"}</button></div>
        {editingContacts ? <form onSubmit={(event) => void saveContacts(event)} className="mt-3 grid gap-3 sm:grid-cols-2"><label className="text-sm">Mobile<input name="mobile" defaultValue={item.mobile ?? ""} maxLength={200} className="mt-1 w-full rounded border px-3 py-2"/></label><label className="text-sm">Email (read-only)<input value={item.email ?? ""} readOnly className="mt-1 w-full rounded border bg-slate-50 px-3 py-2"/></label><label className="text-sm sm:col-span-2">Address<textarea name="address" defaultValue={item.address ?? ""} maxLength={1000} rows={2} className="mt-1 w-full rounded border px-3 py-2"/></label><label className="text-sm">Emergency contact<input name="emergencyContactName" defaultValue={item.emergencyContactName ?? ""} maxLength={200} className="mt-1 w-full rounded border px-3 py-2"/></label><label className="text-sm">Relationship<input name="emergencyRelationship" defaultValue={item.emergencyRelationship ?? ""} maxLength={200} className="mt-1 w-full rounded border px-3 py-2"/></label><label className="text-sm">Emergency mobile<input name="emergencyMobile" defaultValue={item.emergencyMobile ?? ""} maxLength={200} className="mt-1 w-full rounded border px-3 py-2"/></label><label className="text-sm sm:col-span-2">Emergency address<textarea name="emergencyAddress" defaultValue={item.emergencyAddress ?? ""} maxLength={1000} rows={2} className="mt-1 w-full rounded border px-3 py-2"/></label><button disabled={profileBusy} className="rounded bg-[#9D174D] px-3 py-2 text-sm text-white disabled:opacity-50 sm:col-span-2">{profileBusy ? "Saving…" : "Save contact information"}</button></form> : <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2"><p><strong>Mobile:</strong> {item.mobile || "—"}</p><p><strong>Email:</strong> {item.email || "—"}</p><p className="sm:col-span-2"><strong>Address:</strong> {item.address || "—"}</p><p><strong>Emergency contact:</strong> {item.emergencyContactName || "—"} {item.emergencyRelationship ? `(${item.emergencyRelationship})` : ""}</p><p><strong>Emergency mobile:</strong> {item.emergencyMobile || "—"}</p></div>}
      </section>
      </>}
      <div className="space-y-4">
        <div role="tablist" aria-label="Employee HRMS sections" className="flex max-w-full gap-2 overflow-x-auto rounded-xl border bg-white p-2 text-sm">
          {([ ["today", "Today’s Attendance"], ["history", "Attendance History"], ["leave", "Leave"], ["salary", "Salary & Payslips"] ] as const).map(([key, label]) => (
            <button key={key} id={`employee-hrms-tab-${key}`} type="button" role="tab" aria-selected={activeTab === key} aria-controls={`employee-hrms-panel-${key}`} onClick={() => setActiveTab(key)} className={`shrink-0 rounded-lg px-3 py-2.5 font-medium transition-colors ${activeTab === key ? "bg-[#9D174D] text-white" : "text-slate-600 hover:bg-slate-100"}`}>
              {label}
            </button>
          ))}
        </div>
        <section id="employee-hrms-panel-today" role="tabpanel" aria-labelledby="employee-hrms-tab-today" hidden={activeTab !== "today"} className="space-y-5">
          {item && <FaceEnrollmentWizard profilePhotoUrl={item.profilePhotoUrl} />}
          <AttendanceCapture />
          <EmployeeAttendanceSummary />
        </section>
        <section id="employee-hrms-panel-history" role="tabpanel" aria-labelledby="employee-hrms-tab-history" hidden={activeTab !== "history"} className="space-y-5">
          <EmployeeAttendanceHistory />
          <EmployeeAttendanceCorrections />
        </section>
        <section id="employee-hrms-panel-leave" role="tabpanel" aria-labelledby="employee-hrms-tab-leave" hidden={activeTab !== "leave"} className="space-y-5">
          <EmployeeLeaveManagement />
        </section>
        <section id="employee-hrms-panel-salary" role="tabpanel" aria-labelledby="employee-hrms-tab-salary" hidden={activeTab !== "salary"} className="space-y-5">
          <EmployeePayrollSummary />
        </section>
      </div>
      {item && <>
      <section className="rounded-xl border bg-white p-5">
        <h2 className="font-semibold">My documents</h2>
        <ul className="mt-3 divide-y">
          {item!.documents.map((document) => (
            <li key={document.id} className="flex justify-between py-2 text-sm">
              <span>
                {document.type} · {document.fileName}
              </span>
              <a
                className="text-[#7f303a] underline"
                href={`/api/hrms/documents/${document.id}/content`}
              >
                Download privately
              </a>
            </li>
          ))}
        </ul>
        {!item!.documents.length && (
          <p className="mt-2 text-sm text-slate-500">
            No documents are available.
          </p>
        )}
      </section>
      <section className="rounded-xl border bg-white p-5">
        <h2 className="font-semibold">Employment history</h2>
        <ul className="mt-3 divide-y">
          {item!.history.map((history, index) => (
            <li
              key={`${history.effectiveDate}-${index}`}
              className="py-2 text-sm"
            >
              {history.changeType} ·{" "}
              {new Date(history.effectiveDate).toLocaleDateString()} ·{" "}
              {history.previousDepartment || "—"} →{" "}
              {history.newDepartment || "—"} ·{" "}
              {history.previousDesignation || "—"} →{" "}
              {history.newDesignation || "—"}
            </li>
          ))}
        </ul>
        {!item!.history.length && (
          <p className="mt-2 text-sm text-slate-500">
            No changes have been recorded.
          </p>
        )}
      </section>
      </>}
    </div>
  );
}
