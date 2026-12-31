"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Activity,
  ArrowLeft,
  ArrowUpRight,
  Building2,
  CalendarClock,
  CircleCheck,
  CircleX,
  Check,
  CheckCircle2,
  CircleAlert,
  Clock3,
  Contact,
  ExternalLink,
  FileText,
  Flag,
  Globe2,
  History,
  Info,
  LayoutGrid,
  LoaderCircle,
  Mail,
  MapPin,
  Package,
  Phone,
  Pencil,
  Plus,
  ShieldCheck,
  Tag,
  Truck,
  UserRound,
  UserRoundCheck,
  X,
} from "lucide-react";
import { getAdminLead } from "@/services/lead.service";
import api from "@/lib/axios";
import { toast } from "sonner";
import { apiErrorMessage } from "@/services/service-utils";
import type { LeadDetail } from "@/types/lead";
import { usePrompt } from "@/components/common/PromptProvider";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";

type LeadDetailTab = "overview" | "products" | "verification" | "followups" | "activity";

const labelFor = (value?: string | null) =>
  typeof value !== "string" || !value.trim()
    ? "Not provided"
    : value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
const dateLabel = (value?: string | null) => {
  if (!value) return "Not recorded";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Not recorded"
    : new Intl.DateTimeFormat("en-IN", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(date);
};

const safeExternalHref = (value?: string | null) => {
  if (!value) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
};

function DetailSection({
  title,
  children,
  tab,
  activeTab,
  className = "",
  actions,
  icon,
}: {
  title: string;
  children: ReactNode;
  tab: LeadDetailTab;
  activeTab: LeadDetailTab;
  className?: string;
  actions?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <section hidden={tab !== activeTab} className={`min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 ${className}`}>
      <div className="mb-4 flex items-center justify-between gap-3 border-b border-slate-100 pb-3"><div className="flex min-w-0 items-center gap-2"><span className="grid size-8 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-600">{icon ?? <FileText size={16} />}</span><h2 className="text-sm font-semibold text-slate-900">{title}</h2></div>{actions}</div>
      {children}
    </section>
  );
}

function Value({ label, value }: { label: string; value: ReactNode }) {
  const hasValue = value !== null && value !== undefined && value !== "";
  return (
    <div className="min-w-0">
      <dt className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
        {label}
      </dt>
      <dd className="mt-1 break-words text-sm text-slate-800">
        {hasValue ? value : <span className="text-slate-400">Not provided</span>}
      </dd>
    </div>
  );
}

export default function AdminLeadDetailPage({
  basePath = "/admin/leads",
}: {
  basePath?: string;
}) {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const prompt = usePrompt();
  const [lead, setLead] = useState<LeadDetail | null>(null);
  const [activeTab, setActiveTab] = useState<LeadDetailTab>("overview");
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activityType, setActivityType] = useState("PHONE_CALL");
  const [activityText, setActivityText] = useState("");
  const [contactMade, setContactMade] = useState(false);
  const [followDate, setFollowDate] = useState("");
  const [followNote, setFollowNote] = useState("");
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [buyerApprovalBusy, setBuyerApprovalBusy] = useState(false);
  const buyerApprovalBusyRef = useRef(false);
  const [tagInput, setTagInput] = useState("");
  const [conversionOpen, setConversionOpen] = useState(false);
  const [conversionBusy, setConversionBusy] = useState(false);
  const [conversionError, setConversionError] = useState("");
  const [conversionData, setConversionData] = useState<Record<string, string>>(
    {},
  );
  const conversionDialogRef = useRef<HTMLFormElement | null>(null);
  const conversionCloseRef = useRef<HTMLButtonElement | null>(null);
  const conversionBusyRef = useRef(false);
  useEffect(() => {
    conversionBusyRef.current = conversionBusy;
  }, [conversionBusy]);
  useEffect(() => {
    if (!conversionOpen) return;
    const priorFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    requestAnimationFrame(() => conversionCloseRef.current?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (!conversionBusyRef.current) {
          setConversionOpen(false);
          setConversionError("");
        }
        return;
      }
      if (event.key !== "Tab") return;
      const dialog = conversionDialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])"));
      if (!focusable.length) { event.preventDefault(); dialog.focus(); return; }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
      priorFocus?.focus();
    };
  }, [conversionOpen]);
  const [duplicateMatches, setDuplicateMatches] = useState<
    Array<{
      id: string;
      status: string;
      confidence: string;
      reasons: string[];
      reviewNote: string | null;
      candidate: {
        id: string;
        referenceNumber: string;
        businessName: string;
        buyerName: string;
        mobile: string;
        email: string;
        gstin: string | null;
        createdAt: string;
        stage: string;
        assignedToId: string | null;
        assignedTo: { firstName: string; lastName: string } | null;
      };
    }>
  >([]);
  const [duplicateLoading, setDuplicateLoading] = useState(true);
  const [duplicateError, setDuplicateError] = useState("");
  const [restrictedDuplicates, setRestrictedDuplicates] = useState(false);
  const [mergeMatch, setMergeMatch] = useState<string>("");
  const [mergePrimaryId, setMergePrimaryId] = useState("");
  const [mergeAssignedToId, setMergeAssignedToId] = useState("");
  const [mergeChoices, setMergeChoices] = useState<
    Record<string, "PRIMARY" | "SECONDARY">
  >({});
  const [executiveChoices, setExecutiveChoices] = useState<
    Array<{ id: string; firstName: string; lastName: string }>
  >([]);
  const [editProfile, setEditProfile] = useState(false);
  const [lostReason, setLostReason] = useState("");
  const [lostDialog, setLostDialog] = useState(false);
  const [lostNotes, setLostNotes] = useState("");
  const [competitorName, setCompetitorName] = useState("");
  const [priceObjection, setPriceObjection] = useState("");
  const [reactivationDueAt, setReactivationDueAt] = useState("");
  const [reactivationNote, setReactivationNote] = useState("");
  const [reactivationStage, setReactivationStage] = useState("CONTACTED");
  const [reactivationFollowUpAt, setReactivationFollowUpAt] = useState("");
  const [reactivationFollowUpNote, setReactivationFollowUpNote] = useState("");
  const [mergeOtherLead, setMergeOtherLead] = useState<LeadDetail | null>(null);
  const [mergeConfirmOpen, setMergeConfirmOpen] = useState(false);

  useEffect(() => {
    setActiveTab("overview");
  }, [id]);

  useEffect(() => {
    void api
      .get("/api/auth/session")
      .then((r) => setIsSuperAdmin(r.data.data.role === "SUPER_ADMIN"))
      .catch(() => {});
    let active = true;
    setLoading(true);
    getAdminLead(id)
      .then((result) => {
        if (active) setLead(result);
      })
      .catch((caught) => {
        const mergedId =
          caught && typeof caught === "object"
            ? (
                caught as {
                  response?: {
                    data?: {
                      error?: { details?: { mergedIntoLeadId?: string } };
                    };
                  };
                }
              ).response?.data?.error?.details?.mergedIntoLeadId
            : undefined;
        if (mergedId) {
          router.replace(`${basePath}/${mergedId}`);
          return;
        }
        if (active)
          setError(
            apiErrorMessage(caught, "Lead details could not be loaded."),
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    setDuplicateLoading(true);
    setDuplicateError("");
    void api
      .get(`/api/admin/leads/${id}/duplicates`)
      .then((r) => {
        if (active) {
          setDuplicateMatches(r.data.data.items);
          setRestrictedDuplicates(r.data.data.restrictedMatches);
        }
      })
      .catch(() => {
        if (active) setDuplicateError("Duplicate information could not be loaded.");
      })
      .finally(() => {
        if (active) setDuplicateLoading(false);
      });
    void api
      .get("/api/admin/sales-executives")
      .then((r) => {
        if (active)
          setExecutiveChoices(
            r.data.data.items.filter((u: { isActive: boolean }) => u.isActive),
          );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [id, basePath, router]);

  async function reloadLeadAndDuplicates() {
    const [fresh, matches] = await Promise.all([
      getAdminLead(id),
      api.get(`/api/admin/leads/${id}/duplicates`),
    ]);
    setLead(fresh);
    setDuplicateMatches(matches.data.data.items);
    setRestrictedDuplicates(matches.data.data.restrictedMatches);
  }
  async function refreshLeadActivity() {
    try {
      const latest = await getAdminLead(id);
      setLead((current) => current ? { ...current, activities: latest.activities } : current);
    } catch {
      toast.error("The action succeeded, but the activity timeline could not be refreshed.");
    }
  }
  async function saveBuyerDecision() {
    if (!lead || buyerApprovalBusyRef.current) return;
    const decision = document.getElementById("buyer-decision");
    const reasonInput = document.getElementById("buyer-reason");
    if (!(decision instanceof HTMLSelectElement) || !(reasonInput instanceof HTMLInputElement)) return;

    const requestedStatus = decision.value;
    const reason = reasonInput.value;
    buyerApprovalBusyRef.current = true;
    setBuyerApprovalBusy(true);
    try {
      const response = await api.patch(`/api/admin/leads/${lead.id}/verification`, {
        action: "approval",
        status: requestedStatus,
        reason,
      });
      const updatedStatus = response.data?.data?.buyerApprovalStatus;
      if (typeof updatedStatus !== "string") {
        throw new Error("The approval response did not include a buyer status.");
      }

      setLead((current) => current ? {
        ...current,
        buyerApprovalStatus: updatedStatus,
        buyerApprovalReason: reason.trim() || null,
      } : current);
      toast.success("Buyer status updated.");

      try {
        setLead(await getAdminLead(lead.id));
      } catch {
        toast.error("Buyer status was updated, but the lead details could not be refreshed.");
      }
    } catch {
      toast.error("Buyer decision failed. A rejection reason is required.");
    } finally {
      buyerApprovalBusyRef.current = false;
      setBuyerApprovalBusy(false);
    }
  }
  async function beginMerge(matchId: string, candidateId: string) {
    try {
      const other = await getAdminLead(candidateId);
      setMergeOtherLead(other);
      setMergeMatch(matchId);
      setMergePrimaryId(id);
      setMergeAssignedToId(
        lead?.assignedToId === other.assignedToId
          ? (lead?.assignedToId ?? "same")
          : "",
      );
      const fields = [
        "businessName",
        "businessType",
        "gstin",
        "website",
        "socialMediaUrl",
        "buyerName",
        "mobile",
        "whatsappNumber",
        "email",
        "preferredContactMethod",
        "city",
        "state",
        "pincode",
        "country",
        "businessAddress",
        "deliveryAddress",
        "deliveryCity",
        "deliveryState",
        "deliveryPincode",
        "deliveryContactName",
        "deliveryContactPhone",
        "notes",
        "estimatedTotalQuantity",
        "estimatedOrderValue",
        "preferredPaymentMode",
      ];
      const choices: Record<string, "PRIMARY" | "SECONDARY"> = {};
      for (const f of fields) {
        const a = (lead as unknown as Record<string, unknown>)?.[f];
        const b = (other as unknown as Record<string, unknown>)[f];
        if (a !== b && b !== null && b !== undefined && b !== "")
          choices[f] = "PRIMARY";
      }
      setMergeChoices(choices);
    } catch {
      toast.error("The candidate lead could not be loaded for comparison.");
    }
  }
  async function submitMerge() {
    if (!mergeOtherLead || !mergeMatch) return;
    const primaryId = mergePrimaryId;
    const secondaryId = primaryId === id ? mergeOtherLead.id : id;
    const primaryAssigned =
      primaryId === id ? lead?.assignedToId : mergeOtherLead.assignedToId;
    const secondaryAssigned =
      primaryId === id ? mergeOtherLead.assignedToId : lead?.assignedToId;
    let assignedToId: string | null | undefined = undefined;
    if (primaryAssigned !== secondaryAssigned) {
      if (!mergeAssignedToId) {
        toast.error("Choose the surviving lead's assignment.");
        return;
      }
      assignedToId =
        mergeAssignedToId === "__UNASSIGNED__" ? null : mergeAssignedToId;
    }
    try {
      await api.post(`/api/admin/leads/${id}/merge`, {
        primaryLeadId: primaryId,
        secondaryLeadId: secondaryId,
        ...(assignedToId !== undefined ? { assignedToId } : {}),
        fieldChoices: mergeChoices,
      });
      toast.success(
        "Leads merged. The secondary record remains available in its merge history.",
      );
      router.replace(`${basePath}/${primaryId}`);
      router.refresh();
    } catch (error) {
      toast.error(
        apiErrorMessage(
          error,
          "The leads could not be merged. Resolve all field and assignment choices first.",
        ),
      );
    }
  }

  if (loading)
    return <LeadDetailsSkeleton />;
  if (error || !lead)
    return (
      <div className="mx-auto max-w-3xl">
        <Link
          href={basePath}
          className="inline-flex items-center gap-2 text-xs text-[#9D174D]"
        >
          <ArrowLeft size={14} /> Back to leads
        </Link>
        <div
          role="alert"
          className="mt-5 rounded-md border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800"
        >
          {error || "This lead could not be found."}
        </div>
      </div>
    );

  const estimatedAmount =
    lead.estimatedOrderValue === null ? null : Number(lead.estimatedOrderValue);
  const estimatedValue =
    estimatedAmount !== null && Number.isFinite(estimatedAmount)
      ? new Intl.NumberFormat("en-IN", {
          style: "currency",
          currency: "INR",
          maximumFractionDigits: 2,
        }).format(estimatedAmount)
      : null;
  const totalQuantity = lead.leadProducts.reduce(
    (sum, item) => sum + item.requestedQuantity,
    0,
  );
  const verificationTypes = [
    "BUSINESS_DETAILS",
    "CONTACT_DETAILS",
    "GST_CERTIFICATE",
    "GSTIN",
    "BUSINESS_LEGITIMACY",
  ];
  const applicableChecks = verificationTypes.filter(
    (type) => lead.verificationChecks?.find((check) => check.checkType === type)?.status !== "NOT_APPLICABLE",
  );
  const verifiedChecks = applicableChecks.filter(
    (type) => lead.verificationChecks?.find((check) => check.checkType === type)?.status === "VERIFIED",
  ).length;
  const stageSequence = [
    "NEW",
    "ASSIGNED",
    "CONTACT_ATTEMPTED",
    "CONTACTED",
    "VERIFICATION_PENDING",
    "QUALIFIED",
    "QUOTATION_ORDER_DISCUSSION",
    "ON_HOLD",
  ];
  const recordedStages = new Set<string>([lead.stage]);
  for (const activity of lead.activities ?? []) {
    if (activity.activityType !== "STAGE_CHANGE") continue;
    for (const stage of stageSequence) {
      if (new RegExp(`\\b${stage}\\b`).test(activity.description)) {
        recordedStages.add(stage);
      }
    }
    if (/\bCONVERTED\b/.test(activity.description)) recordedStages.add("CONVERTED");
    if (/\bLOST\b/.test(activity.description)) recordedStages.add("LOST");
  }
  const nextPendingFollowUp = (lead.followUps ?? []).find(
    (followUp) => followUp.status === "PENDING",
  );
  const tabs: Array<{ id: LeadDetailTab; label: string; icon: typeof LayoutGrid }> = [
    { id: "overview", label: "Overview", icon: LayoutGrid },
    { id: "products", label: "Products & Intent", icon: Package },
    { id: "verification", label: "Verification", icon: ShieldCheck },
    { id: "followups", label: "Follow-ups", icon: CalendarClock },
    { id: "activity", label: "Activity", icon: History },
  ];
  function focusTab(index: number) {
    const nextIndex = (index + tabs.length) % tabs.length;
    setActiveTab(tabs[nextIndex].id);
    tabRefs.current[nextIndex]?.focus();
  }
  async function retryDuplicates() {
    setDuplicateLoading(true);
    setDuplicateError("");
    try {
      const response = await api.get(`/api/admin/leads/${id}/duplicates`);
      setDuplicateMatches(response.data.data.items);
      setRestrictedDuplicates(response.data.data.restrictedMatches);
    } catch {
      setDuplicateError("Duplicate information could not be loaded.");
    } finally {
      setDuplicateLoading(false);
    }
  }
  async function convertLead() {
    if (!lead || conversionBusyRef.current) return;
    conversionBusyRef.current = true;
    const currentLead = lead;
    setConversionBusy(true);
    setConversionError("");
    try {
      const response = await api.post(
        `/api/admin/leads/${currentLead.id}/convert`,
        conversionData,
      );
      toast.success("Lead converted to customer.");
      router.push(`/admin/customers/${response.data.customer.id}`);
    } catch (e) {
      setConversionError(apiErrorMessage(e, "Lead could not be converted."));
    } finally {
      conversionBusyRef.current = false;
      setConversionBusy(false);
    }
  }
  const conversionChecklist = [
    { type: "BUSINESS_DETAILS", label: "Business details" },
    { type: "CONTACT_DETAILS", label: "Contact details" },
    { type: "GST_CERTIFICATE", label: "GST certificate" },
    { type: "GSTIN", label: "GSTIN" },
    { type: "BUSINESS_LEGITIMACY", label: "Business legitimacy" },
    { type: "BUYER_APPROVAL", label: "Buyer approval" },
  ].map((item) => ({
    ...item,
    status: item.type === "BUYER_APPROVAL"
      ? lead?.buyerApprovalStatus ?? "NOT_RECORDED"
      : lead?.verificationChecks?.find((check) => check.checkType === item.type)?.status ?? "NOT_RECORDED",
  }));
  const verifiedChecklistCount = conversionChecklist.filter((item) => item.status === "VERIFIED" || item.status === "APPROVED").length;
  return (
    <div className="mx-auto w-full max-w-[1500px] space-y-4 text-slate-800">
      <ConfirmDialog open={mergeConfirmOpen} onOpenChange={setMergeConfirmOpen} title="Merge these leads?" description={mergeOtherLead && lead ? `Merge ${mergePrimaryId === id ? mergeOtherLead.referenceNumber : lead.referenceNumber} into ${mergePrimaryId === id ? lead.referenceNumber : mergeOtherLead.referenceNumber}? This cannot be undone.` : "This action cannot be undone."} confirmText="Confirm merge" variant="destructive" onConfirm={async () => { setMergeConfirmOpen(false); await submitMerge(); }} />
      <header className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <Link href={basePath} aria-label="Back to leads" className="grid size-9 shrink-0 place-items-center rounded-lg border border-slate-200 text-slate-600 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"><ArrowLeft size={16} /></Link>
            <span aria-hidden="true" className="grid size-12 shrink-0 place-items-center rounded-xl bg-rose-50 text-base font-semibold text-[#9D174D]">{lead.businessName.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "L"}</span>
            <div className="min-w-0">
              <nav aria-label="Breadcrumb" className="text-xs text-slate-500">CRM <span className="px-1.5 text-slate-300">/</span><Link href={basePath} className="hover:text-[#9D174D]">Leads</Link><span className="px-1.5 text-slate-300">/</span>Lead details</nav>
              <h1 className="mt-2 break-words text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">{lead.businessName}</h1>
              <p className="mt-1 text-xs text-slate-500">{lead.referenceNumber} <span className="px-1 text-slate-300">·</span> {labelFor(lead.businessType)}</p>
              <div className="mt-2 flex flex-wrap gap-1.5"><StatusBadge status={lead.stage} /><StatusBadge status={lead.source} /><StatusBadge status={lead.priority} /></div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 lg:justify-end">
            {isSuperAdmin && lead.stage === "QUALIFIED" && (
              <button
                type="button"
                onClick={() => {
                  setConversionData({
                    businessName: lead.businessName,
                    buyerName: lead.buyerName,
                    mobile: lead.mobile,
                    whatsappNumber: lead.whatsappNumber || "",
                    email: lead.email,
                    gstin: lead.gstin || "",
                    city: lead.city,
                    state: lead.state,
                    pincode: lead.pincode,
                    businessAddress: lead.businessAddress || "",
                    deliveryAddress: lead.deliveryAddress || "",
                    deliveryCity: lead.deliveryCity || "",
                    deliveryState: lead.deliveryState || "",
                    deliveryPincode: lead.deliveryPincode || "",
                    deliveryContactName: lead.deliveryContactName || lead.buyerName,
                    deliveryContactPhone: lead.deliveryContactPhone || lead.mobile,
                  });
                  setConversionError("");
                  setConversionOpen(true);
                }}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#9D174D] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#83133f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 focus-visible:ring-offset-2"
              >
                <ArrowUpRight size={15} /> Convert to customer
              </button>
            )}
          </div>
        </div>
      </header>

      <section aria-label="Lead summary" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <SummaryMetric icon={<UserRound size={16} />} label="Assigned executive" value={lead.assignedTo ? `${lead.assignedTo.firstName} ${lead.assignedTo.lastName}` : "Not assigned"} />
        <SummaryMetric icon={<ShieldCheck size={16} />} label="Buyer verification" value={lead.buyerApprovalStatus ? labelFor(lead.buyerApprovalStatus) : "Not recorded"} />
        <SummaryMetric icon={<Package size={16} />} label="Product interest" value={`${lead.leadProducts.length} products · ${totalQuantity.toLocaleString("en-IN")} units`} />
        <SummaryMetric icon={<CalendarClock size={16} />} label={nextPendingFollowUp ? "Next follow-up" : "Last contact"} value={nextPendingFollowUp ? dateLabel(nextPendingFollowUp.dueAt) : lead.lastContactAt ? dateLabel(lead.lastContactAt) : "Not recorded"} />
      </section>

      <section aria-label="Lead lifecycle" className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="text-sm font-semibold text-slate-900">Lead lifecycle</h2><p className="mt-1 text-xs text-slate-500">Completed markers use recorded stage-change activity; unrecorded stages remain neutral.</p></div><span className="text-xs text-slate-500">Current: <strong className="text-slate-800">{labelFor(lead.stage)}</strong></span></div>
        {lead.stage === "CONVERTED" || lead.stage === "LOST" ? <div className="mt-4 inline-flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm font-medium text-slate-700"><CheckCircle2 size={16} className={lead.stage === "CONVERTED" ? "text-emerald-600" : "text-rose-600"} />{labelFor(lead.stage)}</div> : <div className="admin-scrollbar mt-4 overflow-x-auto pb-1"><ol className="flex min-w-max items-center gap-2">{stageSequence.map((stage) => { const current = stage === lead.stage; const recorded = recordedStages.has(stage); return <li key={stage} aria-current={current ? "step" : undefined} className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${current ? "border-[#9D174D] bg-rose-50 font-semibold text-[#9D174D]" : recorded ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-slate-200 bg-white text-slate-500"}`}><span className="grid size-5 place-items-center rounded-full bg-white/80">{recorded ? <Check size={12} /> : <span className="size-1.5 rounded-full bg-current" />}</span>{labelFor(stage)}</li>; })}</ol></div>}
      </section>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm admin-scrollbar">
        <div role="tablist" aria-label="Lead workspaces" className="flex min-w-max gap-1 p-2">
          {tabs.map((tab, index) => { const Icon = tab.icon; const selected = activeTab === tab.id; return <button key={tab.id} ref={(element) => { tabRefs.current[index] = element; }} type="button" role="tab" aria-selected={selected} aria-controls="lead-details-panel" id={`lead-tab-${tab.id}`} tabIndex={selected ? 0 : -1} onClick={() => setActiveTab(tab.id)} onKeyDown={(event) => { if (event.key === "ArrowRight") { event.preventDefault(); focusTab(index + 1); } else if (event.key === "ArrowLeft") { event.preventDefault(); focusTab(index - 1); } else if (event.key === "Home") { event.preventDefault(); focusTab(0); } else if (event.key === "End") { event.preventDefault(); focusTab(tabs.length - 1); } }} className={`inline-flex h-10 items-center gap-2 rounded-lg px-3 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 sm:px-4 ${selected ? "bg-rose-50 text-[#9D174D]" : "text-slate-500 hover:bg-slate-50 hover:text-slate-800"}`}><Icon size={15} />{tab.label}</button>; })}
        </div>
      </div>

      {conversionOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-2 sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !conversionBusy) { setConversionOpen(false); setConversionError(""); } }}>
          <form ref={conversionDialogRef} role="dialog" aria-modal="true" aria-labelledby="convert-title" tabIndex={-1} onSubmit={(event) => { event.preventDefault(); void convertLead(); }} className="flex max-h-[90vh] max-h-[90dvh] w-full max-w-[960px] min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <header className="shrink-0 border-b border-slate-200 bg-white px-4 py-4 sm:px-6">
              <div className="flex items-start justify-between gap-4">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-rose-50 text-[#9D174D]"><UserRoundCheck size={21}/></span>
                  <div className="min-w-0">
                    <p className="text-[10px] font-semibold tracking-[.2em] text-[#9D174D]">CUSTOMER ONBOARDING</p>
                    <h2 id="convert-title" className="mt-1 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">Review customer details</h2>
                    <p className="mt-1 text-sm text-slate-500">Verify and confirm the customer information before conversion.</p>
                  </div>
                </div>
                <button ref={conversionCloseRef} type="button" aria-label="Close review customer details" disabled={conversionBusy} onClick={() => { setConversionOpen(false); setConversionError(""); }} className="grid size-9 shrink-0 place-items-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 disabled:opacity-50"><X size={18}/></button>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                <span className="text-xs text-slate-500">Lead reference</span>
                <span className="rounded-md bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-800">{lead.referenceNumber}</span>
                <span className="ml-1 text-xs text-slate-500">Buyer approval</span>
                <StatusBadge status={lead.buyerApprovalStatus ?? null}/>
              </div>
              <div className="mt-3 flex items-start gap-2 rounded-lg border border-sky-100 bg-sky-50 px-3 py-2.5 text-xs leading-5 text-sky-900"><Info size={15} className="mt-0.5 shrink-0 text-sky-700"/><p>Corrected values are saved on the Customer record. The original lead remains unchanged.</p></div>
            </header>

            <div className="admin-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 sm:py-5">
              <div className="grid gap-4">
                <section className="rounded-xl border border-slate-200 p-4 sm:p-5">
                  <SectionHeading icon={<Building2 size={16}/>} title="Business information"/>
                  <div className="grid gap-4 pt-4 sm:grid-cols-2">
                    <ConversionField label="Business name" value={conversionData.businessName ?? ""} required onChange={(value) => setConversionData((current) => ({ ...current, businessName: value }))}/>
                    <ConversionField label="Buyer name" value={conversionData.buyerName ?? ""} required onChange={(value) => setConversionData((current) => ({ ...current, buyerName: value }))}/>
                    <ConversionField label="GSTIN" value={conversionData.gstin ?? ""} onChange={(value) => setConversionData((current) => ({ ...current, gstin: value }))} hint="Optional"/>
                  </div>
                </section>

                <section className="rounded-xl border border-slate-200 p-4 sm:p-5">
                  <SectionHeading icon={<Contact size={16}/>} title="Contact information"/>
                  <div className="grid gap-4 pt-4 sm:grid-cols-2 lg:grid-cols-3">
                    <ConversionField label="Mobile" value={conversionData.mobile ?? ""} required type="tel" onChange={(value) => setConversionData((current) => ({ ...current, mobile: value }))}/>
                    <ConversionField label="WhatsApp" value={conversionData.whatsappNumber ?? ""} type="tel" onChange={(value) => setConversionData((current) => ({ ...current, whatsappNumber: value }))} hint="Optional"/>
                    <ConversionField label="Email" value={conversionData.email ?? ""} required type="email" onChange={(value) => setConversionData((current) => ({ ...current, email: value }))}/>
                  </div>
                </section>

                <section className="rounded-xl border border-slate-200 p-4 sm:p-5">
                  <SectionHeading icon={<MapPin size={16}/>} title="Billing address"/>
                  <div className="grid gap-4 pt-4 sm:grid-cols-2 lg:grid-cols-3">
                    <ConversionField className="sm:col-span-2 lg:col-span-3" label="Billing address" value={conversionData.businessAddress ?? ""} required multiline onChange={(value) => setConversionData((current) => ({ ...current, businessAddress: value }))}/>
                    <ConversionField label="City" value={conversionData.city ?? ""} required onChange={(value) => setConversionData((current) => ({ ...current, city: value }))}/>
                    <ConversionField label="State" value={conversionData.state ?? ""} required onChange={(value) => setConversionData((current) => ({ ...current, state: value }))}/>
                    <ConversionField label="Pincode" value={conversionData.pincode ?? ""} required inputMode="numeric" onChange={(value) => setConversionData((current) => ({ ...current, pincode: value }))}/>
                  </div>
                </section>

                <section className="rounded-xl border border-slate-200 p-4 sm:p-5">
                  <SectionHeading icon={<Truck size={16}/>} title="Shipping information"/>
                  <div className="grid gap-4 pt-4 sm:grid-cols-2 lg:grid-cols-3">
                    <ConversionField className="sm:col-span-2 lg:col-span-3" label="Shipping address" value={conversionData.deliveryAddress ?? ""} required multiline onChange={(value) => setConversionData((current) => ({ ...current, deliveryAddress: value }))}/>
                    <ConversionField label="Shipping city" value={conversionData.deliveryCity ?? ""} required onChange={(value) => setConversionData((current) => ({ ...current, deliveryCity: value }))}/>
                    <ConversionField label="Shipping state" value={conversionData.deliveryState ?? ""} required onChange={(value) => setConversionData((current) => ({ ...current, deliveryState: value }))}/>
                    <ConversionField label="Shipping postal code" value={conversionData.deliveryPincode ?? ""} required inputMode="numeric" onChange={(value) => setConversionData((current) => ({ ...current, deliveryPincode: value }))}/>
                  </div>
                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <ConversionField label="Shipping contact person" value={conversionData.deliveryContactName ?? ""} onChange={(value) => setConversionData((current) => ({ ...current, deliveryContactName: value }))} hint="Optional"/>
                    <ConversionField label="Shipping contact phone" value={conversionData.deliveryContactPhone ?? ""} type="tel" onChange={(value) => setConversionData((current) => ({ ...current, deliveryContactPhone: value }))} hint="Optional"/>
                  </div>
                </section>

                <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <SectionHeading icon={<ShieldCheck size={16}/>} title="Verification checklist"/>
                    <span className="text-xs font-medium text-slate-500">{verifiedChecklistCount} of {conversionChecklist.length} verified</span>
                  </div>
                  <div className="mt-3 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white px-3">
                    {conversionChecklist.map((item) => <ConversionVerificationRow key={item.type} label={item.label} status={item.status}/>) }
                  </div>
                </section>
                {conversionError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-800">{conversionError}</p>}
              </div>
            </div>

            <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-slate-200 bg-white px-4 py-3 sm:px-6">
              <button type="button" disabled={conversionBusy} onClick={() => { setConversionOpen(false); setConversionError(""); }} className="inline-flex h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 disabled:opacity-50">Cancel</button>
              <button type="submit" disabled={conversionBusy} className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#9D174D] px-4 text-sm font-semibold text-white transition hover:bg-[#83133f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-slate-400">{conversionBusy ? <><LoaderCircle size={16} className="animate-spin"/>Converting…</> : <><UserRoundCheck size={16}/>Confirm conversion</>}</button>
            </footer>
          </form>
        </div>
      )}

      <div id="lead-details-panel" role="tabpanel" aria-labelledby={`lead-tab-${activeTab}`} className={`grid min-w-0 gap-4 ${activeTab === "overview" ? "xl:grid-cols-3" : "xl:grid-cols-2"}`}><DetailSection title="Business information" icon={<Building2 size={16} />} tab="overview" activeTab={activeTab} className="xl:col-span-2" actions={<button type="button" title={editProfile ? "Close identity editor" : "Edit business and contact identity"} aria-label={editProfile ? "Close identity editor" : "Edit business and contact identity"} onClick={() => setEditProfile((value) => !value)} className="grid size-9 place-items-center rounded-lg border border-slate-200 text-slate-600 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"><Pencil size={15} /></button>}>
        <dl className="grid gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
          <Value label="Business name" value={lead.businessName} />
          <Value label="Business type" value={labelFor(lead.businessType)} />
          <Value label="GSTIN" value={lead.gstin} />
          <Value
            label="Website"
            value={
            safeExternalHref(lead.website) ? (
                <a
                  href={safeExternalHref(lead.website) ?? undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 break-all text-[#9D174D] underline"
                >
                  <Globe2 size={12} />{lead.website}<ExternalLink size={12} />
                </a>
              ) : lead.website
            }
          />
          <Value
            label="Social media"
            value={
            safeExternalHref(lead.socialMediaUrl) ? (
                <a
                  href={safeExternalHref(lead.socialMediaUrl) ?? undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 break-all text-[#9D174D] underline"
                >
                  {lead.socialMediaUrl}<ExternalLink size={12} />
                </a>
              ) : lead.socialMediaUrl
            }
          />
        </dl>
        {editProfile && (
          <form
            className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3"
            onSubmit={async (e) => {
              e.preventDefault();
              const fd = new FormData(e.currentTarget);
              const data = Object.fromEntries(fd.entries());
              try {
                const result = await api.patch(
                  `/api/admin/leads/${lead.id}`,
                  data,
                );
                await reloadLeadAndDuplicates();
                setEditProfile(false);
                toast.success(
                  `Details updated. ${result.data.data.newPossibleMatches} possible match(es) detected.`,
                );
              } catch {
                toast.error("Details could not be updated.");
              }
            }}
          >
            {(
              [
                ["businessName", "Business name", lead.businessName],
                ["buyerName", "Buyer name", lead.buyerName],
                ["mobile", "Mobile", lead.mobile],
                [
                  "whatsappNumber",
                  "WhatsApp number",
                  lead.whatsappNumber ?? "",
                ],
                ["email", "Email", lead.email],
                ["gstin", "GSTIN", lead.gstin ?? ""],
                ["businessAddress", "Billing address", lead.businessAddress ?? ""],
                ["deliveryAddress", "Shipping address", lead.deliveryAddress ?? ""],
                ["deliveryCity", "Shipping city", lead.deliveryCity ?? ""],
                ["deliveryState", "Shipping state", lead.deliveryState ?? ""],
                ["deliveryPincode", "Shipping postal code", lead.deliveryPincode ?? ""],
                ["deliveryContactName", "Shipping contact", lead.deliveryContactName ?? ""],
                ["deliveryContactPhone", "Shipping phone", lead.deliveryContactPhone ?? ""],
                ["city", "City", lead.city],
                ["state", "State", lead.state],
                ["website", "Website", lead.website ?? ""],
                [
                  "socialMediaUrl",
                  "Social media URL",
                  lead.socialMediaUrl ?? "",
                ],
              ] as const
            ).map(([name, label, value]) => (
              <label key={name} className="text-[10px] text-slate-500">
                {label}
                <input
                  name={name}
                  required={["businessAddress", "deliveryAddress", "deliveryCity", "deliveryState", "deliveryPincode"].includes(name)}
                  defaultValue={value}
                  className="mt-1 h-9 w-full rounded border px-2 text-xs text-slate-800"
                />
              </label>
            ))}
            <div className="flex items-end">
              <button className="rounded bg-[#9D174D] px-4 py-2 text-xs text-white">
                Save and check for duplicates
              </button>
            </div>
          </form>
        )}
      </DetailSection>

      <DetailSection title="Contact information" icon={<UserRound size={16} />} tab="overview" activeTab={activeTab}>
        <dl className="grid gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
          <Value label="Buyer name" value={lead.buyerName} />
          <Value
            label="Mobile"
            value={
              <a href={`tel:${lead.mobile}`} className="inline-flex items-center gap-1.5 text-[#9D174D]">
                <Phone size={13} />{lead.mobile}
              </a>
            }
          />
          <Value
            label="WhatsApp number"
            value={
              lead.whatsappNumber ? (
                <a
                  href={`tel:${lead.whatsappNumber}`}
                  className="inline-flex items-center gap-1.5 text-[#9D174D]"
                >
                  <Phone size={13} />{lead.whatsappNumber}
                </a>
              ) : null
            }
          />
          <Value
            label="Email"
            value={
                <a href={`mailto:${lead.email}`} className="inline-flex items-center gap-1.5 break-all text-[#9D174D]">
                  <Mail size={13} />{lead.email}
              </a>
            }
          />
          <Value
            label="Preferred contact"
            value={labelFor(lead.preferredContactMethod)}
          />
        </dl>
      </DetailSection>

      <DetailSection title="Business address" icon={<MapPin size={16} />} tab="overview" activeTab={activeTab}>
        <dl className="grid gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
          <Value label="City" value={lead.city} />
          <Value label="State" value={lead.state} />
          <Value label="PIN code" value={lead.pincode} />
          <Value label="Country" value={lead.country} />
          <div className="sm:col-span-2">
            <Value label="Business address" value={lead.businessAddress} />
          </div>
        </dl>
      </DetailSection>

      <DetailSection title="Product interest" icon={<Package size={16} />} tab="products" activeTab={activeTab} className="xl:col-span-2">
        <div className="mb-4 flex flex-wrap gap-x-8 gap-y-2 text-xs">
          <p className="text-slate-500">
            Interested products:{" "}
            <strong className="text-slate-800">
              {lead.leadProducts.length}
            </strong>
          </p>
          <p className="text-slate-500">
            Total requested quantity:{" "}
            <strong className="text-slate-800">
              {totalQuantity.toLocaleString("en-IN")}
            </strong>
          </p>
        </div>
        {lead.leadProducts.length ? (
          <div className="space-y-3">
            {lead.leadProducts.map((item) => {
              const image = item.product?.images[0];
              return (
                <div
                  key={item.id}
                  className="flex items-center gap-4 rounded-md border border-slate-100 p-3"
                >
                  <ProductInterestImage
                    src={image?.imageUrl}
                    alt={image?.altText ?? item.productNameSnapshot}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-slate-800">
                      {item.productNameSnapshot}
                    </p>
                    <p className="mt-1 text-[10px] uppercase tracking-wider text-slate-400">
                      SKU {item.skuSnapshot}
                    </p>
                    {!item.product && (
                      <p className="mt-1 text-[10px] text-amber-700">
                        Product has since been removed; submitted details are
                        preserved.
                      </p>
                    )}
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] uppercase text-slate-400">
                      Requested
                    </p>
                    <p className="mt-1 text-sm font-semibold text-slate-800">
                      {item.requestedQuantity.toLocaleString("en-IN")}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="rounded-md bg-slate-50 px-4 py-5 text-sm text-slate-500">
            General enquiry. No products were selected.
          </p>
        )}
      </DetailSection>

      <DetailSection title="Possible Duplicate Leads" icon={<CircleAlert size={16} />} tab="overview" activeTab={activeTab}>
        {duplicateLoading ? (
          <div aria-label="Loading duplicate matches" className="space-y-2"><div className="h-16 animate-pulse rounded-lg bg-slate-100" /><div className="h-16 animate-pulse rounded-lg bg-slate-100" /></div>
        ) : duplicateError ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><span>{duplicateError}</span><button type="button" onClick={() => void retryDuplicates()} className="rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300">Try again</button></div>
        ) : duplicateMatches.length === 0 && !restrictedDuplicates ? (
          <div className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3"><span className="grid size-8 shrink-0 place-items-center rounded-full bg-white text-slate-500"><CheckCircle2 size={15} /></span><p className="pt-1 text-sm text-slate-600">No possible duplicate matches were returned by the current duplicate check.</p></div>
        ) : (
          <div className="space-y-3">
            {restrictedDuplicates && (
              <p className="rounded bg-amber-50 p-3 text-xs text-amber-800">
                A possible duplicate warning exists, but its lead is outside
                your assigned workspace. Ask a Super Admin to review it.
              </p>
            )}
            {duplicateMatches.map((match) => (
              <article key={match.id} className="rounded border p-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-[#9D174D]">
                      <Link
                        href={`${basePath}/${match.candidate.id}`}
                        className="underline"
                      >
                        {match.candidate.referenceNumber} ·{" "}
                        {match.candidate.businessName}
                      </Link>
                    </p>
                    <p className="mt-1 text-xs text-slate-600">
                      {match.candidate.buyerName} · {match.candidate.mobile} ·{" "}
                      {match.candidate.email}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      GSTIN: {match.candidate.gstin || "Not provided"} ·{" "}
                      {labelFor(match.candidate.stage)} · Created{" "}
                      {dateLabel(match.candidate.createdAt)} ·{" "}
                      {match.candidate.assignedTo
                        ? `${match.candidate.assignedTo.firstName} ${match.candidate.assignedTo.lastName}`
                        : "Unassigned"}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <span className="rounded-full bg-amber-100 px-2 py-1 text-[10px]">
                      {labelFor(match.confidence)} confidence
                    </span>
                    <span className="rounded-full bg-slate-100 px-2 py-1 text-[10px]">
                      {labelFor(match.status)}
                    </span>
                  </div>
                </div>
                <p className="mt-2 text-xs text-slate-500">
                  Matched by: {match.reasons.map(labelFor).join(", ")}
                  {match.reviewNote
                    ? ` · Review note: ${match.reviewNote}`
                    : ""}
                </p>
                {isSuperAdmin && match.status === "PENDING" && (
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        const note = await prompt({ title: "Confirm duplicate", description: "Optional review note.", multiline: true }) ?? "";
                        try {
                          await api.patch(
                            `/api/admin/leads/${id}/duplicates/${match.id}`,
                            { status: "CONFIRMED_DUPLICATE", note },
                          );
                          await reloadLeadAndDuplicates();
                          toast.success("Duplicate confirmed.");
                        } catch {
                          toast.error("Could not confirm this duplicate.");
                        }
                      }}
                      className="rounded bg-[#9D174D] px-3 py-2 text-xs text-white"
                    >
                      Confirm duplicate
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const note = await prompt({ title: "Dismiss duplicate match", description: "Optional dismissal note.", multiline: true }) ?? "";
                        try {
                          await api.patch(
                            `/api/admin/leads/${id}/duplicates/${match.id}`,
                            { status: "DISMISSED", note },
                          );
                          await reloadLeadAndDuplicates();
                          toast.success("Match dismissed.");
                        } catch {
                          toast.error("Could not dismiss this match.");
                        }
                      }}
                      className="rounded border px-3 py-2 text-xs"
                    >
                      Dismiss false positive
                    </button>
                  </div>
                )}
                {isSuperAdmin && match.status === "CONFIRMED_DUPLICATE" && (
                  <button
                    type="button"
                    onClick={() =>
                      void beginMerge(match.id, match.candidate.id)
                    }
                    className="mt-3 rounded border border-rose-300 px-3 py-2 text-xs text-rose-800"
                  >
                    Compare and merge…
                  </button>
                )}
              </article>
            ))}
          </div>
        )}
        {mergeOtherLead && (
          <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4">
            <div className="max-h-[90vh] w-full max-w-4xl overflow-auto rounded-lg bg-white p-5 shadow-xl">
              <h3 className="font-serif text-xl">Compare before merging</h3>
              <p className="mt-1 text-xs text-slate-600">
                The primary record and its reference number survive. The
                secondary lead is retained as a merged record with its original
                snapshot.
              </p>
              <label className="mt-4 block text-xs">
                Primary lead
                <select
                  value={mergePrimaryId}
                  onChange={(e) => setMergePrimaryId(e.target.value)}
                  className="ml-2 rounded border bg-white p-2"
                >
                  <option value={id}>
                    {lead.referenceNumber} · {lead.businessName}
                  </option>
                  <option value={mergeOtherLead.id}>
                    {mergeOtherLead.referenceNumber} ·{" "}
                    {mergeOtherLead.businessName}
                  </option>
                </select>
              </label>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[620px] text-left text-xs">
                  <thead>
                    <tr>
                      <th className="p-2">Field</th>
                      <th className="p-2">
                        {mergePrimaryId === id
                          ? lead.referenceNumber
                          : mergeOtherLead.referenceNumber}{" "}
                        · Primary
                      </th>
                      <th className="p-2">
                        {mergePrimaryId === id
                          ? mergeOtherLead.referenceNumber
                          : lead.referenceNumber}{" "}
                        · Secondary
                      </th>
                      <th className="p-2">Keep</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(
                      [
                        "businessName",
                        "businessType",
                        "gstin",
                        "website",
                        "socialMediaUrl",
                        "buyerName",
                        "mobile",
                        "whatsappNumber",
                        "email",
                        "preferredContactMethod",
                        "city",
                        "state",
                        "pincode",
                        "country",
                        "businessAddress",
                        "deliveryAddress",
                        "deliveryCity",
                        "deliveryState",
                        "deliveryPincode",
                        "deliveryContactName",
                        "deliveryContactPhone",
                        "notes",
                        "estimatedTotalQuantity",
                        "estimatedOrderValue",
                        "preferredPaymentMode",
                      ] as const
                    ).map((field) => {
                      const current = (
                        lead as unknown as Record<string, unknown>
                      )[field];
                      const other = (
                        mergeOtherLead as unknown as Record<string, unknown>
                      )[field];
                      const primary = mergePrimaryId === id ? current : other;
                      const secondary = mergePrimaryId === id ? other : current;
                      const differs =
                        JSON.stringify(primary ?? null) !==
                          JSON.stringify(secondary ?? null) &&
                        primary !== null &&
                        primary !== undefined &&
                        primary !== "" &&
                        secondary !== null &&
                        secondary !== undefined &&
                        secondary !== "";
                      return (
                        <tr key={field} className="border-t">
                          <td className="p-2 font-medium">{labelFor(field)}</td>
                          <td className="max-w-64 break-words p-2">
                            {String(primary ?? "—")}
                          </td>
                          <td className="max-w-64 break-words p-2">
                            {String(secondary ?? "—")}
                          </td>
                          <td className="p-2">
                            {differs ? (
                              <select
                                value={mergeChoices[field] ?? "PRIMARY"}
                                onChange={(e) =>
                                  setMergeChoices({
                                    ...mergeChoices,
                                    [field]: e.target.value as
                                      | "PRIMARY"
                                      | "SECONDARY",
                                  })
                                }
                                className="rounded border bg-white p-1"
                              >
                                <option value="PRIMARY">Primary</option>
                                <option value="SECONDARY">Secondary</option>
                              </select>
                            ) : (
                              "Primary / fill empty"
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {(mergePrimaryId === id
                ? lead.assignedToId
                : mergeOtherLead.assignedToId) !==
                (mergePrimaryId === id
                  ? mergeOtherLead.assignedToId
                  : lead.assignedToId) && (
                <label className="mt-4 block text-xs">
                  Surviving assignment
                  <select
                    value={mergeAssignedToId}
                    onChange={(e) => setMergeAssignedToId(e.target.value)}
                    className="ml-2 rounded border bg-white p-2"
                  >
                    <option value="">Choose explicitly…</option>
                    <option value="__UNASSIGNED__">Leave unassigned</option>
                    {executiveChoices.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.firstName} {u.lastName}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setMergeOtherLead(null);
                    setMergeMatch("");
                  }}
                  className="rounded border px-4 py-2 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => setMergeConfirmOpen(true)}
                  className="rounded bg-rose-800 px-4 py-2 text-xs text-white"
                >
                  Confirm merge
                </button>
              </div>
            </div>
          </div>
        )}
      </DetailSection>

      {!!lead.mergedLeads?.length && (
        <DetailSection title="Merged lead history" icon={<History size={16} />} tab="overview" activeTab={activeTab}>
          <div className="space-y-3">
            {lead.mergedLeads.map((merged) => (
              <article key={merged.id} className="rounded border p-3 text-xs">
                <p className="font-semibold">
                  {merged.referenceNumber} · merged{" "}
                  {merged.mergedAt
                    ? dateLabel(merged.mergedAt)
                    : "date unavailable"}
                </p>
                <p className="mt-1 text-slate-600">
                  The original lead record and its values are retained here for
                  audit. Documents, activities, follow-ups, assignment records,
                  product interests, tags and lost cycles are available through
                  the surviving lead.
                </p>
                <details className="mt-2">
                  <summary className="cursor-pointer text-[#9D174D]">
                    View preserved original values
                  </summary>
                  <pre className="mt-2 max-h-64 overflow-auto rounded bg-slate-50 p-3 text-[10px]">
                    {JSON.stringify(merged.mergeSnapshot, null, 2)}
                  </pre>
                </details>
              </article>
            ))}
          </div>
        </DetailSection>
      )}

      <DetailSection title="Order intent" icon={<Package size={16} />} tab="products" activeTab={activeTab}>
        <dl className="grid gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
          <Value
            label="Estimated total quantity"
            value={lead.estimatedTotalQuantity?.toLocaleString("en-IN")}
          />
          <Value label="Estimated order value" value={estimatedValue} />
          <Value
            label="Preferred payment mode"
            value={
              lead.preferredPaymentMode
                ? labelFor(lead.preferredPaymentMode)
                : null
            }
          />
          <div className="sm:col-span-2">
            <Value label="Delivery address" value={lead.deliveryAddress} />
          </div>
          <div className="sm:col-span-2">
            <Value label="Additional notes" value={lead.notes} />
          </div>
        </dl>
      </DetailSection>

      <DetailSection title="Submission details" icon={<FileText size={16} />} tab="overview" activeTab={activeTab}>
        <dl className="grid gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
          <Value label="Lead reference" value={lead.referenceNumber} />
          <Value label="Source" value={labelFor(lead.source)} />
          <Value label="Current stage" value={labelFor(lead.stage)} />
          <Value label="Priority" value={labelFor(lead.priority)} />
          <Value label="Submitted" value={dateLabel(lead.createdAt)} />
          <Value
            label="Privacy and contact consent"
            value={
              lead.consentToPrivacyPolicy && lead.consentToContact
                ? "Accepted"
                : "Not accepted"
            }
          />
          <Value
            label="Information accuracy confirmed"
            value={
              lead.informationAccuracyConfirmed ? "Confirmed" : "Not confirmed"
            }
          />
          <Value
            label="Consent timestamp"
            value={dateLabel(lead.consentedAt)}
          />
        </dl>
      </DetailSection>

      <DetailSection title="Lead tags and priority" icon={<Tag size={16} />} tab="overview" activeTab={activeTab}>
        <div className="flex flex-wrap items-center gap-2">
          {lead.leadTags?.map(({ tag }) => (
            <span
              key={tag.id}
              className="inline-flex items-center gap-2 rounded-full bg-slate-100 px-3 py-1 text-xs"
            >
              {tag.name}
              <button
                type="button"
                aria-label={`Remove ${tag.name}`}
                onClick={async () => {
                  try {
                    await api.patch(`/api/admin/leads/${lead.id}/tags`, {
                      remove: [tag.name],
                    });
                    const result = await getAdminLead(lead.id);
                    setLead(result);
                    toast.success("Tag removed.");
                  } catch {
                    toast.error("Tag could not be removed.");
                  }
                }}
                className="font-bold text-slate-500"
              >
                <X size={12} />
              </button>
            </span>
          ))}
          {!lead.leadTags?.length && (
            <span className="text-xs text-slate-500">No tags</span>
          )}
        </div>
        <form
          className="mt-3 flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api.patch(`/api/admin/leads/${lead.id}/tags`, {
                add: [tagInput],
              });
              setLead(await getAdminLead(lead.id));
              setTagInput("");
              toast.success("Tag added.");
            } catch {
              toast.error("Tag could not be added.");
            }
          }}
        >
            <input
            aria-label="New lead tag"
            value={tagInput}
            onChange={(e) => setTagInput(e.target.value)}
            maxLength={64}
            placeholder="Add a tag"
            className="min-h-10 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-[#9D174D] focus:outline-none focus:ring-2 focus:ring-rose-100"
          />
          <button className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"><Plus size={14} />Add tag</button>
        </form>
        {isSuperAdmin && (
          <label className="mt-4 flex items-center gap-2 text-xs">
            Priority
            <select
              value={lead.priority}
              onChange={async (e) => {
                try {
                  await api.patch(`/api/admin/leads/${lead.id}/priority`, {
                    priority: e.target.value,
                  });
                  await refreshLeadActivity();
                  setLead((current) => current ? {
                    ...current,
                    priority: e.target.value as LeadDetail["priority"],
                  } : current);
                  toast.success("Priority updated.");
                } catch {
                  toast.error("Priority update failed.");
                }
              }}
              aria-label="Lead priority"
              className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-[#9D174D] focus:outline-none focus:ring-2 focus:ring-rose-100"
            >
              {["LOW", "MEDIUM", "HIGH", "URGENT"].map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
        )}
      </DetailSection>

      <DetailSection title="Uploaded Documents" icon={<FileText size={16} />} tab="verification" activeTab={activeTab} className="xl:col-span-2">
        {!lead.documents?.length ? (
          <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-5 text-sm text-slate-500"><FileText size={18} />No lead documents have been uploaded.</div>
        ) : (
          <div className="space-y-3">
            {lead.documents.map((doc) => {
              const review = lead.verificationChecks?.find((check) => check.checkType === "GST_CERTIFICATE");
              return (
                <article key={doc.id} className="flex flex-col gap-3 rounded-lg border border-slate-200 p-3.5 text-xs sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-rose-50 text-[#9D174D]"><FileText size={17} /></span>
                    <div className="min-w-0">
                      <p className="break-words font-semibold text-slate-800">{labelFor(doc.documentType)}</p>
                      <p className="mt-1 break-all text-slate-600">{doc.originalFileName}</p>
                      <p className="mt-1 text-slate-500">Uploaded {dateLabel(doc.uploadedAt)} · {(doc.fileSize / 1024).toLocaleString("en-IN", { maximumFractionDigits: 0 })} KB</p>
                      <div className="mt-2 flex flex-wrap items-center gap-2"><span className="text-slate-500">Security scan</span><StatusBadge status={doc.scanStatus} /><span className="ml-1 text-slate-500">Human review</span><StatusBadge status={review?.status ?? null} /></div>
                      {review && <p className="mt-2 text-slate-500">Reviewed by {[review.updatedBy?.firstName, review.updatedBy?.lastName].filter(Boolean).join(" ") || "Reviewer unavailable"} · {dateLabel(review.updatedAt)}{review.remarks ? ` · ${review.remarks}` : ""}</p>}
                    </div>
                  </div>
                  <a title="View or download document" aria-label={`View or download ${doc.originalFileName}`} className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-[#9D174D] transition hover:bg-rose-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300" href={`/api/admin/leads/${lead.id}/documents/${doc.id}`}><ExternalLink size={14} />View / Download</a>
                </article>
              );
            })}
          </div>
        )}
      </DetailSection>
      <DetailSection title="Business verification" icon={<ShieldCheck size={16} />} tab="verification" activeTab={activeTab}>
        <div className="mb-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg bg-slate-50 p-3"><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Buyer decision</p><div className="mt-2"><StatusBadge status={lead.buyerApprovalStatus ?? null} /></div>{lead.buyerApprovalReason && <p className="mt-2 text-xs text-slate-600">{lead.buyerApprovalReason}</p>}</div>
          <div className="rounded-lg bg-slate-50 p-3"><div className="flex items-center justify-between gap-2"><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Applicable checklist</p><span className="text-xs font-semibold tabular-nums text-slate-700">{verifiedChecks} / {applicableChecks.length} verified</span></div><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200"><span className="block h-full rounded-full bg-emerald-600 transition-[width] duration-200 motion-reduce:transition-none" style={{ width: `${applicableChecks.length ? (verifiedChecks / applicableChecks.length) * 100 : 0}%` }} /></div><p className="mt-2 text-[11px] text-slate-500">Checklist progress does not determine buyer approval.</p></div>
        </div>
        <p className="mb-3 text-sm">GSTIN: <strong>{lead.gstin || "Not provided"}</strong></p>
        <div className="space-y-2">
          {verificationTypes.map((type) => {
            const check = lead.verificationChecks?.find(
              (c) => c.checkType === type,
            );
            return (
              <div
                key={type}
                className="flex flex-wrap items-center gap-2 rounded border p-2 text-xs"
              >
                <span className="min-w-40">{labelFor(type)}</span>
                <select
                  defaultValue={check?.status ?? "PENDING"}
                  onChange={async (e) => {
                    try {
                      await api.patch(
                        `/api/admin/leads/${lead.id}/verification`,
                        {
                          checkType: type,
                          status: e.target.value,
                          remarks: check?.remarks ?? "",
                        },
                      );
                      await refreshLeadActivity();
                      toast.success("Verification updated.");
                    } catch {
                      toast.error("Verification update failed.");
                    }
                  }}
                  className="rounded border p-2 bg-white"
                >
                  {[
                    "PENDING",
                    "VERIFIED",
                    "NEEDS_MORE_INFORMATION",
                    "NOT_APPLICABLE",
                  ].map((s) => (
                    <option key={s} value={s}>
                      {labelFor(s)}
                    </option>
                  ))}
                </select>
                <span className="text-slate-500">
                  {check
                    ? `By ${check.updatedBy.firstName} ${check.updatedBy.lastName} · ${dateLabel(check.updatedAt)}`
                    : "Not reviewed"}
                </span>
                {check?.remarks && <span>{check.remarks}</span>}
              </div>
            );
          })}
        </div>
        {isSuperAdmin && (
          <div className="mt-4 flex flex-wrap gap-2">
            <select
              id="buyer-decision"
              disabled={buyerApprovalBusy}
              className="rounded border p-2 text-xs bg-white"
            >
              <option value="APPROVED">Approve buyer</option>
              <option value="MORE_INFORMATION_REQUESTED">
                Request more information
              </option>
              <option value="REJECTED">Reject buyer</option>
            </select>
            <input
              id="buyer-reason"
              placeholder="Decision note (rejection reason required)"
              disabled={buyerApprovalBusy}
              className="min-w-64 flex-1 rounded border p-2 text-xs bg-white"
            />
            <button
              type="button"
              onClick={() => void saveBuyerDecision()}
              disabled={buyerApprovalBusy}
              className="rounded bg-[#9D174D] px-3 py-2 text-xs text-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              {buyerApprovalBusy ? "Saving…" : "Save buyer decision"}
            </button>
          </div>
        )}
      </DetailSection>

      <DetailSection title="Lead stage and follow-ups" icon={<CalendarClock size={16} />} tab="followups" activeTab={activeTab} className="xl:col-span-2">
        <div className="flex flex-wrap gap-2">
          {lead.stage !== "LOST" && lead.stage !== "CONVERTED" && (
            <select
              value={lead.stage}
              onChange={async (e) => {
                const requestedStage = e.currentTarget.value as LeadDetail["stage"];
                if (requestedStage === "LOST") {
                  setLostReason("");
                  setLostNotes("");
                  setCompetitorName("");
                  setPriceObjection("");
                  setReactivationDueAt("");
                  setLostDialog(true);
                  return;
                }
                try {
                  const response = await api.patch(`/api/admin/leads/${lead.id}/stage`, {
                    stage: requestedStage,
                  });
                  const confirmedStage = response.data.data.stage as LeadDetail["stage"];
                  setLead((current) => current ? { ...current, stage: confirmedStage } : current);
                  await refreshLeadActivity();
                  toast.success("Lead stage updated.");
                } catch {
                  toast.error("Stage update failed or is not permitted.");
                }
              }}
              aria-label="Change lead stage"
              className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-[#9D174D] focus:outline-none focus:ring-2 focus:ring-rose-100"
            >
              {[
                "NEW",
                "ASSIGNED",
                "CONTACT_ATTEMPTED",
                "CONTACTED",
                "VERIFICATION_PENDING",
                "QUALIFIED",
                ...(lead.stage === "QUOTATION_ORDER_DISCUSSION" ? ["QUOTATION_ORDER_DISCUSSION"] : []),
                "LOST",
                "ON_HOLD",
              ].map((s) => (
                <option key={s} value={s}>{s === "QUOTATION_ORDER_DISCUSSION" ? "Legacy sales discussion" : labelFor(s)}</option>
              ))}
            </select>
          )}
          {lead.stage === "CONVERTED" && <div className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800"><CheckCircle2 size={15} />Converted lead · stage changes are not available after conversion.</div>}
          {lead.stage !== "LOST" && lead.stage !== "CONVERTED" && (
            <button
              type="button"
              onClick={() => {
                setLostReason("");
                setLostDialog(true);
              }}
              className="rounded border border-rose-300 px-3 py-2 text-xs text-rose-800"
            >
              Mark as lost…
            </button>
          )}
          <span className="inline-flex items-center gap-1.5 self-center rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">
            <Clock3 size={13} />
            Last contact:{" "}
            {lead.lastContactAt
              ? dateLabel(lead.lastContactAt)
              : "Not recorded"}
          </span>
        </div>
        {lead.stage === "LOST" && (
          <div className="mt-3 rounded border border-amber-200 bg-amber-50 p-4">
            <h3 className="font-medium text-amber-900">Reactivate this lead</h3>
            <p className="mt-1 text-xs text-amber-800">
              Reopens this same lead and retains its loss history and reference.
            </p>
            <form
              className="mt-3 grid gap-2 sm:grid-cols-2"
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await api.post(`/api/admin/leads/${lead.id}/reactivate`, {
                    stage: reactivationStage,
                    note: reactivationNote,
                    ...(reactivationFollowUpAt
                      ? {
                          followUpDueAt: new Date(
                            reactivationFollowUpAt,
                          ).toISOString(),
                          followUpNote: reactivationFollowUpNote,
                        }
                      : {}),
                  });
                  setLead(await getAdminLead(lead.id));
                  setReactivationNote("");
                  toast.success("Lead reactivated.");
                } catch (error) {
                  toast.error(
                    apiErrorMessage(error, "Lead could not be reactivated."),
                  );
                }
              }}
            >
              <select
                value={reactivationStage}
                onChange={(e) => setReactivationStage(e.target.value)}
                className="rounded border bg-white p-2 text-xs"
              >
                {[
                  "CONTACT_ATTEMPTED",
                  "CONTACTED",
                  "VERIFICATION_PENDING",
                  "QUALIFIED",
                  "ON_HOLD",
                ].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
              <input
                required
                value={reactivationNote}
                onChange={(e) => setReactivationNote(e.target.value)}
                placeholder="Required reason for reactivation"
                className="rounded border bg-white p-2 text-xs"
              />
              <label className="text-[10px] text-slate-600">
                Optional follow-up
                <input
                  type="datetime-local"
                  value={reactivationFollowUpAt}
                  onChange={(e) => setReactivationFollowUpAt(e.target.value)}
                  className="mt-1 block rounded border bg-white p-2 text-xs"
                />
              </label>
              {reactivationFollowUpAt && (
                <input
                  required
                  value={reactivationFollowUpNote}
                  onChange={(e) => setReactivationFollowUpNote(e.target.value)}
                  placeholder="Follow-up note"
                  className="self-end rounded border bg-white p-2 text-xs"
                />
              )}
              <div>
                <button className="rounded bg-[#9D174D] px-4 py-2 text-xs text-white">
                  Confirm reactivation
                </button>
              </div>
            </form>
          </div>
        )}
        {lead.lostHistory?.length ? (
          <div className="mt-4 space-y-2">
            <h3 className="text-xs font-semibold">
              Lost and reactivation history
            </h3>
            {lead.lostHistory.map((cycle) => (
              <div key={cycle.id} className="rounded border p-3 text-xs">
                <p className="font-medium">
                  {labelFor(cycle.reason)} · {dateLabel(cycle.lostAt)}
                </p>
                {cycle.notes && (
                  <p className="mt-1 text-slate-600">{cycle.notes}</p>
                )}
                {cycle.competitorName && (
                  <p className="mt-1">Competitor: {cycle.competitorName}</p>
                )}
                {cycle.priceObjection && (
                  <p className="mt-1">
                    Price objection: {cycle.priceObjection}
                  </p>
                )}
                {cycle.reactivationDueAt && (
                  <p className="mt-1">
                    Review date: {dateLabel(cycle.reactivationDueAt)}
                  </p>
                )}
                {cycle.reactivatedAt && (
                  <p className="mt-1 text-emerald-700">
                    Reactivated {dateLabel(cycle.reactivatedAt)} into{" "}
                    {labelFor(cycle.reactivationStage ?? "")}:{" "}
                    {cycle.reactivationNote}
                  </p>
                )}
              </div>
            ))}
          </div>
        ) : null}
        {lostDialog && (
          <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4">
            <form
              className="max-h-[90vh] w-full max-w-xl space-y-3 overflow-auto rounded-lg bg-white p-5"
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await api.patch(`/api/admin/leads/${lead.id}/stage`, {
                    stage: "LOST",
                    lostReason,
                    lostNotes,
                    competitorName,
                    priceObjection,
                    ...(reactivationDueAt
                      ? {
                          reactivationDueAt: new Date(
                            reactivationDueAt,
                          ).toISOString(),
                        }
                      : {}),
                  });
                  setLead(await getAdminLead(lead.id));
                  setLostReason("");
                  setLostDialog(false);
                  toast.success(
                    "Lead marked as lost with its reason recorded.",
                  );
                } catch (error) {
                  toast.error(
                    apiErrorMessage(error, "Lead could not be marked lost."),
                  );
                }
              }}
            >
              <h3 className="font-serif text-xl">Mark lead as lost</h3>
              <p className="text-xs text-slate-500">
                The lead remains in the CRM and can be reactivated later.
              </p>
              <label className="block text-xs">
                Reason
                <select
                  required
                  value={lostReason}
                  onChange={(e) => setLostReason(e.target.value)}
                  className="mt-1 w-full rounded border bg-white p-2"
                >
                  {[
                    "",
                    "PRICE_TOO_HIGH",
                    "COMPETITOR_SELECTED",
                    "NO_RESPONSE",
                    "REQUIREMENT_CANCELLED",
                    "PAYMENT_ISSUE",
                    "PRODUCT_UNAVAILABLE",
                    "BUYER_NOT_INTERESTED",
                    "BUSINESS_NOT_VERIFIED",
                    "DUPLICATE_LEAD",
                    "OTHER",
                  ].map((x) => (
                    <option key={x} value={x}>
                      {x ? labelFor(x) : "Choose a reason"}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs">
                Notes
                {lostReason === "OTHER" && (
                  <span className="text-rose-700"> · Required for Other</span>
                )}
                <textarea
                  value={lostNotes}
                  onChange={(e) => setLostNotes(e.target.value)}
                  required={lostReason === "OTHER"}
                  maxLength={2000}
                  className="mt-1 w-full rounded border p-2"
                />
              </label>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="text-xs">
                  Competitor (optional)
                  <input
                    value={competitorName}
                    onChange={(e) => setCompetitorName(e.target.value)}
                    maxLength={160}
                    className="mt-1 w-full rounded border p-2"
                  />
                </label>
                <label className="text-xs">
                  Price objection (optional)
                  <input
                    value={priceObjection}
                    onChange={(e) => setPriceObjection(e.target.value)}
                    maxLength={500}
                    className="mt-1 w-full rounded border p-2"
                  />
                </label>
              </div>
              <label className="block text-xs">
                Reactivation review date (optional)
                <input
                  type="datetime-local"
                  value={reactivationDueAt}
                  onChange={(e) => setReactivationDueAt(e.target.value)}
                  className="mt-1 block rounded border p-2"
                />
              </label>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setLostDialog(false)}
                  className="rounded border px-4 py-2 text-xs"
                >
                  Cancel
                </button>
                <button
                  disabled={
                    !lostReason || (lostReason === "OTHER" && !lostNotes.trim())
                  }
                  className="rounded bg-rose-800 px-4 py-2 text-xs text-white disabled:opacity-40"
                >
                  Confirm LOST
                </button>
              </div>
            </form>
          </div>
        )}
        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 sm:p-4">
          <h3 className="text-sm font-semibold text-slate-800">Schedule a follow-up</h3>
          <form
          className="mt-3 grid gap-2 sm:grid-cols-[minmax(12rem,0.8fr)_minmax(12rem,1fr)_auto]"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api.post(`/api/admin/leads/${lead.id}/follow-ups`, {
                dueAt: followDate,
                note: followNote,
              });
              await refreshLeadActivity();
              toast.success("Follow-up scheduled.");
              setFollowNote("");
            } catch {
              toast.error("Follow-up could not be scheduled.");
            }
          }}
        >
          <label className="text-[11px] font-medium text-slate-600">Date and time<input
            type="datetime-local"
            required
            value={followDate}
            onChange={(e) => setFollowDate(e.target.value)}
            aria-label="Follow-up date and time"
            className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-[#9D174D] focus:outline-none focus:ring-2 focus:ring-rose-100"
          /></label>
          <label className="text-[11px] font-medium text-slate-600">Follow-up note<input
            required
            placeholder="Follow-up note"
            value={followNote}
            onChange={(e) => setFollowNote(e.target.value)}
            className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-[#9D174D] focus:outline-none focus:ring-2 focus:ring-rose-100"
          /></label>
          <button className="min-h-10 self-end rounded-lg bg-[#9D174D] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#861443] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 focus-visible:ring-offset-2">Schedule follow-up</button>
          </form>
        </div>
        <div className="mt-4 space-y-2">
          {lead.followUps?.length ? lead.followUps.map((item) => {
            const overdue = item.status === "PENDING" && new Date(item.dueAt).getTime() < Date.now();
            return <article
              key={item.id}
              className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3.5 sm:flex-row sm:items-start sm:justify-between"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2"><time className="text-xs font-semibold text-slate-800">{dateLabel(item.dueAt)}</time><StatusBadge status={overdue ? "OVERDUE" : item.status} /></div>
                <p className="mt-1 break-words text-sm text-slate-700">{item.note || "No note provided"}</p>
                {item.outcome && <p className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">Outcome: {item.outcome}</p>}
              </div>
              {item.status === "PENDING" && (
                <button
                  type="button"
                  onClick={async () => {
                    const outcome = await prompt({ title: "Complete follow-up", description: "Enter the outcome of this follow-up.", required: true, multiline: true });
                    if (!outcome) return;
                    try {
                      await api.patch(
                        `/api/admin/leads/${lead.id}/follow-ups/${item.id}`,
                        { status: "COMPLETED", outcome },
                      );
                      await refreshLeadActivity();
                      toast.success("Follow-up completed.");
                    } catch {
                      toast.error("Could not update follow-up.");
                    }
                  }}
                  className="shrink-0 rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"
                >
                  Complete
                </button>
              )}
            </article>;
          }) : <EmptyState icon={<CalendarClock size={18} />} title="No follow-ups scheduled" description="Schedule the next contact to keep the lead moving." />}
        </div>
      </DetailSection>

      <DetailSection title="Activity timeline" icon={<Activity size={16} />} tab="activity" activeTab={activeTab} className="xl:col-span-2">
        <form className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 sm:p-4" onSubmit={async (event) => {
          event.preventDefault();
          try {
            await api.post(`/api/admin/leads/${lead.id}/activities`, { activityType, description: activityText, contactMade });
            await refreshLeadActivity();
            toast.success("Activity recorded.");
            setActivityText("");
          } catch {
            toast.error("Activity could not be recorded.");
          }
        }}>
          <div className="grid gap-3 sm:grid-cols-[minmax(160px,.35fr)_minmax(0,1fr)]">
            <label className="block text-xs font-medium text-slate-600">Activity type<select value={activityType} onChange={(event) => setActivityType(event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-[#9D174D] focus:outline-none focus:ring-2 focus:ring-rose-100">{["PHONE_CALL", "WHATSAPP", "EMAIL", "MEETING", "NOTE"].map((value) => <option key={value} value={value}>{labelFor(value)}</option>)}</select></label>
            <label className="block text-xs font-medium text-slate-600">Activity note<textarea required placeholder="Describe the contact or update" value={activityText} onChange={(event) => setActivityText(event.target.value)} rows={2} className="mt-1 w-full resize-y rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#9D174D] focus:outline-none focus:ring-2 focus:ring-rose-100" /></label>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3"><label className="inline-flex min-h-9 items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={contactMade} onChange={(event) => setContactMade(event.target.checked)} />Contact made</label><button className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#9D174D] px-4 text-xs font-semibold text-white transition hover:bg-[#83133f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 focus-visible:ring-offset-2"><Plus size={14} />Add activity</button></div>
        </form>
        {lead.activities?.length ? <ol className="mt-5 space-y-0">{lead.activities.map((item, index) => <li key={item.id} className="relative grid grid-cols-[2.25rem_minmax(0,1fr)] gap-3 pb-5 last:pb-0"><div className="relative flex justify-center"><span className="z-10 grid size-9 place-items-center rounded-full bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-200"><ActivityGlyph type={item.activityType} /></span>{index < (lead.activities?.length ?? 0) - 1 && <span aria-hidden="true" className="absolute bottom-0 top-9 w-px bg-slate-200" />}</div><article className="min-w-0 rounded-lg border border-slate-200 bg-white p-3.5"><div className="flex flex-col gap-1.5 sm:flex-row sm:items-start sm:justify-between"><span className="w-fit rounded-full bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-600">{labelFor(item.activityType)}</span><time className="shrink-0 text-[11px] text-slate-500">{dateLabel(item.createdAt)}</time></div><p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-700">{item.description}</p>{item.outcome && <p className="mt-2 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">Outcome: {item.outcome}</p>}<p className="mt-2 text-[11px] text-slate-500">By {item.createdBy ? `${item.createdBy.firstName} ${item.createdBy.lastName}` : "System"}</p></article></li>)}</ol> : <EmptyState icon={<History size={18} />} title="No activity recorded" description="Lead communication and audit events will appear here." />}
      </DetailSection>
      </div>
    </div>
  );
}

function SummaryMetric({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return <article className="min-w-0 rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm sm:p-4"><div className="flex items-center gap-2"><span className="grid size-8 shrink-0 place-items-center rounded-lg bg-rose-50 text-[#9D174D]">{icon}</span><p className="text-[11px] font-medium text-slate-500">{label}</p></div><p className="mt-3 break-words text-sm font-semibold text-slate-900">{value}</p></article>;
}

function SectionHeading({ icon, title }: { icon: ReactNode; title: string }) {
  return <div className="flex items-center gap-2 border-b border-slate-100 pb-3"><span className="grid size-7 place-items-center rounded-md bg-rose-50 text-[#9D174D]">{icon}</span><h3 className="text-sm font-semibold text-slate-900">{title}</h3></div>;
}

function ConversionField({
  label,
  value,
  onChange,
  required = false,
  type = "text",
  multiline = false,
  inputMode,
  hint,
  className = "",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  type?: "text" | "email" | "tel";
  multiline?: boolean;
  inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"];
  hint?: string;
  className?: string;
}) {
  const fieldId = `conversion-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  const sharedClass = "mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#9D174D] focus:ring-2 focus:ring-rose-100";
  return <label htmlFor={fieldId} className={`block min-w-0 text-xs font-medium text-slate-700 ${className}`}>
    <span className="flex items-center gap-1.5">{label}{required && <span aria-label="required" className="text-rose-700">*</span>}{hint && <span className="font-normal text-slate-400">{hint}</span>}</span>
    {multiline
      ? <textarea id={fieldId} required={required} rows={2} value={value} onChange={(event) => onChange(event.target.value)} className={`${sharedClass} min-h-20 resize-y py-2.5`} />
      : <input id={fieldId} required={required} type={type} inputMode={inputMode} value={value} onChange={(event) => onChange(event.target.value)} className={`${sharedClass} h-10`} />}
  </label>;
}

function ConversionVerificationRow({ label, status }: { label: string; status: string }) {
  const verified = status === "VERIFIED" || status === "APPROVED";
  const failed = status === "REJECTED" || status === "FAILED";
  const pending = status === "PENDING" || status === "NEEDS_MORE_INFORMATION" || status === "MORE_INFORMATION_REQUESTED";
  const tone = verified ? "text-emerald-700" : failed ? "text-rose-700" : pending ? "text-amber-700" : "text-slate-500";
  const Icon = verified ? CircleCheck : failed ? CircleX : pending ? Clock3 : CircleAlert;
  return <div className="flex min-h-11 items-center justify-between gap-3 py-2 text-xs">
    <span className="flex min-w-0 items-center gap-2 text-slate-700"><Icon size={15} className={`shrink-0 ${tone}`}/><span>{label}</span></span>
    <span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-semibold ${verified ? "bg-emerald-50 text-emerald-700" : failed ? "bg-rose-50 text-rose-700" : pending ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-600"}`}>{status === "NOT_RECORDED" ? "Not recorded" : labelFor(status)}</span>
  </div>;
}

function StatusBadge({ status }: { status?: string | null }) {
  const value = status?.trim() ?? "";
  const tone = value === "QUALIFIED" || value === "CONVERTED" || value === "VERIFIED" || value === "APPROVED"
    ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
    : value === "LOST" || value === "REJECTED"
      ? "bg-rose-50 text-rose-700 ring-rose-200"
      : value === "HIGH" || value === "URGENT" || value === "VERIFICATION_PENDING" || value === "PENDING"
        ? "bg-amber-50 text-amber-800 ring-amber-200"
        : "bg-slate-100 text-slate-700 ring-slate-200";
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold ring-1 ring-inset ${tone}`}>{labelFor(value || null)}</span>;
}

function ProductInterestImage({ src, alt }: { src?: string | null; alt: string }) {
  const [failed, setFailed] = useState(false);
  const safeSrc = safeExternalHref(src);
  if (!safeSrc || failed) {
    return <span aria-hidden="true" className="grid size-14 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-400"><Package size={18} /></span>;
  }
  return <img src={safeSrc} alt={alt} loading="lazy" onError={() => setFailed(true)} className="size-14 shrink-0 rounded-lg bg-slate-100 object-cover" />;
}

function LeadDetailsSkeleton() {
  return <div aria-label="Loading lead details" className="mx-auto w-full max-w-[1500px] animate-pulse space-y-4 motion-reduce:animate-none"><div className="h-32 rounded-xl bg-slate-100" /><div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{Array.from({ length: 4 }, (_, index) => <div key={index} className="h-24 rounded-xl bg-slate-100" />)}</div><div className="h-24 rounded-xl bg-slate-100" /><div className="h-12 rounded-xl bg-slate-100" /><div className="grid gap-4 xl:grid-cols-3"><div className="h-64 rounded-xl bg-slate-100 xl:col-span-2" /><div className="h-64 rounded-xl bg-slate-100" /><div className="h-44 rounded-xl bg-slate-100" /></div></div>;
}

function ActivityGlyph({ type }: { type?: string | null }) {
  const value = type ?? "";
  if (value.includes("PHONE") || value.includes("CALL")) return <Phone size={16} />;
  if (value.includes("EMAIL")) return <Mail size={16} />;
  if (value.includes("FOLLOW")) return <CalendarClock size={16} />;
  if (value.includes("ASSIGN")) return <UserRound size={16} />;
  if (value.includes("STAGE") || value.includes("CONVERT")) return <Flag size={16} />;
  if (value.includes("VERIFY")) return <ShieldCheck size={16} />;
  if (value.includes("WHATSAPP")) return <Phone size={16} />;
  return <Activity size={16} />;
}

function EmptyState({ icon, title, description }: { icon: ReactNode; title: string; description: string }) {
  return <div className="flex flex-col items-center rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-4 py-8 text-center"><span className="grid size-10 place-items-center rounded-full bg-white text-slate-500">{icon}</span><h3 className="mt-2 text-sm font-semibold text-slate-700">{title}</h3><p className="mt-1 max-w-sm text-xs text-slate-500">{description}</p></div>;
}
