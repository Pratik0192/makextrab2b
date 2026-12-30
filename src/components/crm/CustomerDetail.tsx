"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  ArrowRightLeft,
  ArrowUpRight,
  Building2,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Download,
  Eye,
  File,
  FileCheck2,
  FileImage,
  FileText,
  Globe2,
  LayoutGrid,
  Mail,
  MapPin,
  MessageCircle,
  Package,
  Phone,
  Pencil,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  UserPlus,
  UserRound,
  UsersRound,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import api from "@/lib/axios";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { toast } from "sonner";

type CustomerOrder = {
  id: string;
  orderNumber: string;
  status: string;
  totalAmount: string | number;
  orderDate: string;
};
type CustomerLeadProduct = {
  id: string;
  productNameSnapshot: string;
  skuSnapshot: string;
  requestedQuantity: number;
};
type CustomerDocument = {
  id: string;
  documentType: string;
  originalFileName: string;
  mimeType: string;
  fileSize: number;
  scanStatus: string;
  uploadedAt: string;
};
type LeadActivity = {
  id: string;
  activityType: string;
  description: string;
  outcome: string | null;
  contactMade: boolean;
  createdAt: string;
};
type LeadVerification = {
  id: string;
  checkType: string;
  status: string;
  remarks: string | null;
  updatedAt: string;
};
type LeadAssignment = {
  id: string;
  createdAt: string;
  reason: string | null;
  assignedTo: { firstName: string; lastName: string };
  assignedBy: { firstName: string; lastName: string };
  previousAssignee: { firstName: string; lastName: string } | null;
};
type LeadFollowUp = {
  id: string;
  createdAt: string;
  dueAt: string;
  note: string;
  outcome: string | null;
  status: string;
};
type OriginalLead = {
  id: string;
  referenceNumber: string;
  source: string;
  stage: string;
  priority?: string;
  createdAt: string;
  buyerApprovalStatus?: string;
  buyerApprovalReason?: string | null;
  leadProducts: CustomerLeadProduct[];
  documents: CustomerDocument[];
  activities: LeadActivity[];
  verificationChecks: LeadVerification[];
  assignments: LeadAssignment[];
  followUps: LeadFollowUp[];
};
type CustomerRecord = {
  id: string;
  customerCode: string;
  businessName: string;
  businessType: string;
  source: "LEAD" | "MANUAL";
  buyerName: string;
  mobile: string;
  whatsappNumber: string | null;
  email: string;
  gstin: string | null;
  website: string | null;
  socialMediaUrl: string | null;
  businessAddress: string | null;
  city: string;
  state: string;
  pincode: string;
  country: string;
  preferredContactMethod: string | null;
  preferredPaymentMode: string | null;
  deliveryAddress: string | null;
  deliveryCity: string | null;
  deliveryState: string | null;
  deliveryPincode: string | null;
  deliveryContactName: string | null;
  deliveryContactPhone: string | null;
  status: "ACTIVE" | "INACTIVE" | "BLOCKED";
  assignedSalesExecutive: { id: string; firstName: string; lastName: string } | null;
  convertedAt: string;
  createdAt: string;
  convertedFromLead: OriginalLead | null;
  salesOrders: CustomerOrder[];
};
type ProfileTab = "overview" | "lead" | "documents" | "orders";
type ActivityEvent = {
  id: string;
  at: string;
  title: string;
  detail?: string;
  actor?: string;
  icon: LucideIcon;
  tone: "slate" | "rose" | "green" | "amber" | "blue";
};

const humanize = (value?: string | null) => value
  ? value.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase())
  : "Not provided";

function initials(value: string) {
  return value.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "—";
}

function dateLabel(value?: string | null) {
  if (!value) return "Date not available";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date not available" : new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(date);
}

function dateTimeLabel(value?: string | null) {
  if (!value) return "Date and time not available";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date and time not available" : new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit" }).format(date);
}

