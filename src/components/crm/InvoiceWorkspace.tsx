"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  FileText,
  PackageCheck,
  RefreshCw,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import api from "@/lib/axios";
import { toast } from "sonner";
import { usePrompt } from "@/components/common/PromptProvider";
import GenerateDispatchInvoice from "@/components/crm/GenerateDispatchInvoice";
import InvoiceFilterDrawer from "@/components/crm/InvoiceFilterDrawer";
type Row = Record<string, any>;
type InvoiceListRow = {
  id: string;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  dueDate: string | null;
  grandTotal: string | number | null;
  amountPaid: string | number | null;
  outstandingAmount: string | number | null;
  status: string | null;
  paymentStatus: string | null;
  customer?: { businessName?: string | null; customerCode?: string | null } | null;
  salesOrder?: { orderNumber?: string | null } | null;
  dispatch?: { reference?: string | null } | null;
  createdBy?: { firstName?: string | null; lastName?: string | null } | null;
};
type EligibleDispatch = {
  id: string;
  reference?: string | null;
  dispatchedAt?: string | null;
  salesOrder?: {
    orderNumber?: string | null;
    customer?: { businessName?: string | null } | null;
  } | null;
  items?: Array<{ quantity: number }> | null;
};

const dateLabel = (value: unknown) => {
  if (typeof value !== "string" || !value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Date unavailable"
    : new Intl.DateTimeFormat("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        timeZone: "Asia/Kolkata",
      }).format(date);
};
const amountValue = (value: unknown) => {
  if (value === null || value === undefined || value === "") return null;
  const numeric = typeof value === "number" ? value : Number(value);
  return Number.isFinite(numeric) ? numeric : null;
};
const safeListMoney = (value: unknown) => {
  const numeric = amountValue(value);
  return numeric === null
    ? "—"
    : new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(numeric);
};
const money = (value: unknown) =>
  `₹${Number(value ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`;
const humanStatus = (value: string | null | undefined) => {
  const labels: Record<string, string> = {
    DRAFT: "Draft",
    ISSUED: "Issued",
    CREDIT_NOTED: "Credit noted",
    CANCELLED: "Cancelled",
    UNPAID: "Unpaid",
    PARTIALLY_PAID: "Partially paid",
    PAID: "Paid",
    OVERDUE: "Overdue",
  };
  return value ? labels[value] ?? value.replaceAll("_", " ") : "Unavailable";
};
const invoiceStatusTone = (value: string | null | undefined) => {
  if (value === "ISSUED") return "bg-blue-50 text-blue-700 ring-blue-200";
  if (value === "CREDIT_NOTED") return "bg-violet-50 text-violet-700 ring-violet-200";
  if (value === "CANCELLED") return "bg-rose-50 text-rose-700 ring-rose-200";
  return "bg-slate-100 text-slate-700 ring-slate-200";
};
const paymentStatusTone = (value: string | null | undefined) => {
  if (value === "PAID") return "bg-emerald-50 text-emerald-700 ring-emerald-200";
  if (value === "OVERDUE") return "bg-rose-50 text-rose-700 ring-rose-200";
  if (value === "PARTIALLY_PAID") return "bg-blue-50 text-blue-700 ring-blue-200";
  return "bg-amber-50 text-amber-800 ring-amber-200";
};
const controlClass =
  "h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-[#9D174D] focus:ring-2 focus:ring-[#9D174D]/15";
const buttonClass =
  "inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D]/30 disabled:cursor-not-allowed disabled:opacity-45";

