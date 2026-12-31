"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft, BadgeCheck, Banknote, Building2, CircleAlert,
  Clock3, CreditCard, Download, Eye, FileCheck2, FileText, History, Landmark,
  LoaderCircle, Package, Printer, Receipt, Save, ShieldCheck, UserRound,
  Wallet, XCircle,
} from "lucide-react";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { usePrompt } from "@/components/common/PromptProvider";
import api from "@/lib/axios";
import { toast } from "sonner";

type Snapshot = Record<string, unknown>;
type InvoiceLine = {
  id: string;
  productName?: string | null;
  description?: string | null;
  sku?: string | null;
  hsnSacCode?: string | null;
  quantity: number;
  uom?: string | null;
  unitPrice: string | number;
  lineDiscount: string | number;
  taxableValue: string | number;
  gstRateSnapshot: string | number;
  cgstAmount?: string | number;
  sgstAmount?: string | number;
  igstAmount?: string | number;
  cessAmount?: string | number;
  lineTotal: string | number;
};
type InvoiceCharge = { configurationId: string; amount: string | number };
type InvoicePayment = {
  id: string;
  paymentDate: string;
  createdAt: string;
  amount: string | number;
  mode: string;
  status: string;
  transactionReference?: string | null;
  bankDetails?: string | null;
  remarks?: string | null;
  reversalReason?: string | null;
  recordedBy?: { firstName?: string | null; lastName?: string | null } | null;
};
type InvoiceEvent = {
  id: string;
  action: string;
  createdAt: string;
  details?: unknown;
  actor?: { firstName?: string | null; lastName?: string | null; role?: string | null } | null;
};
type InvoiceDocument = {
  id: string;
  version: number;
  generatedAt: string;
  sizeBytes: number;
  reason?: string | null;
  generatedBy?: { firstName?: string | null; lastName?: string | null } | null;
};
type CreditNote = {
  id: string;
  creditNoteNumber?: string | null;
  status: string;
  grandTotal: string | number;
  issueDate?: string | null;
  createdAt: string;
};
type InvoiceRecord = {
  id: string;
  invoiceNumber?: string | null;
  createdAt?: string;
  invoiceDate?: string | null;
  issuedAt?: string | null;
  dueDate?: string | null;
  status: string;
  paymentStatus?: string | null;
  supplyTreatment: string;
  placeOfSupply?: string | null;
  stateCode?: string | null;
  reverseCharge: boolean;
  companySnapshot?: Snapshot | null;
  customerSnapshot?: Snapshot | null;
  shippingSnapshot?: Snapshot | null;
  dispatch?: { reference?: string | null } | null;
  salesOrder?: { orderNumber?: string | null } | null;
  items: InvoiceLine[];
  chargesSnapshot?: InvoiceCharge[] | null;
  taxableSubtotal: string | number;
  cgstTotal: string | number;
  sgstTotal: string | number;
  igstTotal: string | number;
  cessTotal: string | number;
  freightTotal: string | number;
  packingTotal: string | number;
  otherChargesTotal: string | number;
  discountTotal: string | number;
  roundOff: string | number;
  grandTotal: string | number;
  amountPaid: string | number;
  amountCredited: string | number;
  outstandingAmount: string | number;
  customerCreditBalance: string | number;
  payments?: InvoicePayment[] | null;
  creditNotes?: CreditNote[] | null;
  documents?: InvoiceDocument[] | null;
  events?: InvoiceEvent[] | null;
};

const controlClass = "mt-1.5 h-11 w-full min-w-0 rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-800 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-[#9D174D] focus:ring-2 focus:ring-[#9D174D]/15 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500";
const actionClass = "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D]/30 disabled:cursor-not-allowed disabled:opacity-50";
const primaryClass = "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[#9D174D] px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-[#83133f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D]/30 disabled:cursor-not-allowed disabled:bg-slate-400";

function displayText(value: unknown, fallback = "Not recorded"): string {
  if (typeof value === "string") return value.trim() || fallback;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map((entry) => displayText(entry, "")).filter(Boolean).join(", ") || fallback;
  if (value && typeof value === "object") {
    return Object.entries(value).map(([key, entry]) => `${humanLabel(key)}: ${displayText(entry, "")}`).filter((entry) => !entry.endsWith(": ")).join(" · ") || fallback;
  }
  return fallback;
}

function money(value: unknown): string {
  const amount = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  return Number.isFinite(amount) ? new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount) : "—";
}

function formatDate(value: unknown): string {
  if (typeof value !== "string" || !value) return "Not recorded";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(date);
}

function formatDateTime(value: unknown): string {
  if (typeof value !== "string" || !value) return "Not recorded";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }).format(date);
}