function currency(value: string | number) {
  const amount = Number(value);
  return Number.isFinite(amount) ? `₹${amount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "—";
}

function safeLoadError(error: unknown) {
  const response = typeof error === "object" && error !== null && "response" in error
    ? (error as { response?: { status?: number } }).response
    : undefined;
  if (response?.status === 401 || response?.status === 403) return "You do not have permission to view this customer.";
  if (response?.status === 404) return "Customer not found.";
  return "Customer information could not be loaded. Please try again.";
}

function safeStatusError(error: unknown) {
  const response = typeof error === "object" && error !== null && "response" in error
    ? (error as { response?: { status?: number } }).response
    : undefined;
  if (response?.status === 401 || response?.status === 403) return "You do not have permission to update this customer.";
  if (response?.status === 404) return "This customer is no longer available.";
  return "Unable to update customer status. Please try again.";
}

function buildActivityTimeline(lead: OriginalLead): ActivityEvent[] {
  const events: ActivityEvent[] = [];
  for (const activity of lead.activities ?? []) {
    const icon = activity.activityType === "PHONE_CALL" ? Phone
      : activity.activityType === "WHATSAPP" ? MessageCircle
        : activity.activityType === "EMAIL" ? Mail
          : activity.activityType === "ASSIGNMENT" ? UserPlus
            : activity.activityType === "VERIFICATION_UPDATE" ? ShieldCheck
              : activity.activityType === "LEAD_CONVERTED" ? CheckCircle2
                : Activity;
    const tone = activity.activityType === "LEAD_CONVERTED" ? "green" : activity.activityType === "VERIFICATION_UPDATE" ? "blue" : "slate";
    events.push({ id: `activity-${activity.id}`, at: activity.createdAt, title: activity.description, detail: activity.outcome || (activity.contactMade ? "Contact made" : undefined), icon, tone });
  }
  for (const check of lead.verificationChecks ?? []) {
    const tone = check.status === "VERIFIED" ? "green" : check.status === "NEEDS_MORE_INFORMATION" ? "amber" : "slate";
    events.push({ id: `verification-${check.id}`, at: check.updatedAt, title: `${humanize(check.checkType)} · ${humanize(check.status)}`, detail: check.remarks || undefined, icon: ShieldCheck, tone });
  }
  for (const assignment of lead.assignments ?? []) {
    const assignedTo = `${assignment.assignedTo.firstName} ${assignment.assignedTo.lastName}`;
    const assignedBy = `${assignment.assignedBy.firstName} ${assignment.assignedBy.lastName}`;
    events.push({ id: `assignment-${assignment.id}`, at: assignment.createdAt, title: `Assigned to ${assignedTo}`, detail: `Assigned by ${assignedBy}${assignment.reason ? ` · ${assignment.reason}` : ""}${assignment.previousAssignee ? ` · Previous: ${assignment.previousAssignee.firstName} ${assignment.previousAssignee.lastName}` : ""}`, actor: assignedBy, icon: UserPlus, tone: "blue" });
  }
  for (const followUp of lead.followUps ?? []) {
    events.push({ id: `followup-${followUp.id}`, at: followUp.createdAt, title: `Follow-up · ${humanize(followUp.status)}`, detail: `${followUp.note}${followUp.outcome ? ` · Outcome: ${followUp.outcome}` : ""} · Due ${dateTimeLabel(followUp.dueAt)}`, icon: CalendarClock, tone: followUp.status === "COMPLETED" ? "green" : followUp.status === "CANCELLED" ? "slate" : "amber" });
  }
  return events.sort((left, right) => {
    const leftTime = new Date(left.at).getTime();
    const rightTime = new Date(right.at).getTime();
    return (Number.isFinite(rightTime) ? rightTime : 0) - (Number.isFinite(leftTime) ? leftTime : 0);
  });
}

const statusStyles: Record<string, string> = {
  ACTIVE: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  INACTIVE: "bg-slate-100 text-slate-700 ring-slate-200",
  BLOCKED: "bg-rose-50 text-rose-700 ring-rose-200",
};

function StatusBadge({ status }: { status: string }) {
  return <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${statusStyles[status] ?? "bg-slate-100 text-slate-700 ring-slate-200"}`}>{humanize(status)}</span>;
}

