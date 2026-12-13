"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import api from "@/lib/axios";
import { toast } from "sonner";
import { canApproveFaceEnrollment } from "@/lib/hrms/face-enrollment-policy";

type Enrollment = { id: string; status: string; verificationStatus: string; verificationProvider: string | null; verificationScore: number | null; livenessStatus: string; livenessProvider: string | null; livenessScore: number | null; submittedAt: string | null; reenrollmentRequestedAt: string | null; reviewedAt: string | null; rejectionReason: string | null; revokedAt: string | null; revocationReason: string | null; captureCount: number; profilePhotoUrl: string | null; employee: { employeeCode: string; firstName: string; lastName: string; status: string; profilePhotoDocumentId: string | null; department: { name: string } | null; designation: { name: string } | null }; audit: { action: string; reason: string | null; createdAt: string; actor: { firstName: string; lastName: string } }[] };
type Detail = { id: string; status: string; captures: { id: string; step: string; bytes: number; imageUrl: string }[]; audit: { action: string; reason: string | null; createdAt: string; actor: { firstName: string; lastName: string } }[]; employee: Enrollment["employee"]; profilePhotoUrl: string | null; verificationStatus: string; verificationScore: number | null; verificationProvider: string | null; livenessStatus: string; livenessScore: number | null; livenessProvider: string | null; consentedAt: string; submittedAt: string | null; reenrollmentRequestedAt: string | null; reviewedAt: string | null; rejectionReason: string | null; revokedAt: string | null; revocationReason: string | null };
const label = (value: string) => value.replaceAll("_", " ").toLowerCase().replace(/^./, (letter) => letter.toUpperCase());