function humanLabel(value: string): string {
  return value.replace(/([a-z])([A-Z])/g, "$1 $2").replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function statusLabel(value: string | null | undefined): string {
  if (!value) return "Unavailable";
  const known: Record<string, string> = {
    DRAFT: "Draft", ISSUED: "Issued", CREDIT_NOTED: "Credit noted", CANCELLED: "Cancelled",
    UNPAID: "Unpaid", PARTIALLY_PAID: "Partially paid", PAID: "Paid", OVERDUE: "Overdue",
    RECORDED: "Recorded", REVERSED: "Reversed", BANK_TRANSFER: "Bank transfer",
  };
  return known[value] ?? humanLabel(value.toLowerCase());
}

function statusTone(value: string | null | undefined): string {
  if (value === "ISSUED" || value === "PARTIALLY_PAID") return "bg-blue-50 text-blue-700 ring-blue-200";
  if (value === "CREDIT_NOTED") return "bg-violet-50 text-violet-700 ring-violet-200";
  if (value === "CANCELLED" || value === "OVERDUE" || value === "REVERSED") return "bg-rose-50 text-rose-700 ring-rose-200";
  if (value === "PAID" || value === "RECORDED") return "bg-emerald-50 text-emerald-700 ring-emerald-200";
  if (value === "UNPAID") return "bg-amber-50 text-amber-800 ring-amber-200";
  return "bg-slate-100 text-slate-700 ring-slate-200";
}

function StatusBadge({ value }: { value: string | null | undefined }) {
  return <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[10px] font-semibold ring-1 ring-inset ${statusTone(value)}`}>{statusLabel(value)}</span>;
}

function SectionCard({ title, description, icon, children, className = "" }: { title: string; description?: string; icon: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm ${className}`}><header className="flex items-start gap-3 border-b border-slate-100 px-4 py-4 sm:px-5"><span className="grid size-9 shrink-0 place-items-center rounded-lg bg-rose-50 text-[#9D174D]">{icon}</span><div className="min-w-0"><h2 className="text-sm font-semibold text-slate-900">{title}</h2>{description && <p className="mt-0.5 text-xs leading-5 text-slate-500">{description}</p>}</div></header><div className="p-4 sm:p-5">{children}</div></section>;
}

function DetailValue({ label, value, className = "" }: { label: string; value: unknown; className?: string }) {
  return <div className={`min-w-0 ${className}`}><dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{label}</dt><dd className="mt-1 break-words text-sm font-medium leading-5 text-slate-800">{displayText(value)}</dd></div>;
}

function SnapshotDetails({ snapshot, omit = [] }: { snapshot: Snapshot; omit?: string[] }) {
  const entries = Object.entries(snapshot).filter(([key, value]) => !omit.includes(key) && value !== null && value !== undefined && value !== "");
  if (!entries.length) return null;
  return <details className="mt-4 border-t border-slate-100 pt-3"><summary className="cursor-pointer text-xs font-semibold text-slate-600">Additional saved snapshot details</summary><dl className="mt-3 grid gap-3 sm:grid-cols-2">{entries.map(([key, value]) => <DetailValue key={key} label={humanLabel(key)} value={value} />)}</dl></details>;
}

function MetricCard({ label, value, icon, tone, note }: { label: string; value: string; icon: ReactNode; tone: string; note?: string }) {
  return <article className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex items-start justify-between gap-3"><div><p className="text-xs font-medium text-slate-500">{label}</p><p className="mt-2 break-words text-xl font-semibold tracking-tight text-slate-900 tabular-nums sm:text-2xl">{value}</p>{note && <p className="mt-1 text-[11px] text-slate-500">{note}</p>}</div><span className={`grid size-9 shrink-0 place-items-center rounded-lg ${tone}`}>{icon}</span></div></article>;
}

function AuditDetails({ details }: { details: unknown }) {
  if (!details || typeof details !== "object" || Array.isArray(details)) return null;
  const values = Object.entries(details).filter(([, value]) => value !== null && value !== undefined && value !== "");
  if (!values.length) return null;
  return <dl className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-2">{values.map(([key, value]) => <div key={key} className="min-w-0 text-xs"><dt className="inline font-medium text-slate-600">{humanLabel(key)}: </dt><dd className="inline break-words text-slate-500">{displayText(value)}</dd></div>)}</dl>;
}