function OrderStatusBadge({ status }: { status: string }) {
  const tone = status === "CONFIRMED" ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
    : status === "REJECTED" || status === "CANCELLED" ? "bg-rose-50 text-rose-700 ring-rose-200"
      : status === "AWAITING_APPROVAL" || status === "ON_HOLD" ? "bg-amber-50 text-amber-800 ring-amber-200"
        : "bg-slate-100 text-slate-700 ring-slate-200";
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset ${tone}`}>{humanize(status)}</span>;
}

function InfoCard({ title, description, icon: Icon, children, className = "" }: { title: string; description?: string; icon: LucideIcon; children: React.ReactNode; className?: string }) {
  return <section className={`min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm shadow-slate-950/[0.02] sm:p-5 ${className}`}><div className="mb-4 flex items-start gap-3"><span className="grid size-9 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-600"><Icon size={17} /></span><div><h2 className="text-sm font-semibold text-slate-900">{title}</h2>{description && <p className="mt-1 text-xs leading-relaxed text-slate-500">{description}</p>}</div></div>{children}</section>;
}

function DetailField({ label, value, icon: Icon }: { label: string; value?: string | null; icon?: LucideIcon }) {
  return <div className="min-w-0"><dt className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-500">{Icon && <Icon size={13} aria-hidden="true" />}{label}</dt><dd className="mt-1 break-words text-sm text-slate-800">{value?.trim() || <span className="text-slate-400">Not provided</span>}</dd></div>;
}

function MetricCard({ title, value, detail, icon: Icon, tone }: { title: string; value: string; detail: string; icon: LucideIcon; tone: string }) {
  return <article className="flex min-w-0 items-center gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm shadow-slate-950/[0.02] sm:p-4"><span className={`grid size-9 shrink-0 place-items-center rounded-lg ${tone}`}><Icon size={17} /></span><div className="min-w-0"><p className="truncate text-[10px] font-semibold uppercase tracking-wide text-slate-500">{title}</p><p className="mt-0.5 truncate text-base font-semibold tabular-nums text-slate-900">{value}</p><p className="mt-0.5 truncate text-[10px] text-slate-500">{detail}</p></div></article>;
}

function EmptyState({ title, description, icon: Icon }: { title: string; description: string; icon: LucideIcon }) {
  return <div className="flex flex-col items-center px-5 py-10 text-center"><span className="grid size-11 place-items-center rounded-xl bg-slate-100 text-slate-500"><Icon size={19} /></span><h3 className="mt-3 text-sm font-semibold text-slate-800">{title}</h3><p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-500">{description}</p></div>;
}

function ProfileSkeleton() {
  return <main aria-label="Loading customer profile" aria-busy="true" className="mx-auto w-full max-w-[1500px] space-y-5"><div className="h-4 w-72 animate-pulse rounded bg-slate-200 motion-reduce:animate-none" /><section className="rounded-xl border border-slate-200 bg-white p-6"><div className="flex gap-4"><div className="size-14 animate-pulse rounded-2xl bg-slate-200 motion-reduce:animate-none" /><div className="flex-1 space-y-3"><div className="h-5 w-36 animate-pulse rounded bg-slate-200 motion-reduce:animate-none" /><div className="h-7 w-72 max-w-full animate-pulse rounded bg-slate-100 motion-reduce:animate-none" /><div className="h-4 w-96 max-w-full animate-pulse rounded bg-slate-100 motion-reduce:animate-none" /></div></div></section><div className="grid gap-3 sm:grid-cols-3">{[0, 1, 2].map((item) => <div key={item} className="h-20 animate-pulse rounded-xl border border-slate-200 bg-white motion-reduce:animate-none" />)}</div><div className="h-11 animate-pulse rounded-lg bg-slate-200 motion-reduce:animate-none" /><div className="grid gap-4 lg:grid-cols-2"><div className="h-64 animate-pulse rounded-xl border border-slate-200 bg-white motion-reduce:animate-none" /><div className="h-64 animate-pulse rounded-xl border border-slate-200 bg-white motion-reduce:animate-none" /></div></main>;
}

export default function CustomerDetail() {
  const { id } = useParams<{ id: string }>();
  const path = usePathname();
  const base = path.startsWith("/sales") ? "/sales" : "/admin";
  const [record, setRecord] = useState<CustomerRecord | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [pendingStatus, setPendingStatus] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ProfileTab>("overview");
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const loadCustomer = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await api.get(`/api/customers/${id}`);
      setRecord(response.data as CustomerRecord);
    } catch (requestError) {
      setRecord(null);
      setError(safeLoadError(requestError));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadCustomer();
  }, [loadCustomer]);

  async function updateStatus(status: string) {
    setBusy(true);
    try {
      await api.patch(`/api/customers/${id}`, { status });
      const response = await api.get(`/api/customers/${id}`);
      setRecord(response.data as CustomerRecord);
      toast.success("Customer status updated successfully.");
    } catch (requestError) {
      toast.error(safeStatusError(requestError));
    } finally {
      setBusy(false);
    }
  }

  function handleTabKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % tabs.length;
    else if (event.key === "ArrowLeft") nextIndex = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = tabs.length - 1;
    if (nextIndex !== null) {
      event.preventDefault();
      const nextTab = tabs[nextIndex];
      setActiveTab(nextTab.id);
      tabRefs.current[nextIndex]?.focus();
    }
  }

  if (loading) return <ProfileSkeleton />;
  if (error || !record) return <main className="mx-auto w-full max-w-[1500px]"><Link href={`${base}/customers`} className="mb-4 inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"><ArrowLeft size={16} />Back to customers</Link><section role="alert" className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm"><span className="grid size-10 place-items-center rounded-lg bg-rose-50 text-rose-700"><AlertCircle size={18} /></span><h1 className="mt-4 text-lg font-semibold text-slate-900">{error === "Customer not found." ? "Customer not found" : error.includes("permission") ? "Access unavailable" : "Unable to load customer"}</h1><p className="mt-1 text-sm text-slate-600">{error || "Customer information could not be loaded."}</p>{error !== "Customer not found." && !error.includes("permission") && <button type="button" onClick={() => void loadCustomer()} className="mt-4 min-h-10 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300">Try again</button>}</section></main>;

  const lead = record.convertedFromLead;
  const orders = record.salesOrders ?? [];
  const orderValue = orders.reduce((sum, order) => {
    const amount = Number(order.totalAmount);
    return sum + (Number.isFinite(amount) ? amount : 0);
  }, 0);
  const productInterests = lead?.leadProducts ?? [];
  const sourceLabel = record.source === "MANUAL" ? "Manually created" : lead ? "Lead converted" : "Lead source";
  const location = [record.city, record.state, record.pincode].filter(Boolean).join(", ");
  const tabs: Array<{ id: ProfileTab; label: string; icon: LucideIcon }> = [
    { id: "overview", label: "Overview", icon: LayoutGrid },
    { id: "lead", label: "Lead & verification", icon: ShieldCheck },
    { id: "documents", label: "Documents", icon: FileText },
    { id: "orders", label: "Sales orders", icon: ShoppingCart },
  ];
  const timeline = lead ? buildActivityTimeline(lead) : [];

  return (
    <main className="mx-auto w-full max-w-[1500px] space-y-5 lg:space-y-6">
      <ConfirmDialog open={Boolean(pendingStatus)} onOpenChange={(open) => { if (!open) setPendingStatus(null); }} title="Change customer status?" description={`Change this customer status to ${humanize(pendingStatus)}?`} confirmText="Update status" onConfirm={async () => { if (pendingStatus) await updateStatus(pendingStatus); setPendingStatus(null); }} />

      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-xs text-slate-500 sm:text-sm"><Link href={`${base}/customers`} className="hover:text-[#9D174D]">Customer &amp; Sales</Link><span aria-hidden="true">/</span><Link href={`${base}/customers`} className="hover:text-[#9D174D]">Customers</Link><span aria-hidden="true">/</span><span aria-current="page" className="font-medium text-slate-700">{record.customerCode}</span></nav>

      <header className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm shadow-slate-950/[0.02] sm:p-5 lg:p-6">
        <div className="flex flex-col gap-5 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex min-w-0 items-start gap-3 sm:gap-4"><span aria-hidden="true" className="grid size-12 shrink-0 place-items-center rounded-2xl bg-rose-50 text-sm font-bold text-[#9D174D] ring-1 ring-inset ring-rose-100 sm:size-14 sm:text-base">{initials(record.businessName)}</span><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><p className="text-xs font-semibold uppercase tracking-[.12em] text-slate-500">Customer profile</p><span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-600">{sourceLabel}</span></div><h1 className="mt-1 break-words text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">{record.businessName}</h1><div className="mt-2 flex flex-wrap items-center gap-2"><StatusBadge status={record.status} /><span className="text-xs text-slate-500">{record.customerCode}</span><span aria-hidden="true" className="text-slate-300">·</span><span className="text-xs text-slate-500">{humanize(record.businessType)}</span><span aria-hidden="true" className="text-slate-300">·</span><span className="text-xs text-slate-500">{record.source === "LEAD" ? `Converted ${dateLabel(record.convertedAt)}` : `Created ${dateLabel(record.createdAt)}`}</span></div><div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-600"><span className="inline-flex items-center gap-1.5"><MapPin size={14} className="text-slate-400" />{location || "Location not provided"}</span><span className="inline-flex items-center gap-1.5"><UserRound size={14} className="text-slate-400" />{record.assignedSalesExecutive ? `${record.assignedSalesExecutive.firstName} ${record.assignedSalesExecutive.lastName}` : "Unassigned"}</span><span className="inline-flex items-center gap-1.5"><Globe2 size={14} className="text-slate-400" />{sourceLabel}</span></div></div></div>
          <div className="flex flex-wrap items-center gap-2 xl:justify-end"><Link href={`${base}/orders/create?customerId=${record.id}`} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#9D174D] px-3.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#861442] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 focus-visible:ring-offset-2"><ShoppingCart size={16} />Create sales order</Link>{base === "/admin" && <><Link href={`/admin/customers/${record.id}/edit`} title="Edit customer" aria-label="Edit customer" className="inline-flex size-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-[#9D174D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"><Pencil size={16} /></Link><label className="sr-only" htmlFor="customer-status">Customer status</label><select id="customer-status" disabled={busy} aria-label="Change customer status" value={record.status} onChange={(event) => setPendingStatus(event.target.value)} className="h-10 min-w-32 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 outline-none transition focus:border-rose-300 focus:ring-2 focus:ring-rose-100 disabled:cursor-wait disabled:bg-slate-50"><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option><option value="BLOCKED">Blocked</option></select>{busy && <span role="status" className="sr-only">Updating customer status</span>}</>}</div>
        </div>
      </header>

      <section aria-label="Customer summary" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"><MetricCard title="Sales orders in history" value={orders.length.toLocaleString("en-IN")} detail="Up to 20 recent orders returned" icon={ShoppingBag} tone="bg-slate-100 text-slate-600" /><MetricCard title="Order value in history" value={currency(orderValue)} detail="Sum of orders in available history" icon={ClipboardList} tone="bg-rose-50 text-[#9D174D]" /><MetricCard title="Product interests" value={productInterests.length.toLocaleString("en-IN")} detail="From the linked original lead" icon={Package} tone="bg-sky-50 text-sky-700" /></section>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white p-1 shadow-sm shadow-slate-950/[0.02] admin-scrollbar" role="tablist" aria-label="Customer profile sections">
        {tabs.map((tab, index) => { const Icon = tab.icon; return <button key={tab.id} ref={(element) => { tabRefs.current[index] = element; }} id={`customer-tab-${tab.id}`} type="button" role="tab" aria-selected={activeTab === tab.id} aria-controls={`customer-panel-${tab.id}`} tabIndex={activeTab === tab.id ? 0 : -1} onClick={() => setActiveTab(tab.id)} onKeyDown={(event) => handleTabKeyDown(event, index)} className={`mr-1 inline-flex min-h-10 min-w-max items-center gap-2 rounded-lg px-3.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 ${activeTab === tab.id ? "bg-rose-50 text-[#9D174D]" : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"}`}><Icon size={16} />{tab.label}</button>; })}
      </div>

      <section id={`customer-panel-${activeTab}`} role="tabpanel" aria-labelledby={`customer-tab-${activeTab}`} tabIndex={0} className="min-w-0 outline-none">
        {activeTab === "overview" && <div className="grid items-start gap-4 lg:grid-cols-12">
          <InfoCard title="Contact information" description="Customer contact details currently on file." icon={UsersRound} className="lg:col-span-5"><dl className="grid gap-x-4 gap-y-4 sm:grid-cols-2"><DetailField label="Buyer name" value={record.buyerName} icon={UserRound} /><DetailField label="Mobile number" value={record.mobile} icon={Phone} /><DetailField label="WhatsApp number" value={record.whatsappNumber} icon={MessageCircle} /><DetailField label="Email address" value={record.email} icon={Mail} /><DetailField label="Preferred contact" value={humanize(record.preferredContactMethod)} /></dl></InfoCard>
          <InfoCard title="Business information" description="Business identity and account ownership." icon={Building2} className="lg:col-span-7"><dl className="grid gap-x-5 gap-y-4 sm:grid-cols-2 xl:grid-cols-3"><DetailField label="Business name" value={record.businessName} /><DetailField label="Business type" value={humanize(record.businessType)} /><DetailField label="Customer reference" value={record.customerCode} /><DetailField label="GSTIN" value={record.gstin} /><DetailField label="Website" value={record.website} /><DetailField label="Social media" value={record.socialMediaUrl} /><DetailField label="Assigned sales executive" value={record.assignedSalesExecutive ? `${record.assignedSalesExecutive.firstName} ${record.assignedSalesExecutive.lastName}` : "Unassigned"} /><DetailField label="Customer source" value={sourceLabel} /><DetailField label="Preferred payment mode" value={humanize(record.preferredPaymentMode)} /></dl></InfoCard>
          <InfoCard title="Business address" description="Registered or primary business location." icon={MapPin} className="lg:col-span-6"><dl className="grid gap-x-4 gap-y-4 sm:grid-cols-2"><DetailField label="Address" value={record.businessAddress} /><DetailField label="City" value={record.city} /><DetailField label="State" value={record.state} /><DetailField label="Postal code" value={record.pincode} /><DetailField label="Country" value={record.country} /></dl></InfoCard>
          <InfoCard title="Shipping address & contact" description="Delivery details stored separately from the business address." icon={ShoppingBag} className="lg:col-span-6"><dl className="grid gap-x-4 gap-y-4 sm:grid-cols-2"><DetailField label="Shipping address" value={record.deliveryAddress} /><DetailField label="Shipping city" value={record.deliveryCity} /><DetailField label="Shipping state" value={record.deliveryState} /><DetailField label="Shipping postal code" value={record.deliveryPincode} /><DetailField label="Shipping contact" value={record.deliveryContactName} /><DetailField label="Shipping phone" value={record.deliveryContactPhone} /></dl></InfoCard>
        </div>}

        {activeTab === "lead" && <div className="space-y-4">
          <InfoCard title="Original lead" description="Source and qualification context for this customer." icon={ArrowRightLeft}>{lead ? <><div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><Link href={`/admin/leads/${lead.id}`} className="inline-flex items-center gap-2 text-base font-semibold text-slate-900 hover:text-[#9D174D]">{lead.referenceNumber}<ArrowUpRight size={15} className="text-[#9D174D]" /></Link><p className="mt-1 text-xs text-slate-500">Created {dateLabel(lead.createdAt)}</p></div><Link href={`/admin/leads/${lead.id}`} title="Open lead details" aria-label="Open lead details" className="inline-flex min-h-9 w-fit items-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"><Eye size={15} />Open lead details</Link></div><dl className="mt-4 grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2 xl:grid-cols-4"><DetailField label="Lead source" value={humanize(lead.source)} /><DetailField label="Lead stage" value={humanize(lead.stage)} /><DetailField label="Priority" value={humanize(lead.priority)} /><DetailField label="Buyer approval" value={humanize(lead.buyerApprovalStatus)} /></dl>{lead.buyerApprovalReason && <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">{lead.buyerApprovalReason}</p>}</> : <EmptyState title={record.source === "MANUAL" ? "Manually created customer" : "No original lead linked"} description={record.source === "MANUAL" ? "This customer was created manually and is not linked to an original lead." : "No original lead record is linked to this customer."} icon={UserPlus} />}</InfoCard>
          {lead && <InfoCard title="Product interests" description="Products and requested quantities recorded on the original lead." icon={Package}>{lead.leadProducts.length ? <div className="overflow-x-auto rounded-lg border border-slate-200 admin-scrollbar"><table className="w-full min-w-[560px] border-collapse text-left text-sm"><thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500"><tr><th scope="col" className="px-4 py-3 font-semibold">Product</th><th scope="col" className="px-4 py-3 font-semibold">SKU</th><th scope="col" className="px-4 py-3 text-right font-semibold">Requested quantity</th></tr></thead><tbody className="divide-y divide-slate-100">{lead.leadProducts.map((product) => <tr key={product.id}><th scope="row" className="px-4 py-3 text-left font-medium text-slate-800"><span className="inline-flex items-center gap-2"><span className="grid size-8 place-items-center rounded-lg bg-slate-100 text-slate-500"><Package size={15} /></span>{product.productNameSnapshot}</span></th><td className="px-4 py-3 text-xs text-slate-600">{product.skuSnapshot || "—"}</td><td className="px-4 py-3 text-right font-semibold tabular-nums text-slate-800">{product.requestedQuantity.toLocaleString("en-IN")}</td></tr>)}</tbody></table></div> : <EmptyState title="No product interests" description="No product interests were recorded on the original lead." icon={Package} />}</InfoCard>}
          <InfoCard title="Lead & verification activity" description="Lead activity, verification updates, assignments and follow-ups in time order." icon={Activity}>{timeline.length ? <ol className="space-y-0">{timeline.map((event, index) => { const Icon = event.icon; const tone = event.tone === "green" ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : event.tone === "amber" ? "bg-amber-50 text-amber-700 ring-amber-200" : event.tone === "blue" ? "bg-sky-50 text-sky-700 ring-sky-200" : event.tone === "rose" ? "bg-rose-50 text-rose-700 ring-rose-200" : "bg-slate-100 text-slate-600 ring-slate-200"; return <li key={event.id} className="relative grid grid-cols-[2.25rem_minmax(0,1fr)] gap-3 pb-5 last:pb-0"><div className="relative flex justify-center"><span className={`z-10 grid size-9 place-items-center rounded-full ring-1 ring-inset ${tone}`}><Icon size={16} /></span>{index < timeline.length - 1 && <span aria-hidden="true" className="absolute bottom-0 top-9 w-px bg-slate-200" />}</div><article className="min-w-0 rounded-lg border border-slate-200 bg-white p-3.5"><div className="flex flex-col gap-1.5 sm:flex-row sm:items-start sm:justify-between"><p className="text-sm font-semibold text-slate-800">{event.title}</p><time className="shrink-0 text-[11px] text-slate-500">{dateTimeLabel(event.at)}</time></div>{event.detail && <p className="mt-2 whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-600">{event.detail}</p>}{event.actor && <p className="mt-2 text-[11px] text-slate-500">By {event.actor}</p>}</article></li>; })}</ol> : <EmptyState title="No activity recorded" description="Lead and verification events will appear here when available." icon={Activity} />}</InfoCard>
        </div>}

        {activeTab === "documents" && <InfoCard title="Customer documents" description="Documents linked to the original lead. Downloads remain protected by the existing secure route." icon={FileText}>{lead?.documents.length ? <div className="overflow-x-auto rounded-lg border border-slate-200 admin-scrollbar"><table className="w-full min-w-[760px] border-collapse text-left text-sm"><thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500"><tr><th scope="col" className="px-4 py-3 font-semibold">Document</th><th scope="col" className="px-4 py-3 font-semibold">Type</th><th scope="col" className="px-4 py-3 font-semibold">Uploaded</th><th scope="col" className="px-4 py-3 text-right font-semibold">File size</th><th scope="col" className="px-4 py-3 font-semibold">Scan status</th><th scope="col" className="px-4 py-3 text-right font-semibold">Action</th></tr></thead><tbody className="divide-y divide-slate-100">{lead.documents.map((document) => { const DocumentIcon = document.mimeType.startsWith("image/") ? FileImage : document.mimeType === "application/pdf" ? FileCheck2 : File; const fileSize = document.fileSize < 1024 ? `${document.fileSize} B` : document.fileSize < 1024 * 1024 ? `${(document.fileSize / 1024).toFixed(1)} KB` : `${(document.fileSize / (1024 * 1024)).toFixed(1)} MB`; return <tr key={document.id} className="hover:bg-slate-50/70"><th scope="row" className="max-w-72 px-4 py-3 text-left font-medium text-slate-800"><span className="flex items-center gap-2"><span className="grid size-8 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-600"><DocumentIcon size={16} /></span><span className="truncate" title={document.originalFileName}>{document.originalFileName}</span></span></th><td className="px-4 py-3 text-slate-600">{humanize(document.documentType)}</td><td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600">{dateLabel(document.uploadedAt)}</td><td className="px-4 py-3 text-right text-xs tabular-nums text-slate-600">{fileSize}</td><td className="px-4 py-3"><span className={`inline-flex rounded-full px-2 py-1 text-[10px] font-semibold ring-1 ring-inset ${document.scanStatus === "CLEAN" ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : document.scanStatus === "INFECTED" ? "bg-rose-50 text-rose-700 ring-rose-200" : document.scanStatus === "ERROR" ? "bg-amber-50 text-amber-800 ring-amber-200" : "bg-slate-100 text-slate-600 ring-slate-200"}`}>{humanize(document.scanStatus)}</span></td><td className="px-4 py-3 text-right"><a href={`/api/admin/leads/${lead.id}/documents/${document.id}`} title="Secure download" aria-label={`Secure download ${document.originalFileName}`} className="inline-flex size-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-[#9D174D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"><Download size={16} /></a></td></tr>; })}</tbody></table></div> : <EmptyState title="No documents available" description="There are no documents associated with this customer." icon={FileText} />}</InfoCard>}

        {activeTab === "orders" && <section aria-labelledby="customer-orders-heading" className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm shadow-slate-950/[0.02]"><div className="flex items-center gap-3 border-b border-slate-100 p-4 sm:p-5"><span className="grid size-9 place-items-center rounded-lg bg-rose-50 text-[#9D174D]"><ShoppingCart size={17} /></span><div><h2 id="customer-orders-heading" className="text-sm font-semibold text-slate-900">Sales order history</h2><p className="mt-1 text-xs text-slate-500">Showing up to the 20 most recent orders returned for this customer.</p></div></div>{orders.length ? <div className="overflow-x-auto admin-scrollbar"><table className="w-full min-w-[720px] border-collapse text-left text-sm"><thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500"><tr>{["Order reference", "Order date", "Status", "Order value", "Actions"].map((heading) => <th key={heading} scope="col" className={`border-b border-slate-200 px-4 py-3 font-semibold ${heading === "Order value" || heading === "Actions" ? "text-right" : ""}`}>{heading}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{orders.map((order) => <tr key={order.id} className="transition-colors hover:bg-slate-50/70 motion-reduce:transition-none"><th scope="row" className="px-4 py-3 text-left font-semibold"><Link href={`${base}/orders/${order.id}`} className="text-[#9D174D] hover:underline">{order.orderNumber}</Link></th><td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600">{dateLabel(order.orderDate)}</td><td className="px-4 py-3"><OrderStatusBadge status={order.status} /></td><td className="px-4 py-3 text-right font-medium tabular-nums text-slate-800">{currency(order.totalAmount)}</td><td className="px-4 py-3 text-right"><Link href={`${base}/orders/${order.id}`} title={`View sales order ${order.orderNumber}`} aria-label={`View sales order ${order.orderNumber}`} className="inline-flex size-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-[#9D174D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"><Eye size={16} /></Link></td></tr>)}</tbody></table></div> : <EmptyState title="No sales orders yet" description="Sales orders associated with this customer will appear here." icon={ShoppingBag} />}</section>}
      </section>
    </main>
  );
}