export default function FaceEnrollmentAdmin() {
  const [items, setItems] = useState<Enrollment[]>([]);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [manualReviewEnabled, setManualReviewEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await api.get("/api/hrms/face-enrollments", { headers: { "Cache-Control": "no-store" } });
      setItems(response.data.items);
      setManualReviewEnabled(response.data.manualReviewEnabled === true);
      setError("");
    } catch (requestError) {
      const message = (requestError as { response?: { data?: { error?: string | { message?: string } } } }).response?.data?.error;
      setError(typeof message === "string" ? message : message?.message || "Could not load face enrollment requests.");
    } finally { setLoading(false); }
  }, []);

  const openReview = async (id: string) => {
    try {
      const response = await api.get(`/api/hrms/face-enrollments/${id}`, { headers: { "Cache-Control": "no-store" } });
      setDetail(response.data.item);
    } catch (requestError) {
      const message = (requestError as { response?: { data?: { error?: string | { message?: string } } } }).response?.data?.error;
      toast.error(typeof message === "string" ? message : message?.message || "Could not load the enrollment review.");
    }
  };

  const act = async (action: string, item: Enrollment | Detail) => {
    if (busy) return;
    let reason: string | undefined;
    if (action === "reject" || action === "revoke") {
      reason = window.prompt(action === "reject" ? "Reason for rejection" : "Reason for revocation")?.trim();
      if (!reason) return;
    }
    if (action === "approve" && (item.status === "PENDING_VERIFICATION" || item.verificationStatus !== "PASSED" || item.livenessStatus !== "PASSED")) {
      reason = window.prompt("Provider checks are unavailable or failed. Enter why this Super Admin manual review approves the enrollment.")?.trim();
      if (!reason) return;
    }
    if (action === "approve" && !window.confirm("Approve this enrollment after reviewing the reference photo and captures?")) return;
    if (action === "request-reenrollment" && !window.confirm("Request a new face enrollment? This will replace this enrollment and immediately stop its attendance use.")) return;
    setBusy(true);
    try {
      await api.post(`/api/hrms/face-enrollments/${item.id}/${action}`, { reason, ...(action === "approve" ? { reviewedProfilePhotoDocumentId: item.employee.profilePhotoDocumentId } : {}) });
      toast.success(action === "approve" ? "Enrollment approved." : action === "reject" ? "Enrollment rejected." : action === "revoke" ? "Enrollment revoked." : "Re-enrollment requested.");
      setDetail(null);
      await load();
    } catch (requestError) {
      const message = (requestError as { response?: { data?: { error?: string | { message?: string } } } }).response?.data?.error;
      toast.error(typeof message === "string" ? message : message?.message || "The enrollment action failed.");
    } finally { setBusy(false); }
  };

  useEffect(() => {
    void load();
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [load]);

  return <div className="mt-6 space-y-5">
    <header className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-semibold">Face enrollment review</h1><p className="mt-1 text-sm text-slate-600">Review enrollment evidence and decisions. Only Super Admins can open private images or change enrollment status.</p></div><Link href="/admin/hrms" className="rounded-lg border bg-white px-4 py-2 text-sm">Back to HRMS</Link></header>
    {manualReviewEnabled && <div role="status" className="rounded-lg border border-green-300 bg-green-50 p-4 text-sm text-green-950"><strong>Manual review is enabled on this server.</strong> Eligible pending-verification enrollments can be approved or rejected by a Super Admin after evidence review and a recorded reason.</div>}
    {!manualReviewEnabled && <div role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"><strong>Manual approval is disabled.</strong> Configure a reviewed face matching and liveness provider, or explicitly enable <code>HRMS_FACE_MANUAL_REVIEW_ENABLED=true</code> after approving the manual review policy. Landmark movement alone is not identity or liveness verification.</div>}
    {error && <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</div>}
    {loading ? <p className="text-sm text-slate-500">Loading enrollment requests…</p> : !items.length ? <p className="rounded-xl border bg-white p-5 text-sm text-slate-500">No face enrollment requests yet.</p> : <div className="overflow-x-auto rounded-xl border bg-white"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-slate-50"><tr>{["Employee", "Department / designation", "Submitted", "Status", "Checks", "Review"].map((heading) => <th key={heading} className="px-4 py-3 font-medium">{heading}</th>)}</tr></thead><tbody className="divide-y">{items.map((item) => <tr key={item.id}><td className="px-4 py-3"><p className="font-medium">{item.employee.firstName} {item.employee.lastName}</p><p className="text-xs text-slate-500">{item.employee.employeeCode}</p></td><td className="px-4 py-3">{item.employee.department?.name || "—"}<br/><span className="text-xs text-slate-500">{item.employee.designation?.name || "—"}</span></td><td className="px-4 py-3">{item.submittedAt ? new Date(item.submittedAt).toLocaleString() : "—"}</td><td className="px-4 py-3">{label(item.status)}{item.reenrollmentRequestedAt && <p className="text-xs text-blue-700">Employee requested re-enrollment</p>}</td><td className="px-4 py-3">Match: {label(item.verificationStatus)}<br/>Liveness: {label(item.livenessStatus)}</td><td className="px-4 py-3"><button className="rounded border px-3 py-1.5" onClick={() => void openReview(item.id)}>Review</button></td></tr>)}</tbody></table></div>}
    {detail && <div role="dialog" aria-modal="true" aria-labelledby="review-title" className="fixed inset-0 z-50 overflow-y-auto bg-black/50 p-3 sm:p-8"><section className="mx-auto max-w-5xl rounded-xl bg-white p-5 shadow-xl"><div className="flex items-start justify-between gap-3"><div><p className="text-xs uppercase tracking-wider text-[#9a7547]">Enrollment {detail.id}</p><h2 id="review-title" className="text-xl font-semibold">{detail.employee.firstName} {detail.employee.lastName} · {detail.employee.employeeCode}</h2><p className="text-sm text-slate-600">{detail.employee.department?.name || "—"} · {detail.employee.designation?.name || "—"} · {label(detail.status)}</p></div><button className="rounded border px-3 py-1" onClick={() => setDetail(null)}>Close</button></div>
      <div className="mt-4 grid gap-3 sm:grid-cols-3"><div className="rounded-lg bg-slate-50 p-3 text-sm"><strong>Face match</strong><p>{label(detail.verificationStatus)}{detail.verificationProvider ? ` · ${detail.verificationProvider}` : ""}</p><p>{detail.verificationScore === null ? "No score" : `Score: ${detail.verificationScore}`}</p></div><div className="rounded-lg bg-slate-50 p-3 text-sm"><strong>Liveness</strong><p>{label(detail.livenessStatus)}{detail.livenessProvider ? ` · ${detail.livenessProvider}` : ""}</p><p>{detail.livenessScore === null ? "No score" : `Score: ${detail.livenessScore}`}</p></div><div className="rounded-lg bg-slate-50 p-3 text-sm"><strong>Consent recorded</strong><p>{new Date(detail.consentedAt).toLocaleString()}</p><p>Submitted: {detail.submittedAt ? new Date(detail.submittedAt).toLocaleString() : "—"}</p></div></div>
      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3"><figure><img src={detail.profilePhotoUrl || "/icons/employee-192.png"} alt="Registered profile photo reference" className="aspect-square w-full rounded-lg bg-slate-100 object-cover"/><figcaption className="mt-1 text-xs">Current registered profile reference</figcaption></figure>{detail.captures.map((capture) => { const caption = detail.captures.length === 1 && capture.step === "STRAIGHT" ? "Front-facing enrollment photograph" : `Historical capture: ${label(capture.step)}`; return <figure key={capture.id}><img src={capture.imageUrl} alt={caption} className="aspect-square w-full rounded-lg bg-slate-100 object-cover"/><figcaption className="mt-1 text-xs">{caption} · {Math.ceil(capture.bytes / 1024)} KB</figcaption></figure>; })}</div>
      {detail.rejectionReason && <p className="mt-3 text-sm text-red-700">Rejection reason: {detail.rejectionReason}</p>}{detail.revocationReason && <p className="mt-3 text-sm text-red-700">Revocation reason: {detail.revocationReason}</p>}
      <section className="mt-5 rounded-lg border p-3"><h3 className="font-medium">Audit history</h3>{detail.audit.map((event, index) => <p key={`${event.action}-${index}`} className="mt-1 text-sm text-slate-600">{label(event.action)} · {event.actor.firstName} {event.actor.lastName} · {new Date(event.createdAt).toLocaleString()}{event.reason ? ` · ${event.reason}` : ""}</p>)}</section>
      <div className="mt-5 flex flex-wrap gap-2">{canApproveFaceEnrollment(detail.status, detail.verificationStatus, detail.livenessStatus, manualReviewEnabled) && <button disabled={busy} className="rounded-lg bg-green-700 px-4 py-2 text-white disabled:opacity-40" onClick={() => void act("approve", detail)}>Approve</button>}{["PENDING_APPROVAL", "PENDING_VERIFICATION"].includes(detail.status) && <button disabled={busy} className="rounded-lg bg-red-700 px-4 py-2 text-white disabled:opacity-50" onClick={() => void act("reject", detail)}>Reject with reason</button>}{detail.status === "APPROVED" && <button disabled={busy} className="rounded-lg bg-red-700 px-4 py-2 text-white disabled:opacity-50" onClick={() => void act("revoke", detail)}>Revoke with reason</button>}{["APPROVED", "REJECTED", "REVOKED", "PENDING_VERIFICATION"].includes(detail.status) && <button disabled={busy} className="rounded-lg border px-4 py-2 disabled:opacity-50" onClick={() => void act("request-reenrollment", detail)}>Request re-enrollment</button>}</div>
      <p className="mt-4 text-xs text-slate-500">Approval requires both server-side providers to pass, or the explicit manual review configuration. Keep review evidence private. Stored captures are encrypted and removed after the configured retention period.</p>
    </section></div>}
  </div>;
}