export default function InvoiceDetailWorkspace({ isAdmin }: { isAdmin: boolean }) {
  const prompt = usePrompt();
  const params = useParams<{ id: string }>();
  const [invoice, setInvoice] = useState<InvoiceRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [treatment, setTreatment] = useState("INTRA_STATE");
  const [placeOfSupply, setPlaceOfSupply] = useState("");
  const [stateCode, setStateCode] = useState("");
  const [reverseCharge, setReverseCharge] = useState(false);
  const [charges, setCharges] = useState<InvoiceCharge[]>([]);
  const [dueDate, setDueDate] = useState("");
  const [payment, setPayment] = useState({ amount: "", paymentDate: new Date().toISOString().slice(0, 10), mode: "BANK_TRANSFER", transactionReference: "", bankDetails: "", remarks: "" });
  const [paymentKey, setPaymentKey] = useState("");
  const [creditReason, setCreditReason] = useState("");
  const [creditQty, setCreditQty] = useState<Record<string, number>>({});
  const [issueConfirmOpen, setIssueConfirmOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await api.get(`/api/invoices/${params.id}`);
      const item = response.data.item as InvoiceRecord;
      setInvoice(item);
      setTreatment(item.supplyTreatment);
      setPlaceOfSupply(item.placeOfSupply ?? "");
      setStateCode(item.stateCode ?? "");
      setReverseCharge(item.reverseCharge);
      setCharges((item.chargesSnapshot ?? []).map((charge) => ({ configurationId: charge.configurationId, amount: charge.amount })));
      setDueDate(item.dueDate?.slice(0, 10) ?? "");
    } catch (loadError: unknown) {
      const message = typeof loadError === "object" && loadError !== null && "response" in loadError
        ? (loadError as { response?: { data?: { error?: unknown } } }).response?.data?.error
        : undefined;
      setError(typeof message === "string" ? message : "Unable to load invoice details.");
    } finally {
      setLoading(false);
    }
  }, [params.id]);

  useEffect(() => { void load(); }, [load]);

  async function act(task: () => Promise<unknown>, successMessage?: string, failureMessage = "Invoice action failed.") {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      await task();
      await load();
      if (successMessage) toast.success(successMessage);
    } catch (actionError: unknown) {
      const message = typeof actionError === "object" && actionError !== null && "response" in actionError
        ? (actionError as { response?: { data?: { error?: unknown } } }).response?.data?.error
        : undefined;
      toast.error(typeof message === "string" ? message : failureMessage);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function recordPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!invoice || busyRef.current) return;
    const key = paymentKey || crypto.randomUUID();
    if (!paymentKey) setPaymentKey(key);
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      await api.post(`/api/invoices/${invoice.id}/payments`, { ...payment, idempotencyKey: key });
      toast.success("Payment recorded successfully.");
      setPaymentKey(crypto.randomUUID());
      setPayment((current) => ({ ...current, amount: "", transactionReference: "", remarks: "" }));
      await load();
    } catch (paymentError: unknown) {
      const message = typeof paymentError === "object" && paymentError !== null && "response" in paymentError
        ? (paymentError as { response?: { data?: { error?: unknown } } }).response?.data?.error
        : undefined;
      toast.error(typeof message === "string" ? message : "Payment could not be recorded.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  if (loading && !invoice) return <section className="mx-auto max-w-[1500px] space-y-5"><div className="animate-pulse rounded-2xl border border-slate-200 bg-white p-6"><div className="h-4 w-36 rounded bg-slate-200"/><div className="mt-4 h-8 w-72 rounded bg-slate-200"/><div className="mt-3 h-4 w-96 max-w-full rounded bg-slate-100"/></div><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[1, 2, 3, 4].map((item) => <div key={item} className="h-28 animate-pulse rounded-xl border border-slate-200 bg-white"/>)}</div></section>;
  if (!invoice) return <section className="mx-auto max-w-[1500px] rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"><CircleAlert className="text-amber-600" size={20}/><h1 className="mt-3 text-lg font-semibold text-slate-900">Invoice details unavailable</h1><p role="alert" className="mt-1 text-sm text-slate-600">{error || "The invoice could not be loaded."}</p><button type="button" onClick={() => void load()} className={`${actionClass} mt-4`}>Try again</button></section>;

  const company = invoice.companySnapshot ?? {};
  const customer = invoice.customerSnapshot ?? {};
  const shipping = invoice.shippingSnapshot ?? {};
  const draft = invoice.status === "DRAFT";
  const issued = ["ISSUED", "CREDIT_NOTED"].includes(invoice.status);
  const customerName = displayText(customer.businessName, "Customer unavailable");
  const invoiceTitle = invoice.invoiceNumber || (draft ? "Invoice draft" : "Invoice number unavailable");
  const lineCount = invoice.items.length;
  const totalQuantity = invoice.items.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  const pdfUrl = `/api/invoices/${invoice.id}/pdf`;
  const saveDraft = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void act(() => api.patch(`/api/invoices/${invoice.id}`, { treatment, placeOfSupply, stateCode, reverseCharge, charges, dueDate: dueDate || null }), "Invoice draft saved successfully.");
  };
  const saveAndIssue = async () => {
    await api.patch(`/api/invoices/${invoice.id}`, { treatment, placeOfSupply, stateCode, reverseCharge, charges, dueDate: dueDate || null });
    await api.post(`/api/invoices/${invoice.id}/issue`, {});
  };

  return <section className="mx-auto max-w-[1500px] space-y-5 pb-8">
    <header className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <Link href={`${isAdmin ? "/admin" : "/sales"}/invoices`} className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 transition hover:text-[#9D174D] focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D]/30"><ArrowLeft size={15}/>Back to invoices</Link>
      <div className="mt-4 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 items-start gap-3"><span className="grid size-12 shrink-0 place-items-center rounded-xl bg-[#9D174D]/[0.08] text-[#9D174D]"><Receipt size={22}/></span><div className="min-w-0"><p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#9D174D]">Purchasing &amp; billing</p><h1 className="mt-1 break-words text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">{invoiceTitle}</h1><div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500"><span>Dispatch {displayText(invoice.dispatch?.reference, "Unavailable")}</span><span>Sales order {displayText(invoice.salesOrder?.orderNumber, "Unavailable")}</span><span>{draft ? `Created ${formatDate(invoice.createdAt)}` : `Issued ${formatDate(invoice.invoiceDate ?? invoice.issuedAt)}`}</span></div><div className="mt-3 flex flex-wrap gap-2"><StatusBadge value={invoice.status}/><StatusBadge value={invoice.paymentStatus}/></div></div></div>
        {issued && isAdmin && <div className="flex flex-wrap gap-2 lg:justify-end"><a className={actionClass} href={`${pdfUrl}?download=0`} target="_blank" rel="noreferrer"><Eye size={15}/>View PDF</a><a className={actionClass} href={`${pdfUrl}?download=0`} target="_blank" rel="noreferrer" onClick={(event) => { event.preventDefault(); const windowRef = window.open(`${pdfUrl}?download=0`, "_blank"); windowRef?.addEventListener("load", () => windowRef.print()); }}><Printer size={15}/>Print</a><a className={primaryClass} href={pdfUrl}><Download size={15}/>Download PDF</a></div>}
      </div>
    </header>

    {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}

    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <MetricCard label={draft ? "Provisional invoice total" : "Invoice total"} value={money(invoice.grandTotal)} icon={<Receipt size={18}/>} tone="bg-rose-50 text-[#9D174D]" note={draft ? "Draft amount · subject to server validation at issue" : invoice.invoiceNumber || "Issued invoice"}/>
      <MetricCard label="Amount paid" value={money(invoice.amountPaid)} icon={<Wallet size={18}/>} tone="bg-emerald-50 text-emerald-700" note={draft ? "Payment recording follows issuance" : `${invoice.payments?.length ?? 0} payment record${invoice.payments?.length === 1 ? "" : "s"}`}/>
      <MetricCard label="Outstanding balance" value={money(invoice.outstandingAmount)} icon={<Banknote size={18}/>} tone={Number(invoice.outstandingAmount) > 0 ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-600"} note={invoice.paymentStatus ? statusLabel(invoice.paymentStatus) : undefined}/>
      <MetricCard label="Credit notes" value={money(invoice.amountCredited)} icon={<FileText size={18}/>} tone="bg-violet-50 text-violet-700" note={`${invoice.creditNotes?.length ?? 0} linked credit note${invoice.creditNotes?.length === 1 ? "" : "s"}`}/>
    </div>

    {draft && <p className="flex items-start gap-2 rounded-lg border border-sky-100 bg-sky-50 px-3.5 py-3 text-xs leading-5 text-sky-900"><ShieldCheck size={15} className="mt-0.5 shrink-0 text-sky-700"/><span>Draft totals are provisional. The server revalidates tax configuration, snapshots and invoice numbering when the invoice is issued.</span></p>}

    <div className="grid gap-4 xl:grid-cols-2">
      <SectionCard title="Company details" description="Company information saved with this invoice." icon={<Building2 size={17}/>}>
        <dl className="grid gap-3 sm:grid-cols-2"><DetailValue label="Legal business name" value={company.legalBusinessName}/><DetailValue label="Trade name" value={company.tradeName}/><DetailValue label="Registered address" value={company.registeredAddress} className="sm:col-span-2"/><DetailValue label="State" value={[company.state, company.stateCode].filter(Boolean).join(" · ")}/><DetailValue label="PIN code / country" value={[company.pincode, company.country].filter(Boolean).join(" · ")}/><DetailValue label="GSTIN" value={company.gstin}/><DetailValue label="PAN" value={company.pan}/><DetailValue label="Contact number" value={company.contactNumber}/><DetailValue label="Official email" value={company.officialEmail}/><DetailValue label="Invoice heading" value={company.invoiceHeaderName}/></dl>
        <SnapshotDetails snapshot={company} omit={["legalBusinessName", "tradeName", "registeredAddress", "state", "stateCode", "pincode", "country", "gstin", "pan", "contactNumber", "officialEmail", "invoiceHeaderName"]}/>
      </SectionCard>
      <SectionCard title="Customer details" description="Billing and shipping information from the saved invoice snapshots." icon={<UserRound size={17}/>}>
        <dl className="grid gap-3 sm:grid-cols-2"><DetailValue label="Business name" value={customer.businessName}/><DetailValue label="Buyer / contact" value={customer.buyerName}/><DetailValue label="Customer code" value={customer.customerCode}/><DetailValue label="GSTIN" value={customer.gstin}/><DetailValue label="Contact number" value={customer.mobile}/><DetailValue label="Email" value={customer.email}/><DetailValue label="Billing address" value={[customer.billingAddress, customer.city, customer.state, customer.pincode, customer.country].filter(Boolean).join(", ")} className="sm:col-span-2"/><DetailValue label="Shipping address" value={[shipping.address, shipping.city, shipping.state, shipping.pincode, shipping.country].filter(Boolean).join(", ")} className="sm:col-span-2"/><DetailValue label="Shipping contact" value={shipping.contactName}/><DetailValue label="Shipping phone" value={shipping.phone}/></dl>
        <SnapshotDetails snapshot={customer} omit={["businessName", "buyerName", "customerCode", "gstin", "mobile", "email", "billingAddress", "city", "state", "pincode", "country"]}/>
      </SectionCard>
    </div>

    <SectionCard title="Invoice line items" description={`${lineCount} product line${lineCount === 1 ? "" : "s"} · ${totalQuantity.toLocaleString("en-IN")} total units`} icon={<Package size={17}/>} className="p-0">
      {lineCount ? <div className="admin-scrollbar overflow-x-auto"><table className="w-full min-w-[1050px] text-left text-xs"><thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Product</th><th className="px-4 py-3">SKU</th><th className="px-4 py-3">HSN / SAC</th><th className="px-4 py-3 text-right">Quantity</th><th className="px-4 py-3 text-right">Unit price</th><th className="px-4 py-3 text-right">Discount</th><th className="px-4 py-3 text-right">Taxable</th><th className="px-4 py-3 text-right">GST</th><th className="px-4 py-3 text-right">Line total</th></tr></thead><tbody className="divide-y divide-slate-100">{invoice.items.map((item) => <tr key={item.id} className="align-top text-slate-700"><td className="max-w-[320px] px-4 py-3.5"><p className="break-words font-semibold text-slate-900">{displayText(item.productName, "Product unavailable")}</p>{item.description && <p className="mt-1 break-words text-[11px] leading-4 text-slate-500">{item.description}</p>}</td><td className="break-all px-4 py-3.5">{displayText(item.sku, "—")}</td><td className="px-4 py-3.5">{displayText(item.hsnSacCode, "—")}</td><td className="whitespace-nowrap px-4 py-3.5 text-right tabular-nums">{item.quantity} {item.uom || ""}</td><td className="whitespace-nowrap px-4 py-3.5 text-right tabular-nums">{money(item.unitPrice)}</td><td className="whitespace-nowrap px-4 py-3.5 text-right tabular-nums">{money(item.lineDiscount)}</td><td className="whitespace-nowrap px-4 py-3.5 text-right tabular-nums">{money(item.taxableValue)}</td><td className="min-w-40 whitespace-nowrap px-4 py-3.5 text-right tabular-nums">{item.gstRateSnapshot}%<p className="mt-1 text-[10px] text-slate-500">CGST {money(item.cgstAmount)} · SGST {money(item.sgstAmount)} · IGST {money(item.igstAmount)} · Cess {money(item.cessAmount)}</p></td><td className="whitespace-nowrap px-4 py-3.5 text-right font-semibold tabular-nums text-slate-900">{money(item.lineTotal)}</td></tr>)}</tbody></table></div> : <div className="p-6 text-sm text-slate-500">No invoice line items are available.</div>}
    </SectionCard>

    <SectionCard title="Invoice summary" description="Saved invoice totals and settlement values." icon={<Landmark size={17}/>}>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-slate-200 p-4"><h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Subtotal and charges</h3><dl className="mt-3 space-y-2"><TotalsRow label="Taxable subtotal" value={invoice.taxableSubtotal}/><TotalsRow label="Freight" value={invoice.freightTotal}/><TotalsRow label="Packing" value={invoice.packingTotal}/><TotalsRow label="Other charges" value={invoice.otherChargesTotal}/><TotalsRow label="Discount" value={invoice.discountTotal}/><TotalsRow label="Round-off" value={invoice.roundOff}/></dl></div>
        <div className="rounded-lg border border-slate-200 p-4"><h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Tax breakdown</h3><dl className="mt-3 space-y-2"><TotalsRow label="CGST" value={invoice.cgstTotal}/><TotalsRow label="SGST" value={invoice.sgstTotal}/><TotalsRow label="IGST" value={invoice.igstTotal}/><TotalsRow label="Cess" value={invoice.cessTotal}/></dl></div>
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(320px,0.85fr)]"><div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4"><h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Settlement summary</h3><dl className="mt-3 space-y-2"><TotalsRow label="Amount paid" value={invoice.amountPaid}/><TotalsRow label="Credit notes" value={invoice.amountCredited}/><TotalsRow label="Customer credit / refund obligation" value={invoice.customerCreditBalance}/><TotalsRow label="Outstanding balance" value={invoice.outstandingAmount} tone={Number(invoice.outstandingAmount) > 0 ? "text-amber-800" : "text-slate-700"}/></dl></div><div className="flex flex-col justify-center rounded-lg bg-slate-900 px-5 py-4 text-white"><p className="text-xs font-medium text-slate-300">{draft ? "Provisional invoice total" : "Invoice total"}</p><p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl">{money(invoice.grandTotal)}</p><p className="mt-1 text-xs text-slate-300">{draft ? "Not yet issued" : `Invoice ${invoice.invoiceNumber ?? ""}`}</p></div></div>
    </SectionCard>

    {isAdmin && draft && <SectionCard title="Review and issue invoice" description="Confirm statutory supply details and the due date before saving or issuing this draft." icon={<FileCheck2 size={17}/>}>
      <form onSubmit={saveDraft}>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <label className="block text-xs font-semibold text-slate-700">Tax treatment <span className="text-rose-700">*</span><select required className={controlClass} value={treatment} onChange={(event) => setTreatment(event.target.value)}><option value="INTRA_STATE">Intra-state · CGST + SGST</option><option value="INTER_STATE">Inter-state · IGST</option></select><span className="mt-1 block text-[11px] font-normal text-slate-500">Use the professionally determined tax treatment.</span></label>
          <label className="block text-xs font-semibold text-slate-700">Place of supply <span className="text-rose-700">*</span><input required maxLength={150} className={controlClass} value={placeOfSupply} onChange={(event) => setPlaceOfSupply(event.target.value)} placeholder="Enter confirmed place of supply"/></label>
          <label className="block text-xs font-semibold text-slate-700">State code <span className="text-rose-700">*</span><input required inputMode="numeric" pattern="[0-9]{2}" maxLength={2} className={controlClass} value={stateCode} onChange={(event) => setStateCode(event.target.value.replace(/\D/g, "").slice(0, 2))} placeholder="Two digits"/></label>
          <label className="block text-xs font-semibold text-slate-700">Due date<input type="date" className={controlClass} value={dueDate} onChange={(event) => setDueDate(event.target.value)}/></label>
          <label className="flex min-h-11 items-center gap-3 self-end rounded-md border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700"><input type="checkbox" className="size-4 accent-[#9D174D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D]/30" checked={reverseCharge} onChange={(event) => setReverseCharge(event.target.checked)}/><span>Reverse charge applies</span></label>
          {charges.map((charge, index) => <label key={charge.configurationId} className="block text-xs font-semibold text-slate-700">Configured additional charge {index + 1}<span className="relative mt-1.5 block"><span aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-500">₹</span><input type="number" min="0" step="0.01" className={`${controlClass} pl-8`} value={charge.amount} onChange={(event) => setCharges((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, amount: event.target.value } : item))}/></span></label>)}
        </div>
        <div className="mt-4 flex items-start gap-2 rounded-lg border border-sky-100 bg-sky-50 px-3 py-2.5 text-xs leading-5 text-sky-900"><ShieldCheck size={15} className="mt-0.5 shrink-0 text-sky-700"/><p>Issuance checks required company and customer configuration, validates statutory details and stores a private PDF snapshot. The server recalculates the saved draft before assigning an invoice number.</p></div>
        <footer className="mt-5 flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end"><button type="submit" disabled={busy} className={actionClass}>{busy ? <><LoaderCircle size={15} className="animate-spin"/>Saving draft…</> : <><Save size={15}/>Save draft</>}</button><button type="button" disabled={busy} onClick={() => setIssueConfirmOpen(true)} className={primaryClass}><FileCheck2 size={15}/>Issue invoice</button></footer>
      </form>
    </SectionCard>}

    {isAdmin && issued && invoice.status !== "CANCELLED" && <div className="grid gap-4 xl:grid-cols-2">
      <SectionCard title="Record manual payment" description="Record a payment against this issued invoice." icon={<CreditCard size={17}/>}>
        <p className="mb-4 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">Invoice total {money(invoice.grandTotal)} · paid {money(invoice.amountPaid)} · outstanding {money(invoice.outstandingAmount)}</p>
        <form onSubmit={(event) => void recordPayment(event)} className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs font-semibold text-slate-700">Amount received <span className="text-rose-700">*</span><input required type="number" min="0.01" step="0.01" className={controlClass} value={payment.amount} onChange={(event) => setPayment({ ...payment, amount: event.target.value })} placeholder="0.00"/></label>
          <label className="block text-xs font-semibold text-slate-700">Payment date <span className="text-rose-700">*</span><input required type="date" className={controlClass} value={payment.paymentDate} onChange={(event) => setPayment({ ...payment, paymentDate: event.target.value })}/></label>
          <label className="block text-xs font-semibold text-slate-700">Payment method <select className={controlClass} value={payment.mode} onChange={(event) => setPayment({ ...payment, mode: event.target.value })}>{["CASH", "UPI", "BANK_TRANSFER", "CARD", "OTHER"].map((mode) => <option key={mode} value={mode}>{statusLabel(mode)}</option>)}</select></label>
          <label className="block text-xs font-semibold text-slate-700">Transaction reference<input className={controlClass} value={payment.transactionReference} onChange={(event) => setPayment({ ...payment, transactionReference: event.target.value })} placeholder="Optional"/></label>
          <label className="block text-xs font-semibold text-slate-700 sm:col-span-2">Bank / UPI details<input className={controlClass} value={payment.bankDetails} onChange={(event) => setPayment({ ...payment, bankDetails: event.target.value })} placeholder="Optional payment details"/></label>
          <label className="block text-xs font-semibold text-slate-700 sm:col-span-2">Internal remarks<textarea rows={3} className={`${controlClass} h-auto py-2.5`} value={payment.remarks} onChange={(event) => setPayment({ ...payment, remarks: event.target.value })} placeholder="Optional remarks"/></label>
          <div className="sm:col-span-2"><button type="submit" disabled={busy} className={primaryClass}>{busy ? <><LoaderCircle size={15} className="animate-spin"/>Recording payment…</> : <><CreditCard size={15}/>Record payment</>}</button></div>
        </form>
      </SectionCard>
      <SectionCard title="Invoice cancellation" description="Cancellation requires an audit reason. The server blocks cancellation when payment history makes it ineligible." icon={<XCircle size={17}/>}>
        <p className="text-sm leading-6 text-slate-600">Use cancellation only when the invoice is no longer valid. Payment history and other server-side eligibility checks remain enforced.</p><button type="button" disabled={busy} onClick={async () => { const reason = await prompt({ title: "Cancel invoice", description: "This cancels the invoice and records an audit reason. Enter the required cancellation reason.", required: true, multiline: true, confirmText: "Cancel invoice", variant: "destructive" }); if (reason) void act(() => api.post(`/api/invoices/${invoice.id}/cancel`, { reason }), "Invoice cancelled successfully."); }} className="mt-4 inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 text-sm font-semibold text-rose-800 transition hover:bg-rose-100 disabled:opacity-50"><XCircle size={15}/>Cancel invoice</button>
      </SectionCard>
    </div>}

    {isAdmin && issued && <SectionCard title="Create credit note draft" description="Select quantities to credit and provide the required reason. Existing server eligibility and calculations apply." icon={<Receipt size={17}/> }>
      <form onSubmit={(event) => { event.preventDefault(); void act(async () => { const response = await api.post("/api/credit-notes", { invoiceId: invoice.id, reason: creditReason, items: Object.entries(creditQty).filter(([, quantity]) => quantity > 0).map(([invoiceItemId, quantity]) => ({ invoiceItemId, quantity })) }); window.location.href = `/admin/credit-notes/${response.data.item.id}`; }, "Credit note draft created successfully."); }}>
        <label className="block max-w-xl text-xs font-semibold text-slate-700">Credit note reason <span className="text-rose-700">*</span><input required maxLength={500} value={creditReason} onChange={(event) => setCreditReason(event.target.value)} className={controlClass} placeholder="Enter the reason for this credit note"/></label>
        <div className="mt-4 divide-y divide-slate-100 rounded-lg border border-slate-200">{invoice.items.map((item) => <label key={item.id} className="flex flex-col gap-2 px-3 py-3 text-sm sm:flex-row sm:items-center sm:justify-between"><span className="min-w-0"><span className="block break-words font-medium text-slate-800">{displayText(item.productName, "Product unavailable")}</span><span className="mt-0.5 block text-xs text-slate-500">{item.quantity} {item.uom || "units"} issued · {money(item.lineTotal)}</span></span><span className="flex shrink-0 items-center gap-2 text-xs font-medium text-slate-600">Credit quantity<input type="number" min="0" max={item.quantity} step="1" value={creditQty[item.id] ?? 0} onChange={(event) => setCreditQty((current) => ({ ...current, [item.id]: Number(event.target.value) }))} className="h-10 w-24 rounded-md border border-slate-300 bg-white px-2 text-right tabular-nums text-slate-800 outline-none focus:border-[#9D174D] focus:ring-2 focus:ring-[#9D174D]/15"/></span></label>)}</div>
        <div className="mt-4"><button type="submit" disabled={busy} className={actionClass}>{busy ? <><LoaderCircle size={15} className="animate-spin"/>Creating draft…</> : <><Receipt size={15}/>Create credit note draft</>}</button></div>
      </form>
    </SectionCard>}

    <SectionCard title="Payment history" description="Recorded payments and any audited reversals for this invoice." icon={<Wallet size={17}/>}>
      {invoice.payments?.length ? <div className="admin-scrollbar overflow-x-auto"><table className="w-full min-w-[900px] text-left text-xs"><thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-3">Payment date</th><th className="px-3 py-3 text-right">Amount</th><th className="px-3 py-3">Method</th><th className="px-3 py-3">Reference / details</th><th className="px-3 py-3">Recorded by</th><th className="px-3 py-3">Status</th><th className="px-3 py-3">Action</th></tr></thead><tbody className="divide-y divide-slate-100">{invoice.payments.map((item) => <tr key={item.id} className="align-top text-slate-700"><td className="whitespace-nowrap px-3 py-3">{formatDate(item.paymentDate)}<span className="mt-1 block text-[10px] text-slate-400">Recorded {formatDateTime(item.createdAt)}</span></td><td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums">{money(item.amount)}</td><td className="px-3 py-3">{statusLabel(item.mode)}</td><td className="max-w-[260px] px-3 py-3"><p className="break-words">{item.transactionReference || "No transaction reference"}</p>{item.bankDetails && <p className="mt-1 break-words text-[10px] text-slate-500">{item.bankDetails}</p>}{item.remarks && <p className="mt-1 break-words text-[10px] text-slate-500">{item.remarks}</p>}{item.reversalReason && <p className="mt-1 break-words text-[10px] text-rose-700">Reversal reason: {item.reversalReason}</p>}</td><td className="px-3 py-3">{[item.recordedBy?.firstName, item.recordedBy?.lastName].filter(Boolean).join(" ") || "User unavailable"}</td><td className="px-3 py-3"><StatusBadge value={item.status}/></td><td className="px-3 py-3">{isAdmin && item.status === "RECORDED" && <button type="button" disabled={busy} onClick={async () => { const reason = await prompt({ title: "Reverse payment", description: "This reverses the recorded payment. Enter the reason for the audit history.", required: true, multiline: true, confirmText: "Reverse payment", variant: "destructive" }); if (reason) void act(() => api.post(`/api/invoices/payments/${item.id}/reverse`, { reason }), "Payment reversed successfully."); }} className="text-xs font-semibold text-rose-700 underline decoration-rose-300 underline-offset-2 disabled:opacity-50">Reverse with reason</button>}</td></tr>)}</tbody></table></div> : <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/50 px-4 py-5"><p className="text-sm font-semibold text-slate-800">No payments recorded</p><p className="mt-1 text-xs text-slate-500">Recorded payments for this invoice will appear here.</p>{draft && <p className="mt-2 text-xs text-slate-500">Payment recording becomes available after the invoice is issued.</p>}</div>}
    </SectionCard>

    {invoice.creditNotes?.length ? <SectionCard title="Credit note history" description={`${invoice.creditNotes.length} linked credit note${invoice.creditNotes.length === 1 ? "" : "s"}.`} icon={<Receipt size={17}/>}>
      <div className="admin-scrollbar overflow-x-auto"><table className="w-full min-w-[650px] text-left text-xs"><thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-3">Credit note</th><th className="px-3 py-3">Date</th><th className="px-3 py-3">Status</th><th className="px-3 py-3 text-right">Amount</th><th className="px-3 py-3">Action</th></tr></thead><tbody className="divide-y divide-slate-100">{invoice.creditNotes.map((note) => <tr key={note.id}><td className="px-3 py-3 font-semibold text-slate-900">{note.creditNoteNumber ?? "Draft credit note"}</td><td className="px-3 py-3 text-slate-600">{formatDate(note.issueDate ?? note.createdAt)}</td><td className="px-3 py-3"><StatusBadge value={note.status}/></td><td className="px-3 py-3 text-right font-semibold tabular-nums">{money(note.grandTotal)}</td><td className="px-3 py-3"><Link className="font-semibold text-[#9D174D] hover:underline" href={`${isAdmin ? "/admin" : "/sales"}/credit-notes/${note.id}`}>View details</Link></td></tr>)}</tbody></table></div>
    </SectionCard> : null}

    {issued && isAdmin && <SectionCard title="Invoice PDF documents" description="Private stored PDF versions generated from saved invoice snapshots." icon={<FileText size={17}/>}>
      {invoice.documents?.length ? <div className="divide-y divide-slate-100">{invoice.documents.map((document) => <article key={document.id} className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"><div className="flex min-w-0 items-start gap-3"><span className="grid size-9 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-600"><FileText size={16}/></span><div className="min-w-0"><p className="text-sm font-semibold text-slate-800">Version {document.version}</p><p className="mt-1 text-xs text-slate-500">Generated {formatDateTime(document.generatedAt)} · {[document.generatedBy?.firstName, document.generatedBy?.lastName].filter(Boolean).join(" ") || "User unavailable"} · {Number(document.sizeBytes).toLocaleString("en-IN")} bytes</p>{document.reason && <p className="mt-1 break-words text-xs text-slate-500">Reason: {document.reason}</p>}</div></div><div className="flex shrink-0 gap-2"><a className={actionClass} href={`${pdfUrl}?documentId=${document.id}&download=0`} target="_blank" rel="noreferrer"><Eye size={14}/>View</a><a className={actionClass} href={`${pdfUrl}?documentId=${document.id}`}><Download size={14}/>Download</a></div></article>)}</div> : <p className="text-sm text-slate-500">No stored PDF versions are available.</p>}
      {isAdmin && <button type="button" disabled={busy} onClick={async () => { const reason = await prompt({ title: "Regenerate invoice PDF", description: "The new PDF will be created from the saved invoice snapshots. Add a reason for the audit history.", required: true, multiline: true, confirmText: "Regenerate PDF" }); if (reason) void act(() => api.post(`/api/invoices/${invoice.id}/pdf/regenerate`, { reason }), "Invoice PDF regenerated successfully.", "Failed to regenerate invoice PDF."); }} className={`${actionClass} mt-4`}><FileText size={14}/>Regenerate PDF with reason</button>}
    </SectionCard>}

    <SectionCard title="Audit history" description="Original invoice events in the order recorded by the system." icon={<History size={17}/>}>
      {invoice.events?.length ? <ol className="relative ml-4 border-l border-slate-200">{invoice.events.map((event) => <li key={event.id} className="relative pb-5 pl-6 last:pb-0"><span className="absolute -left-[17px] top-0 grid size-8 place-items-center rounded-full border border-slate-200 bg-white text-[#9D174D]">{event.action.includes("ISSU") ? <BadgeCheck size={15}/> : event.action.includes("PAYMENT") ? <CreditCard size={15}/> : event.action.includes("PDF") ? <FileText size={15}/> : event.action.includes("CANCEL") ? <XCircle size={15}/> : <Clock3 size={15}/>}</span><div className="min-w-0 pt-0.5"><div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between"><h3 className="text-sm font-semibold text-slate-800">{humanLabel(event.action.toLowerCase())}</h3><time className="text-[11px] text-slate-500">{formatDateTime(event.createdAt)}</time></div><p className="mt-1 text-xs text-slate-500">{[event.actor?.firstName, event.actor?.lastName].filter(Boolean).join(" ") || "System"}{event.actor?.role ? ` · ${statusLabel(event.actor.role)}` : ""}</p><AuditDetails details={event.details}/></div></li>)}</ol> : <p className="text-sm text-slate-500">No audit events are available.</p>}
    </SectionCard>

    <ConfirmDialog open={issueConfirmOpen} onOpenChange={setIssueConfirmOpen} title="Issue this invoice?" description={`You are about to issue ${invoice.invoiceNumber || "this invoice draft"} for ${customerName} · Dispatch ${displayText(invoice.dispatch?.reference, "Unavailable")} · Order ${displayText(invoice.salesOrder?.orderNumber, "Unavailable")}. Current saved draft total: ${money(invoice.grandTotal)}. The form values will be saved first; the server will revalidate and recalculate before issuing. Issuance assigns a statutory invoice number and creates a private PDF.`} confirmText="Confirm issuance" icon={<FileCheck2 size={18}/>} onConfirm={() => act(saveAndIssue, "Invoice issued successfully.", "Failed to issue invoice.")}/>
  </section>;
}

function TotalsRow({ label, value, tone = "text-slate-800" }: { label: string; value: unknown; tone?: string }) {
  return <div className="flex items-center justify-between gap-4 border-b border-slate-100 py-1.5 last:border-0"><dt className="text-xs text-slate-600">{label}</dt><dd className={`whitespace-nowrap text-right text-xs font-medium tabular-nums ${tone}`}>{money(value)}</dd></div>;
}
