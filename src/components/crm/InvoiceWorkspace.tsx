"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import {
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
import GenerateDispatchInvoice from "@/components/crm/GenerateDispatchInvoice";
import InvoiceFilterDrawer from "@/components/crm/InvoiceFilterDrawer";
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
            <div className="flex min-w-0 items-start gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-700"><PackageCheck size={19} /></span><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h2 className="text-base font-semibold text-slate-900">Ready to invoice</h2><span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold tabular-nums text-emerald-800 ring-1 ring-inset ring-emerald-200">{dispatchLoading ? "Loading…" : dispatchError ? "Count unavailable" : `${dispatches.length} shown`}</span></div><p className="mt-1 text-sm text-slate-500">Confirmed dispatches awaiting invoice creation.</p><p className="mt-1 text-xs text-slate-500">Invoice creation is manual, Super Admin only, and limited to one invoice per confirmed dispatch.</p></div></div>
            <label className="relative block w-full shrink-0 sm:max-w-sm"><span className="sr-only">Search dispatch or order, or customer</span><Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input className={`${controlClass} pl-9`} placeholder="Search dispatch, order or customer" value={eligibleQ} onChange={(event) => setEligibleQ(event.target.value)} aria-label="Search dispatches, orders or customers" /></label>
          </div>
          {dispatchLoading ? <div className="px-5 py-10 text-center text-sm text-slate-500"><span className="mx-auto mb-2 block size-5 animate-spin rounded-full border-2 border-slate-200 border-t-[#9D174D]" />Loading dispatches awaiting invoicing…</div> : dispatchError ? <div className="px-5 py-9 text-center"><CircleAlert className="mx-auto text-amber-600" size={21} /><p className="mt-2 text-sm font-semibold text-slate-800">Dispatches could not be loaded</p><p className="mt-1 text-xs text-slate-500">Retry to check confirmed dispatches available for invoice preparation.</p><button type="button" onClick={() => setDispatchRetry((value) => value + 1)} className={`${buttonClass} mt-3`}><RefreshCw size={14} /> Try again</button></div> : dispatches.length === 0 ? <div className="px-5 py-8 text-center"><span className="mx-auto grid size-9 place-items-center rounded-lg bg-slate-100 text-slate-500"><PackageCheck size={17} /></span><p className="mt-2 text-sm font-semibold text-slate-800">{eligibleQ ? "No matching dispatches" : "No dispatches awaiting invoicing"}</p><p className="mt-1 text-xs text-slate-500">{eligibleQ ? "Try another dispatch, order or customer search." : "Eligible confirmed dispatches will appear here when they are ready for invoice creation."}</p></div> : <div className="admin-scrollbar overflow-x-auto"><table className="w-full min-w-[790px] text-left text-sm"><thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3 sm:px-5">Dispatch / order</th><th className="px-4 py-3">Customer</th><th className="px-4 py-3 text-right">Dispatched quantity</th><th className="px-4 py-3">Dispatch date</th><th className="px-4 py-3 text-right sm:px-5">Action</th></tr></thead><tbody className="divide-y divide-slate-100">{dispatches.map((dispatch) => {
            const quantity = (dispatch.items ?? []).reduce((sum, item) => sum + item.quantity, 0);
            return <tr key={dispatch.id} className="transition-colors hover:bg-slate-50/60"><td className="px-4 py-3.5 sm:px-5"><p className="font-semibold text-slate-900">{dispatch.reference || "Dispatch reference unavailable"}</p><p className="mt-0.5 text-xs text-slate-500">Order {dispatch.salesOrder?.orderNumber ?? "unavailable"}</p></td><td className="px-4 py-3.5"><p className="max-w-xs truncate font-medium text-slate-800" title={dispatch.salesOrder?.customer?.businessName ?? undefined}>{dispatch.salesOrder?.customer?.businessName ?? "Customer unavailable"}</p></td><td className="px-4 py-3.5 text-right font-medium tabular-nums text-slate-800">{quantity.toLocaleString("en-IN")} units</td><td className="px-4 py-3.5 text-xs tabular-nums text-slate-600">{dateLabel(dispatch.dispatchedAt)}</td><td className="px-4 py-3.5 text-right sm:px-5"><GenerateDispatchInvoice dispatchId={dispatch.id} dispatch={{ reference: dispatch.reference, orderNumber: dispatch.salesOrder?.orderNumber, customerName: dispatch.salesOrder?.customer?.businessName, quantity, dispatchedAt: dispatch.dispatchedAt }}/></td></tr>;
          })}</tbody></table></div>}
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

export { default as InvoiceDetail } from "@/components/crm/InvoiceDetailWorkspace";
