"use client";

import { useEffect, useState } from "react";
import api from "@/lib/axios";
import { toast } from "sonner";
import FaceEnrollmentWizard from "@/app/employee/hrms/FaceEnrollmentWizard";
import AttendanceCapture from "@/app/employee/hrms/AttendanceCapture";
import EmployeeAttendanceSummary from "@/components/hrms/EmployeeAttendanceSummary";
import EmployeeLeaveManagement from "@/components/hrms/EmployeeLeaveManagement";

type SelfProfile = {
  employeeCode: string;
  firstName: string;
  lastName: string;
  status: string;
  profilePhotoUrl: string | null;
  mobile: string | null;
  email: string | null;
  address: string | null;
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
  const [item, setItem] = useState<SelfProfile | null>(null);
  const [error, setError] = useState("");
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
  if (!item && !error)
    return (
      <p className="mx-auto max-w-4xl text-sm text-slate-500">
        Loading your employee profile…
      </p>
    );
  if (error)
    return (
      <div className="mx-auto max-w-4xl rounded-xl border bg-white p-5">
        <h1 className="font-semibold">Employee workspace</h1>
        <p className="mt-2 text-sm text-slate-600">{error}</p>
      </div>
    );
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <header>
        <h1 className="text-2xl font-semibold">My HRMS</h1>
        <p className="text-sm text-slate-500">
          Your employee information and attendance setup.
        </p>
      </header>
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
          {/* <p className="mt-2"> <span className="font-bold">Department:</span> {item!.department?.name || "—"} ·{" "}</p>  */}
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
      <AttendanceCapture />
      <EmployeeAttendanceSummary />
      <EmployeeLeaveManagement />
      <FaceEnrollmentWizard profilePhotoUrl={item!.profilePhotoUrl} />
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
      <button
        className="rounded border px-3 py-2 text-sm"
        onClick={() =>
          toast.message("Contact a Super Admin to update employee details.")
        }
      >
        Request a profile update
      </button>
    </div>
  );
}