export function InvoiceWorkspace({ isAdmin }: { isAdmin: boolean }) {
  const [items, setItems] = useState<InvoiceListRow[]>([]);
  const [dispatches, setDispatches] = useState<EligibleDispatch[]>([]);
  const [total, setTotal] = useState(0);
  const [q, setQ] = useState("");
  const [eligibleQ, setEligibleQ] = useState("");
  const [status, setStatus] = useState("");
  const [paymentStatus, setPaymentStatus] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sort, setSort] = useState("createdAt");
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [invoiceLoading, setInvoiceLoading] = useState(true);
  const [invoiceError, setInvoiceError] = useState(false);
  const [invoiceRetry, setInvoiceRetry] = useState(0);
  const [dispatchLoading, setDispatchLoading] = useState(isAdmin);
  const [dispatchError, setDispatchError] = useState(false);
  const [dispatchRetry, setDispatchRetry] = useState(0);
  const [filtersOpen, setFiltersOpen] = useState(false);
  useEffect(() => {
    let active = true;
    setInvoiceLoading(true);
    setInvoiceError(false);
    const query = new URLSearchParams({
      page: String(page),
      pageSize: "20",
      sort,
      ...(q ? { q } : {}),
      ...(status ? { status } : {}),
      ...(paymentStatus ? { paymentStatus } : {}),
      ...(customerId ? { customerId } : {}),
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
    });
    api
      .get(`/api/invoices?${query}`)
      .then((r) => {
        if (!active) return;
        setItems(Array.isArray(r.data.items) ? r.data.items : []);
        setTotal(typeof r.data.total === "number" ? r.data.total : 0);
        setPageCount(Math.max(1, Math.ceil(Number(r.data.total ?? 0) / Number(r.data.pageSize ?? 20))));
      })
      .catch((error) => {
        if (!active) return;
        setInvoiceError(true);
        toast.error(error.response?.data?.error?.message || error.response?.data?.error || "Could not load invoices.");
      })
      .finally(() => { if (active) setInvoiceLoading(false); });
    return () => { active = false; };
  }, [q, status, paymentStatus, customerId, from, to, sort, page, invoiceRetry]);
  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    setDispatchLoading(true);
    setDispatchError(false);
    api
      .get(`/api/invoices/eligible-dispatches${eligibleQ ? `?q=${encodeURIComponent(eligibleQ)}` : ""}`)
      .then((r) => { if (active) setDispatches(Array.isArray(r.data.items) ? r.data.items : []); })
      .catch((error) => {
        if (!active) return;
        setDispatchError(true);
        toast.error(error.response?.data?.error?.message || error.response?.data?.error || "Could not load eligible dispatches.");
      })
      .finally(() => { if (active) setDispatchLoading(false); });
    return () => { active = false; };
  }, [eligibleQ, isAdmin, dispatchRetry]);

  const hasFilters = Boolean(q || status || paymentStatus || customerId || from || to);
  const clearFilters = () => {
    setQ(""); setCustomerId(""); setFrom(""); setTo(""); setStatus(""); setPaymentStatus(""); setSort("createdAt"); setPage(1);
  };
  const resetAdvancedFilters = () => {
    setCustomerId(""); setFrom(""); setTo(""); setSort("createdAt"); setPage(1);
  };
  const activeAdvancedFilterCount =
    [customerId, from, to].filter(Boolean).length + (sort !== "createdAt" ? 1 : 0);

  return (
    <section className="mx-auto max-w-[1500px] space-y-5 pb-8">
      <header className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex items-start gap-4">
          <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-[#9D174D]/[0.08] text-[#9D174D]"><FileText size={22} strokeWidth={1.8} /></span>
          <div><p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#9D174D]">Sales &amp; billing</p><h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">Invoices</h1><p className="mt-1 text-sm text-slate-500">{isAdmin ? "Create and manage dispatch invoices, payments and outstanding balances." : "Review invoices and payment balances for your authorised orders."}</p></div>
        </div>
      </header>
      {isAdmin && (
        <article className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-col gap-4 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div className="flex items-start gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-700"><PackageCheck size={19} /></span><div><h2 className="text-base font-semibold text-slate-900">Confirmed dispatches ready to invoice</h2><p className="mt-1 text-sm text-slate-500">Create invoices for eligible confirmed dispatches. One invoice per confirmed dispatch; creation is manual and Super Admin only.</p></div></div>
            <label className="relative block w-full shrink-0 sm:max-w-xs"><Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input className={`${controlClass} pl-9`} placeholder="Search order or customer" value={eligibleQ} onChange={(event) => setEligibleQ(event.target.value)} aria-label="Search confirmed dispatches by order or customer" /></label>
          </div>
          <div className="divide-y divide-slate-100">
            {dispatchLoading ? <div className="px-5 py-8 text-center text-sm text-slate-500"><span className="mx-auto mb-2 block size-5 animate-spin rounded-full border-2 border-slate-200 border-t-[#9D174D]" />Loading eligible dispatches…</div> : dispatchError ? <div className="px-5 py-8 text-center"><CircleAlert className="mx-auto text-amber-600" size={21} /><p className="mt-2 text-sm font-semibold text-slate-800">Eligible dispatches could not be loaded</p><button onClick={() => setDispatchRetry((value) => value + 1)} className={`${buttonClass} mt-3`}><RefreshCw size={14} /> Try again</button></div> : dispatches.length === 0 ? <div className="px-5 py-8 text-center"><span className="mx-auto grid size-10 place-items-center rounded-xl bg-emerald-50 text-emerald-700"><CheckCircle2 size={19} /></span><p className="mt-2 text-sm font-semibold text-slate-800">{eligibleQ ? "No matching dispatches" : "You’re all caught up."}</p><p className="mt-1 text-sm text-slate-500">{eligibleQ ? "Try another order number or customer name." : "No unbilled confirmed dispatches."}</p></div> : dispatches.map((dispatch) => <article key={dispatch.id} className="px-4 py-4 transition-colors hover:bg-slate-50/50 sm:px-5"><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><div><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Dispatch / order</p><p className="mt-1 break-all text-sm font-semibold text-slate-800">{dispatch.reference || "Dispatch reference unavailable"}</p><p className="mt-0.5 text-xs text-slate-500">Order {dispatch.salesOrder?.orderNumber ?? "unavailable"}</p></div><div><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Customer</p><p className="mt-1 text-sm font-medium text-slate-700">{dispatch.salesOrder?.customer?.businessName ?? "Customer unavailable"}</p></div><div><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Dispatched</p><p className="mt-1 text-sm tabular-nums text-slate-700">{(dispatch.items ?? []).reduce((sum, item) => sum + item.quantity, 0).toLocaleString("en-IN")} units</p><p className="mt-0.5 text-xs text-slate-500">{dateLabel(dispatch.dispatchedAt)}</p></div><div className="flex items-start sm:justify-end"><GenerateDispatchInvoice dispatchId={dispatch.id} /></div></div></article>)}
          </div>
        </article>
      )}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 p-4 sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><h2 className="text-base font-semibold text-slate-900">Invoice register</h2><p className="mt-1 text-sm text-slate-500">Track invoices, payment settlements and outstanding balances.</p></div><p className="text-xs tabular-nums text-slate-500">{invoiceLoading ? "Loading invoices…" : invoiceError ? "Invoice count unavailable" : `${total.toLocaleString("en-IN")} ${hasFilters ? "matching " : ""}${total === 1 ? "invoice" : "invoices"}`}</p></div>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <label className="relative min-w-0 flex-1 sm:min-w-[250px]"><span className="sr-only">Search invoice, order, customer or dispatch</span><Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input className={`${controlClass} pl-9`} placeholder="Search invoice, order, customer or dispatch" value={q} onChange={(event) => { setQ(event.target.value); setPage(1); }} /></label>
            <label className="min-w-0 sm:w-48"><span className="sr-only">Invoice status</span><select className={controlClass} value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}><option value="">All invoice statuses</option>{["DRAFT", "ISSUED", "CREDIT_NOTED", "CANCELLED"].map((value) => <option key={value} value={value}>{humanStatus(value)}</option>)}</select></label>
            <label className="min-w-0 sm:w-48"><span className="sr-only">Payment status</span><select className={controlClass} value={paymentStatus} onChange={(event) => { setPaymentStatus(event.target.value); setPage(1); }}><option value="">All payment statuses</option>{["UNPAID", "PARTIALLY_PAID", "PAID", "OVERDUE"].map((value) => <option key={value} value={value}>{humanStatus(value)}</option>)}</select></label>
            <button type="button" onClick={() => setFiltersOpen(true)} aria-haspopup="dialog" className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 shadow-sm transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D]/30"><SlidersHorizontal size={15} /> Advanced{activeAdvancedFilterCount > 0 && <span className="rounded-full bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-800">{activeAdvancedFilterCount}</span>}</button>
          </div>
        </div>
        <div className="admin-scrollbar overflow-x-auto">
          <table className="w-full min-w-[1280px] text-sm">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3 text-left">Invoice</th><th className="px-4 py-3 text-left">Date</th><th className="px-4 py-3 text-left">Customer</th><th className="px-4 py-3 text-left">Order / Dispatch</th><th className="px-4 py-3 text-right">Amount</th><th className="px-4 py-3 text-right">Paid</th><th className="px-4 py-3 text-right">Outstanding</th><th className="px-4 py-3 text-left">Status</th><th className="px-4 py-3 text-left">Due</th><th className="px-4 py-3 text-left">Created by</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {invoiceLoading ? <tr><td colSpan={10} className="py-12 text-center text-sm text-slate-500"><span className="mx-auto mb-2 block size-5 animate-spin rounded-full border-2 border-slate-200 border-t-[#9D174D]" />Loading invoices…</td></tr> : invoiceError ? <tr><td colSpan={10} className="py-12 text-center"><CircleAlert className="mx-auto text-amber-600" size={21} /><p className="mt-2 text-sm font-semibold text-slate-800">Invoice register could not be loaded</p><button onClick={() => setInvoiceRetry((value) => value + 1)} className={`${buttonClass} mt-3`}><RefreshCw size={14} /> Try again</button></td></tr> : items.length === 0 ? <tr><td colSpan={10} className="py-12 text-center"><span className="mx-auto grid size-10 place-items-center rounded-xl bg-slate-100 text-slate-500"><FileText size={18} /></span><p className="mt-3 text-sm font-semibold text-slate-800">{hasFilters ? "No matching invoices" : "No invoices created yet"}</p><p className="mt-1 text-sm text-slate-500">{hasFilters ? "Adjust or clear your filters to see more invoices." : "Invoices will appear here after an eligible confirmed dispatch is invoiced."}</p>{hasFilters && <button onClick={clearFilters} className={`${buttonClass} mt-3`}>Clear filters</button>}</td></tr> : items.map((invoice) => {
                const outstanding = amountValue(invoice.outstandingAmount);
                const overdue = invoice.paymentStatus === "OVERDUE" && outstanding !== null && outstanding > 0;
                return <tr key={invoice.id} className="transition-colors hover:bg-slate-50/70">
                  <td className="max-w-[210px] px-4 py-3.5"><Link className="break-all font-semibold text-[#9D174D] hover:text-[#7f123e] hover:underline focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D]/30" href={`${isAdmin ? "/admin" : "/sales"}/invoices/${invoice.id}`}>{invoice.invoiceNumber ?? "Draft"}</Link></td>
                  <td className="whitespace-nowrap px-4 py-3.5 text-slate-600">{dateLabel(invoice.invoiceDate)}</td>
                  <td className="max-w-[200px] px-4 py-3.5"><p className="break-words font-medium text-slate-800">{invoice.customer?.businessName ?? "Customer unavailable"}</p>{invoice.customer?.customerCode && <p className="mt-0.5 text-xs text-slate-500">{invoice.customer.customerCode}</p>}</td>
                  <td className="px-4 py-3.5"><p className="whitespace-nowrap font-medium text-slate-800">{invoice.salesOrder?.orderNumber ?? "Order unavailable"}</p><p className="mt-0.5 whitespace-nowrap text-xs text-slate-500">{invoice.dispatch?.reference ?? "Dispatch unavailable"}</p></td>
                  <td className="whitespace-nowrap px-4 py-3.5 text-right font-semibold tabular-nums text-slate-900">{safeListMoney(invoice.grandTotal)}</td>
                  <td className="whitespace-nowrap px-4 py-3.5 text-right tabular-nums text-emerald-700">{safeListMoney(invoice.amountPaid)}</td>
                  <td className={`whitespace-nowrap px-4 py-3.5 text-right font-medium tabular-nums ${outstanding === null || outstanding === 0 ? "text-slate-500" : overdue ? "text-rose-700" : "text-amber-700"}`}>{safeListMoney(invoice.outstandingAmount)}</td>
                  <td className="px-4 py-3.5"><div className="flex min-w-[125px] flex-col items-start gap-1.5"><span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[10px] font-semibold ring-1 ring-inset ${invoiceStatusTone(invoice.status)}`}>{humanStatus(invoice.status)}</span><span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[10px] font-semibold ring-1 ring-inset ${paymentStatusTone(invoice.paymentStatus)}`}>{humanStatus(invoice.paymentStatus)}</span></div></td>
                  <td className={`whitespace-nowrap px-4 py-3.5 ${overdue ? "font-medium text-rose-700" : "text-slate-600"}`}>{dateLabel(invoice.dueDate)}</td>
                  <td className="whitespace-nowrap px-4 py-3.5 text-slate-600">{[invoice.createdBy?.firstName, invoice.createdBy?.lastName].filter(Boolean).join(" ") || "User unavailable"}</td>
                </tr>;
              })}
            </tbody>
          </table>
        </div>
        <footer className="flex flex-col gap-3 border-t border-slate-200 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5"><p className="text-xs text-slate-500">{invoiceLoading || invoiceError ? "" : `Page ${page} of ${pageCount} · ${total.toLocaleString("en-IN")} total matching records`}</p><div className="flex justify-end gap-2"><button aria-label="Previous invoice page" disabled={page <= 1 || invoiceLoading} onClick={() => setPage(page - 1)} className={buttonClass}><ChevronLeft size={15} /> Previous</button><button aria-label="Next invoice page" disabled={page >= pageCount || invoiceLoading} onClick={() => setPage(page + 1)} className={buttonClass}>Next <ChevronRight size={15} /></button></div></footer>
      </section>
      <InvoiceFilterDrawer
        open={filtersOpen}
        onOpenChange={setFiltersOpen}
        customerId={customerId}
        from={from}
        to={to}
        sort={sort}
        onCustomerIdChange={(value) => { setCustomerId(value); setPage(1); }}
        onFromChange={(value) => { setFrom(value); setPage(1); }}
        onToChange={(value) => { setTo(value); setPage(1); }}
        onSortChange={(value) => setSort(value)}
        onReset={resetAdvancedFilters}
        activeCount={activeAdvancedFilterCount}
      />
    </section>
  );
}

export function InvoiceDetail({ isAdmin }: { isAdmin: boolean }) {
  const prompt = usePrompt();
  const params = useParams<{ id: string }>();
  const [invoice, setInvoice] = useState<Row | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [treatment, setTreatment] = useState("INTRA_STATE");
  const [placeOfSupply, setPlaceOfSupply] = useState("");
  const [stateCode, setStateCode] = useState("");
  const [reverseCharge, setReverseCharge] = useState(false);
  const [charges, setCharges] = useState<any[]>([]);
  const [dueDate, setDueDate] = useState("");
  const [payment, setPayment] = useState({
    amount: "",
    paymentDate: new Date().toISOString().slice(0, 10),
    mode: "BANK_TRANSFER",
    transactionReference: "",
    bankDetails: "",
    remarks: "",
  });
  const [paymentKey, setPaymentKey] = useState("");
  const [creditReason, setCreditReason] = useState("");
  const [creditQty, setCreditQty] = useState<Record<string, number>>({});
  async function load() {
    try {
      const r = await api.get(`/api/invoices/${params.id}`);
      setInvoice(r.data.item);
      setTreatment(r.data.item.supplyTreatment);
      setPlaceOfSupply(r.data.item.placeOfSupply ?? "");
      setStateCode(r.data.item.stateCode ?? "");
      setReverseCharge(r.data.item.reverseCharge);
      setCharges(
        (r.data.item.chargesSnapshot ?? []).map((x: any) => ({
          configurationId: x.configurationId,
          amount: x.amount,
        })),
      );
      setDueDate(r.data.item.dueDate?.slice(0, 10) ?? "");
    } catch (e: any) {
      setError(e.response?.data?.error || "Unable to load invoice.");
    }
  }
  useEffect(() => {
    void load();
  }, [params.id]);
  async function act(task: () => Promise<any>, successMessage?: string, failureMessage = "Invoice action failed.") {
    setBusy(true);
    setError("");
    try {
      await task();
      await load();
      if (successMessage) toast.success(successMessage);
    } catch (e: any) {
      toast.error(e.response?.data?.error?.message || e.response?.data?.error || failureMessage);
    } finally {
      setBusy(false);
    }
  }
  async function recordPayment() {
    const key = paymentKey || crypto.randomUUID();
    if (!paymentKey) setPaymentKey(key);
    setBusy(true);
    setError("");
    try {
      await api.post(`/api/invoices/${params.id}/payments`, {
        ...payment,
        idempotencyKey: key,
      });
      toast.success("Payment recorded successfully.");
      setPaymentKey(crypto.randomUUID());
      setPayment({
        ...payment,
        amount: "",
        transactionReference: "",
        remarks: "",
      });
      await load();
    } catch (e: any) {
      toast.error(e.response?.data?.error?.message || e.response?.data?.error || "Payment could not be recorded.");
    } finally {
      setBusy(false);
    }
  }
  async function saveAndIssue() {
    await api.patch(`/api/invoices/${params.id}`, {
      treatment,
      placeOfSupply,
      stateCode,
      reverseCharge,
      charges,
      dueDate: dueDate || null,
    });
    await api.post(`/api/invoices/${params.id}/issue`, {});
  }
  if (!invoice) return <p>{error || "Loading invoice…"}</p>;
  const company = invoice.companySnapshot ?? {};
  const customer = invoice.customerSnapshot ?? {};
  const issued = ["ISSUED", "CREDIT_NOTED"].includes(invoice.status);
  return (
    <section className="mx-auto max-w-6xl space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            className="text-sm underline"
            href={`${isAdmin ? "/admin" : "/sales"}/invoices`}
          >
            Invoices
          </Link>
          <h2 className="mt-1 text-2xl font-semibold">
            {invoice.invoiceNumber ?? "Invoice draft"}
          </h2>
          <p className="text-sm text-slate-500">
            {invoice.status} · {invoice.paymentStatus} ·{" "}
            {invoice.dispatch.reference} · {invoice.salesOrder.orderNumber}
          </p>
        </div>
        {issued && (
          <div className="flex gap-2">
            <a
              className="rounded border border-slate-300 px-3 py-2 text-sm"
              href={`/api/invoices/${invoice.id}/pdf?download=0`}
              target="_blank"
            >
              View PDF
            </a>
            <a
              className="rounded border border-slate-300 px-3 py-2 text-sm"
              href={`/api/invoices/${invoice.id}/pdf?download=0`}
              target="_blank"
              onClick={(e) => {
                e.preventDefault();
                const w = window.open(
                  `/api/invoices/${invoice.id}/pdf?download=0`,
                  "_blank",
                );
                w?.addEventListener("load", () => w.print());
              }}
            >
              Print
            </a>
            <a
              className="rounded bg-[#9D174D] px-3 py-2 text-sm text-white"
              href={`/api/invoices/${invoice.id}/pdf`}
            >
              Download PDF
            </a>
          </div>
        )}
      </header>
      {error && (
        <p
          role="alert"
          className="rounded bg-rose-50 p-3 text-sm text-rose-700"
        >
          {error}
        </p>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <article className="rounded border border-slate-300 bg-white p-4">
          <h3 className="font-semibold">Company snapshot</h3>
          <p>{company.legalBusinessName}</p>
          <p className="text-sm">{company.registeredAddress}</p>
          <p className="text-sm">
            GSTIN {company.gstin} · PAN {company.pan}
          </p>
        </article>
        <article className="rounded border border-slate-300 bg-white p-4">
          <h3 className="font-semibold">Bill to / ship to</h3>
          <p>
            {customer.businessName} · {customer.buyerName}
          </p>
          <p className="text-sm">
            {customer.billingAddress}, {customer.city}, {customer.state}{" "}
            {customer.pincode}
          </p>
          <p className="text-sm">
            GSTIN {customer.gstin || "—"} · {customer.mobile}
          </p>
          <p className="text-sm">
            Shipping: {invoice.shippingSnapshot?.address}
          </p>
        </article>
      </div>
      <div className="overflow-x-auto rounded border border-slate-300 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs">
            <tr>
              {[
                "Product",
                "SKU",
                "HSN",
                "Qty",
                "Unit price",
                "Discount",
                "Taxable",
                "GST",
                "Total",
              ].map((x) => (
                <th key={x} className="p-3">
                  {x}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {invoice.items.map((x: Row) => (
              <tr key={x.id} className="border-t border-slate-300">
                <td className="p-3">
                  {x.productName}
                  <div className="text-xs text-slate-500">{x.description}</div>
                </td>
                <td className="p-3">{x.sku}</td>
                <td className="p-3">{x.hsnSacCode}</td>
                <td className="p-3">
                  {x.quantity} {x.uom}
                </td>
                <td className="p-3">{money(x.unitPrice)}</td>
                <td className="p-3">{money(x.lineDiscount)}</td>
                <td className="p-3">{money(x.taxableValue)}</td>
                <td className="p-3">{x.gstRateSnapshot}%</td>
                <td className="p-3">{money(x.lineTotal)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <article className="ml-auto max-w-md space-y-1 rounded border border-slate-300 bg-white p-4 text-sm">
        <p>Taxable subtotal {money(invoice.taxableSubtotal)}</p>
        <p>
          CGST {money(invoice.cgstTotal)} · SGST {money(invoice.sgstTotal)} ·
          IGST {money(invoice.igstTotal)} · Cess {money(invoice.cessTotal)}
        </p>
        <p>
          Freight {money(invoice.freightTotal)} · Packing{" "}
          {money(invoice.packingTotal)} · Other{" "}
          {money(invoice.otherChargesTotal)}
        </p>
        <p>
          Discount {money(invoice.discountTotal)} · Round-off{" "}
          {money(invoice.roundOff)}
        </p>
        <p className="border-t border-slate-300 pt-2 text-base font-semibold">
          Invoice total {money(invoice.grandTotal)}
        </p>
        <p>
          Paid {money(invoice.amountPaid)} · Credit notes{" "}
          {money(invoice.amountCredited)}
        </p>
        <p className="font-medium">
          Outstanding {money(invoice.outstandingAmount)}
        </p>
        {Number(invoice.customerCreditBalance) > 0 && (
          <p className="text-amber-800">
            Customer credit / refund obligation:{" "}
            {money(invoice.customerCreditBalance)}
          </p>
        )}
      </article>
      {isAdmin && invoice.status === "DRAFT" && (
        <article className="rounded border border-slate-300 bg-white p-4">
          <h3 className="font-semibold">Review and issue draft</h3>
          <div className="mt-3 flex flex-wrap gap-3">
            <label className="text-sm">
              Tax treatment
              <select
                className="mt-1 block rounded border border-slate-300 p-2 bg-white"
                value={treatment}
                onChange={(e) => setTreatment(e.target.value)}
              >
                <option value="INTRA_STATE">Intra-state</option>
                <option value="INTER_STATE">Inter-state</option>
              </select>
            </label>
            <label className="text-sm">
              Place of supply
              <input
                className="mt-1 block rounded border border-slate-300 p-2 bg-white"
                value={placeOfSupply}
                onChange={(e) => setPlaceOfSupply(e.target.value)}
              />
            </label>
            <label className="text-sm">
              State code
              <input
                maxLength={2}
                className="mt-1 block w-24 rounded border border-slate-300 p-2 bg-white"
                value={stateCode}
                onChange={(e) => setStateCode(e.target.value)}
              />
            </label>
            <label className="text-sm">
              Due date
              <input
                type="date"
                className="mt-1 block rounded border border-slate-300 p-2 bg-white"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={reverseCharge}
                onChange={(e) => setReverseCharge(e.target.checked)}
              />
              Reverse charge
            </label>
            <button
              disabled={busy}
              onClick={() =>
                void act(() =>
                  api.patch(`/api/invoices/${invoice.id}`, {
                    treatment,
                    placeOfSupply,
                    stateCode,
                    reverseCharge,
                    charges,
                    dueDate: dueDate || null,
                  }), "Invoice draft saved successfully.",
                )
              }
              className="self-end rounded border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              Save draft
            </button>
            <button
              disabled={busy}
              onClick={() => void act(saveAndIssue, "Invoice issued successfully.", "Failed to issue invoice.")}
              className="self-end rounded bg-emerald-700 px-3 py-2 text-sm text-white"
            >
              Issue invoice
            </button>
          </div>
          {charges.map((c: any, i: number) => (
            <label
              key={c.configurationId}
              className="mr-3 mt-3 inline-block text-sm"
            >
              Configured charge {i + 1}
              <input
                type="number"
                min="0"
                step="0.01"
                className="mt-1 block rounded border border-slate-300 p-2"
                value={c.amount}
                onChange={(e) =>
                  setCharges(
                    charges.map((item: any, idx: number) =>
                      idx === i ? { ...item, amount: e.target.value } : item,
                    ),
                  )
                }
              />
            </label>
          ))}
          <p className="mt-2 text-xs text-slate-500">
            Issuance checks required company/customer configuration and
            preserves this version as a private PDF snapshot.
          </p>
        </article>
      )}
      {isAdmin && issued && invoice.status !== "CANCELLED" && (
        <article className="grid gap-4 rounded border border-slate-300 bg-white p-4 md:grid-cols-2">
          <div>
            <h3 className="font-semibold">Record manual payment</h3>
            <p className="mt-1 text-xs text-slate-500">
              Invoice {money(invoice.grandTotal)} · paid{" "}
              {money(invoice.amountPaid)} · outstanding{" "}
              {money(invoice.outstandingAmount)}
            </p>
            <div className="mt-2 grid gap-2">
              <input
                aria-label="Amount received"
                placeholder="Amount received"
                type="number"
                min="0.01"
                step="0.01"
                value={payment.amount}
                onChange={(e) =>
                  setPayment({ ...payment, amount: e.target.value })
                }
                className="rounded border border-slate-300 p-2 bg-white"
              />
              <input
                aria-label="Payment date"
                type="date"
                value={payment.paymentDate}
                onChange={(e) =>
                  setPayment({ ...payment, paymentDate: e.target.value })
                }
                className="rounded border border-slate-300 p-2 bg-white"
              />
              <select
                value={payment.mode}
                onChange={(e) =>
                  setPayment({ ...payment, mode: e.target.value })
                }
                className="rounded border border-slate-300 p-2 bg-white"
              >
                {["CASH", "UPI", "BANK_TRANSFER", "CARD", "OTHER"].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
              <input
                placeholder="Transaction reference (optional)"
                value={payment.transactionReference}
                onChange={(e) =>
                  setPayment({
                    ...payment,
                    transactionReference: e.target.value,
                  })
                }
                className="rounded border border-slate-300 p-2 bg-white"
              />
              <input
                placeholder="Bank / UPI details (optional)"
                value={payment.bankDetails}
                onChange={(e) =>
                  setPayment({ ...payment, bankDetails: e.target.value })
                }
                className="rounded border border-slate-300 p-2 bg-white"
              />
              <textarea
                placeholder="Internal remarks"
                value={payment.remarks}
                onChange={(e) =>
                  setPayment({ ...payment, remarks: e.target.value })
                }
                className="rounded border border-slate-300 p-2 bg-white"
              />
              <button
                disabled={busy}
                onClick={() => void recordPayment()}
                className="rounded bg-[#9D174D] px-3 py-2 text-sm text-white"
              >
                Record Payment
              </button>
            </div>
          </div>
          <div>
            <h3 className="font-semibold">Cancel invoice</h3>
            <p className="mt-2 text-sm text-slate-500">
              Cancellation requires a reason. Invoices with payment history are
              blocked.
            </p>
            <button
              disabled={busy}
              onClick={async () => {
                const reason = await prompt({ title: "Cancel invoice", description: "This cancels the invoice and records an audit reason. Enter the required cancellation reason.", required: true, multiline: true, confirmText: "Cancel invoice", variant: "destructive" });
                if (reason)
                  void act(
                    () => api.post(`/api/invoices/${invoice.id}/cancel`, { reason }),
                    "Invoice cancelled successfully.",
                  );
              }}
              className="mt-2 rounded border border-rose-300 px-3 py-2 text-sm text-rose-700"
            >
              Cancel invoice
            </button>
          </div>
        </article>
      )}
      {isAdmin && issued && (
        <article className="rounded border border-slate-300 bg-white p-4">
          <h3 className="font-semibold">Create credit note draft</h3>
          <input
            placeholder="Reason"
            value={creditReason}
            onChange={(e) => setCreditReason(e.target.value)}
            className="mt-2 w-full max-w-lg rounded border border-slate-300 p-2 bg-white"
          />
          <div className="mt-2 space-y-2">
            {invoice.items.map((x: Row) => (
              <label
                key={x.id}
                className="flex items-center justify-between gap-3 text-sm"
              >
                {x.productName} · {x.quantity} issued pieces
                <input
                  type="number"
                  min="0"
                  max={x.quantity}
                  value={creditQty[x.id] ?? 0}
                  onChange={(e) =>
                    setCreditQty({
                      ...creditQty,
                      [x.id]: Number(e.target.value),
                    })
                  }
                  className="w-28 rounded border border-slate-300 p-2 bg-white"
                />
              </label>
            ))}
          </div>
          <button
            disabled={busy}
            onClick={() =>
              void act(async () => {
                const r = await api.post("/api/credit-notes", {
                  invoiceId: invoice.id,
                  reason: creditReason,
                  items: Object.entries(creditQty)
                    .filter(([, quantity]) => quantity > 0)
                    .map(([invoiceItemId, quantity]) => ({
                      invoiceItemId,
                      quantity,
                    })),
                });
                window.location.href = `/admin/credit-notes/${r.data.item.id}`;
              }, "Credit note draft created successfully.")
            }
            className="mt-3 rounded border border-slate-300 px-3 py-2 text-sm"
          >
            Create credit note draft
          </button>
        </article>
      )}
      <article className="rounded border border-slate-300 bg-white p-4">
        <h3 className="font-semibold">Payment history</h3>
        {invoice.payments?.length ? (
          invoice.payments.map((p: Row) => (
            <div key={p.id} className="mt-3 border-t border-slate-300 pt-3 text-sm">
              <p>
                {new Date(p.paymentDate).toLocaleDateString()} ·{" "}
                {money(p.amount)} · {p.mode} · {p.status} ·{" "}
                {p.recordedBy.firstName} {p.recordedBy.lastName} · recorded{" "}
                {new Date(p.createdAt).toLocaleString()}
              </p>
              <p className="text-xs text-slate-500">
                {p.transactionReference || "No reference"} ·{" "}
                {p.bankDetails || ""} · {p.remarks || ""}
                {p.reversalReason ? ` · Reversal: ${p.reversalReason}` : ""}
              </p>
              {isAdmin && p.status === "RECORDED" && (
                <button
                  onClick={async () => {
                    const reason = await prompt({ title: "Reverse payment", description: "This reverses the recorded payment. Enter the reason for the audit history.", required: true, multiline: true, confirmText: "Reverse payment", variant: "destructive" });
                    if (reason)
                      void act(
                        () => api.post(`/api/invoices/payments/${p.id}/reverse`, { reason }),
                        "Payment reversed successfully.",
                      );
                  }}
                  className="mt-1 text-xs text-rose-700 underline"
                >
                  Reverse with reason
                </button>
              )}
            </div>
          ))
        ) : (
          <p className="mt-2 text-sm text-slate-500">No payments recorded.</p>
        )}
      </article>
      {invoice.creditNotes?.length > 0 && (
        <article className="rounded border border-slate-300 bg-white p-4">
          <h3 className="font-semibold">Credit note history</h3>
          {invoice.creditNotes.map((c: Row) => (
            <p key={c.id} className="mt-2 text-sm">
              <Link
                className="underline"
                href={`${isAdmin ? "/admin" : "/sales"}/credit-notes/${c.id}`}
              >
                {c.creditNoteNumber ?? "Draft credit note"}
              </Link>{" "}
              · {c.status} · {money(c.grandTotal)}
            </p>
          ))}
        </article>
      )}
      {issued && (
        <article className="rounded border border-slate-300 bg-white p-4">
          <h3 className="font-semibold">Stored PDF versions</h3>
          {invoice.documents?.map((doc: Row) => (
            <p key={doc.id} className="mt-2 text-sm">
              Version {doc.version} ·{" "}
              {new Date(doc.generatedAt).toLocaleString()} ·{" "}
              {doc.generatedBy.firstName} {doc.generatedBy.lastName} ·{" "}
              {doc.sizeBytes.toLocaleString()} bytes ·{" "}
              <a
                className="underline"
                href={`/api/invoices/${invoice.id}/pdf?documentId=${doc.id}&download=0`}
                target="_blank"
              >
                View
              </a>
              {" · "}
              <a
                className="underline"
                href={`/api/invoices/${invoice.id}/pdf?documentId=${doc.id}`}
              >
                Download
              </a>
            </p>
          ))}
          {isAdmin && (
            <button
              onClick={async () => {
                const reason = await prompt({ title: "Regenerate invoice PDF", description: "The new PDF will be created from the saved invoice snapshots. Add a reason for the audit history.", required: true, multiline: true });
                if (reason)
                  void act(() =>
                    api.post(`/api/invoices/${invoice.id}/pdf/regenerate`, {
                      reason,
                    }),
                    "Invoice PDF regenerated successfully.", "Failed to regenerate invoice PDF.");
              }}
              className="mt-2 rounded border border-slate-300 px-3 py-2 text-sm"
            >
              Regenerate PDF with reason
            </button>
          )}
        </article>
      )}
      <article className="rounded border border-slate-300 bg-white p-4">
        <h3 className="font-semibold">Audit history</h3>
        {invoice.events?.map((e: Row) => (
          <p key={e.id} className="mt-2 text-sm">
            {new Date(e.createdAt).toLocaleString()} ·{" "}
            {e.action.replaceAll("_", " ")} · {e.actor.firstName}{" "}
            {e.actor.lastName}
          </p>
        ))}
      </article>
    </section>
  );
}
