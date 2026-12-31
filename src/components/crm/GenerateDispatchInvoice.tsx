"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, BadgeIndianRupee, Building2, CalendarDays, Check, CircleAlert, FileText, Info, LoaderCircle, MapPin, PackageCheck, Plus, ReceiptText, Truck, UserRound, X } from "lucide-react";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import api from "@/lib/axios";
import { toast } from "sonner";

type PreviewRow = {
  salesOrderItemId: string;
  productName: string;
  sku: string;
  hsnSacCode: string;
  uom: string;
  quantity: number;
  orderedQuantity: number;
  dispatchedQuantity: number;
  previouslyInvoicedQuantity: number;
  invoiceableQuantity: number;
  remainingQuantity: number;
  unitPrice: string | number;
  quotedPriceSnapshot: string | number;
  lineDiscount: string | number;
  taxableValue: string | number;
  gstRateSnapshot: string | number;
  cgstAmount: string | number;
  sgstAmount: string | number;
  igstAmount: string | number;
  cessAmount: string | number;
  lineTotal: string | number;
};
type PreviewCharge = {
  configurationId: string;
  code: string;
  label: string;
  amount: string | number;
  taxableValue: string | number;
  cgstAmount: string | number;
  sgstAmount: string | number;
  igstAmount: string | number;
  cessAmount: string | number;
  total: string | number;
};
type InvoicePreview = {
  rows: PreviewRow[];
  charges: PreviewCharge[];
  totals: Record<string, string | number>;
  dispatch: {
    reference?: string | null;
    dispatchedAt?: string | null;
    salesOrder?: {
      orderNumber?: string | null;
      deliveryAddress?: string | null;
      deliveryCity?: string | null;
      deliveryState?: string | null;
      deliveryPincode?: string | null;
    } | null;
  };
  customer: {
    businessName?: string | null;
    customerCode?: string | null;
    gstin?: string | null;
    businessAddress?: string | null;
    city?: string | null;
    state?: string | null;
    pincode?: string | null;
    deliveryAddress?: string | null;
  };
};
type ChargeConfig = { id: string; label: string; code: string; isTaxable: boolean };
type DispatchSummary = {
  reference?: string | null;
  orderNumber?: string | null;
  customerName?: string | null;
  quantity: number;
  dispatchedAt?: string | null;
};

const fieldClass = "mt-1.5 h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 shadow-sm outline-none transition focus:border-[#9D174D] focus:ring-2 focus:ring-[#9D174D]/15";
const dateLabel = (value?: string | null) => {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(date);
};
const money = (value: unknown) => {
  const amount = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  return Number.isFinite(amount) ? new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount) : "—";
};
const percent = (value: unknown) => {
  const rate = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  return Number.isFinite(rate) ? `${rate.toLocaleString("en-IN", { maximumFractionDigits: 2 })}%` : "—";
};
const apiErrorMessage = (error: unknown, fallback: string) => {
  if (typeof error !== "object" || error === null || !("response" in error)) return fallback;
  const response = (error as { response?: { data?: { error?: unknown } } }).response;
  const apiError = response?.data?.error;
  if (typeof apiError === "string") return apiError;
  if (typeof apiError === "object" && apiError !== null && "message" in apiError && typeof apiError.message === "string") return apiError.message;
  return fallback;
};

function SummaryCell({ label, value, icon }: { label: string; value: ReactNode; icon: ReactNode }) {
  return <div className="flex min-w-0 items-start gap-2.5"><span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-md bg-white text-slate-500">{icon}</span><div className="min-w-0"><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{label}</p><p className="mt-0.5 break-words text-xs font-medium text-slate-800">{value || "Unavailable"}</p></div></div>;
}

function SectionTitle({ icon, title, description }: { icon: ReactNode; title: string; description?: string }) {
  return <div className="flex items-start gap-2.5 border-b border-slate-100 pb-3"><span className="grid size-8 shrink-0 place-items-center rounded-lg bg-rose-50 text-[#9D174D]">{icon}</span><div><h3 className="text-sm font-semibold text-slate-900">{title}</h3>{description && <p className="mt-0.5 text-xs text-slate-500">{description}</p>}</div></div>;
}

function TotalsLine({ label, value, emphasized = false }: { label: string; value: unknown; emphasized?: boolean }) {
  return <div className={`flex items-center justify-between gap-4 ${emphasized ? "border-t border-slate-200 pt-3 text-base font-bold text-slate-900" : "text-xs text-slate-600"}`}><span>{label}</span><span className="min-w-24 text-right font-medium tabular-nums">{money(value)}</span></div>;
}

export default function GenerateDispatchInvoice({
  dispatchId,
  dispatch,
  existingInvoiceId,
}: {
  dispatchId: string;
  dispatch: DispatchSummary;
  existingInvoiceId?: string | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [stage, setStage] = useState<"configure" | "preview">("configure");
  const [treatment, setTreatment] = useState("");
  const [placeOfSupply, setPlaceOfSupply] = useState("");
  const [stateCode, setStateCode] = useState("");
  const [reverseCharge, setReverseCharge] = useState(false);
  const [chargeConfigs, setChargeConfigs] = useState<ChargeConfig[]>([]);
  const [chargeAmounts, setChargeAmounts] = useState<Record<string, string>>({});
  const [chargeLoading, setChargeLoading] = useState(false);
  const [chargeError, setChargeError] = useState(false);
  const [preview, setPreview] = useState<InvoicePreview | null>(null);
  const [previewError, setPreviewError] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const closeModal = useCallback(() => {
    if (busyRef.current) return;
    setOpen(false);
    setStage("configure");
    setTreatment("");
    setPlaceOfSupply("");
    setStateCode("");
    setReverseCharge(false);
    setChargeAmounts({});
    setPreview(null);
    setPreviewError("");
  }, []);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setChargeLoading(true);
    setChargeError(false);
    api.get("/api/admin/settings/charges")
      .then((response) => { if (active) setChargeConfigs(Array.isArray(response.data.items) ? response.data.items.filter((item: ChargeConfig & { isActive?: boolean }) => item.isActive) : []); })
      .catch(() => { if (active) { setChargeConfigs([]); setChargeError(true); } })
      .finally(() => { if (active) setChargeLoading(false); });
    return () => { active = false; };
  }, [open]);

  const charges = Object.entries(chargeAmounts).filter(([, amount]) => amount.trim() !== "").map(([configurationId, amount]) => ({ configurationId, amount }));
  const decision = { dispatchId, treatment, placeOfSupply, stateCode, reverseCharge, charges };

  function openModal() {
    setStage("configure");
    setPreview(null);
    setPreviewError("");
    setOpen(true);
  }

  async function runPreview(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current) return;
    setPreviewError("");
    busyRef.current = true;
    setBusy(true);
    try {
      const response = await api.post("/api/invoices/preview", decision);
      setPreview(response.data.preview as InvoicePreview);
      setStage("preview");
    } catch (error: unknown) {
      const message = apiErrorMessage(error, "Could not preview dispatch invoice.");
      setPreviewError(message);
      toast.error(message);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function createDraft() {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const response = await api.post("/api/invoices", decision);
      toast.success("Invoice draft created.");
      router.push(`/admin/invoices/${response.data.item.id}`);
    } catch (error: unknown) {
      toast.error(apiErrorMessage(error, "Could not create invoice draft."));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  if (existingInvoiceId) return <a className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-[#9D174D] transition hover:border-rose-200 hover:bg-rose-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D]/30" href={`/admin/invoices/${existingInvoiceId}`}><FileText size={14}/>View invoice</a>;

  return <Dialog open={open} onOpenChange={(nextOpen) => { if (nextOpen) openModal(); else closeModal(); }}>
    <DialogTrigger asChild><button type="button" aria-haspopup="dialog" aria-expanded={open} className="inline-flex min-h-9 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-[#9D174D] px-3.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[#83133f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D]/30"><ReceiptText size={14}/>Prepare invoice</button></DialogTrigger>
    <DialogContent className="max-h-[90vh] max-h-[90dvh] w-[calc(100%-1rem)] max-w-[960px] overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 shadow-2xl [&>button:last-of-type]:hidden">
      <form onSubmit={(event) => void runPreview(event)} className="flex min-h-0 max-h-[90vh] max-h-[90dvh] w-full min-w-0 flex-col overflow-hidden">
        <header className="shrink-0 border-b border-slate-200 bg-white px-4 py-4 sm:px-6">
          <div className="flex items-start justify-between gap-4"><div className="flex min-w-0 items-start gap-3"><span className="grid size-11 shrink-0 place-items-center rounded-xl bg-rose-50 text-[#9D174D]"><ReceiptText size={21}/></span><div className="min-w-0"><p className="text-[10px] font-semibold tracking-[.2em] text-[#9D174D]">INVOICE PREPARATION</p><DialogTitle id="dispatch-invoice-title" className="mt-1 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">{stage === "configure" ? "Prepare invoice draft" : "Review invoice preview"}</DialogTitle><DialogDescription className="mt-1 text-sm text-slate-500">{stage === "configure" ? "Review dispatch details and configure the invoice before generating a preview." : "Review the server-calculated amounts before explicitly creating a draft."}</DialogDescription></div></div><DialogClose asChild><button type="button" aria-label="Close invoice preparation" disabled={busy} className="grid size-9 shrink-0 place-items-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 disabled:opacity-50"><X size={18}/></button></DialogClose></div>
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3"><span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ring-1 ring-inset ${stage === "preview" ? "bg-amber-50 text-amber-800 ring-amber-200" : "bg-slate-100 text-slate-600 ring-slate-200"}`}>{stage === "preview" ? "Preview only · not issued" : "Draft not created"}</span><span className="text-xs text-slate-500">One invoice per confirmed dispatch · manual Super Admin action</span></div>
        </header>

        <div className="admin-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 sm:py-5">
          <div className="space-y-4">
            <section className="rounded-xl border border-slate-200 bg-slate-50/80 p-4">
              <div className="mb-3 flex items-center gap-2"><PackageCheck size={16} className="text-slate-600"/><h3 className="text-xs font-semibold uppercase tracking-wide text-slate-700">Selected dispatch</h3></div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <SummaryCell label="Dispatch reference" value={dispatch.reference} icon={<Truck size={14}/>}/>
                <SummaryCell label="Sales order" value={dispatch.orderNumber} icon={<FileText size={14}/>}/>
                <SummaryCell label="Customer" value={dispatch.customerName} icon={<Building2 size={14}/>}/>
                <SummaryCell label="Dispatched quantity" value={`${dispatch.quantity.toLocaleString("en-IN")} units`} icon={<PackageCheck size={14}/>}/>
                <SummaryCell label="Dispatch date" value={dateLabel(dispatch.dispatchedAt)} icon={<CalendarDays size={14}/>}/>
              </div>
            </section>

            {stage === "configure" ? <>
              <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
                <SectionTitle icon={<MapPin size={16}/>} title="Supply and tax details" description="Enter the professionally reviewed statutory supply details. The application does not infer them."/>
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <label className="block min-w-0 text-xs font-semibold text-slate-700">Supply treatment <span className="text-rose-700">*</span><select required disabled={busy} value={treatment} onChange={(event) => { setTreatment(event.target.value); setPreviewError(""); }} className={fieldClass}><option value="">Select supply treatment</option><option value="INTRA_STATE">Intra-state (CGST + SGST)</option><option value="INTER_STATE">Inter-state (IGST)</option></select><span className="mt-1 block text-[11px] font-normal text-slate-500">Choose the applicable tax treatment based on the reviewed place-of-supply determination.</span></label>
                  <label className="block min-w-0 text-xs font-semibold text-slate-700">Place of supply <span className="text-rose-700">*</span><input required disabled={busy} maxLength={150} value={placeOfSupply} onChange={(event) => { setPlaceOfSupply(event.target.value); setPreviewError(""); }} placeholder="Enter the confirmed place of supply" className={fieldClass}/></label>
                  <label className="block min-w-0 text-xs font-semibold text-slate-700">State code <span className="text-rose-700">*</span><input required disabled={busy} inputMode="numeric" pattern="[0-9]{2}" maxLength={2} value={stateCode} onChange={(event) => { setStateCode(event.target.value.replace(/\D/g, "").slice(0, 2)); setPreviewError(""); }} placeholder="Two digits" className={fieldClass}/><span className="mt-1 block text-[11px] font-normal text-slate-500">Enter the two-digit code confirmed for this supply.</span></label>
                  <label className="flex min-h-11 items-center gap-3 self-end rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700"><input type="checkbox" disabled={busy} checked={reverseCharge} onChange={(event) => setReverseCharge(event.target.checked)} className="size-4 accent-[#9D174D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D]/30"/><span>Reverse charge applies</span></label>
                </div>
              </section>

              <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
                <SectionTitle icon={<BadgeIndianRupee size={16}/>} title="Additional charges" description="Optional configured charges are priced and taxed by the existing invoice calculation service."/>
                {chargeLoading ? <p className="mt-4 text-xs text-slate-500">Loading active charge options…</p> : chargeError ? <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"><span>Configured charges could not be loaded. You can retry or continue without optional charges.</span><button type="button" disabled={busy} onClick={() => { setOpen(false); requestAnimationFrame(() => setOpen(true)); }} className="font-semibold underline disabled:opacity-50">Retry</button></div> : chargeConfigs.length === 0 ? <p className="mt-4 text-xs text-slate-500">No active optional charge configurations are available.</p> : <div className="mt-4 grid gap-3 sm:grid-cols-2">{chargeConfigs.map((charge) => <label key={charge.id} className="block min-w-0 text-xs font-semibold text-slate-700">{charge.label}<span className="ml-1 font-normal text-slate-400">{charge.isTaxable ? "· taxable · optional" : "· optional"}</span><span className="relative mt-1.5 block"><span aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-500">₹</span><input aria-label={`${charge.label} amount`} disabled={busy} type="number" min="0" step="0.01" placeholder="Optional amount" value={chargeAmounts[charge.id] ?? ""} onChange={(event) => { setChargeAmounts((current) => ({ ...current, [charge.id]: event.target.value })); setPreviewError(""); }} className={`${fieldClass} pl-8 disabled:bg-slate-100 disabled:text-slate-500`}/></span></label>)}</div>}
              </section>
              <div className="flex items-start gap-2 rounded-lg border border-sky-100 bg-sky-50 px-3 py-2.5 text-xs leading-5 text-sky-900"><Info size={15} className="mt-0.5 shrink-0 text-sky-700"/><p>Invoice quantities, Sales Order prices, HSN/SAC and tax calculations come from the confirmed dispatch, saved order data and active tax configuration. Previewing does not create an invoice.</p></div>
              {previewError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-800">{previewError}</p>}
            </> : preview ? <>
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-5 text-amber-900"><Info size={15} className="mt-0.5 shrink-0"/><p>This is a calculation preview only. No invoice number, issued invoice, payment record or PDF has been created.</p></div>

              <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
                <SectionTitle icon={<UserRound size={16}/>} title="Customer and dispatch information"/>
                <div className="mt-4 grid gap-x-5 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
                  <SummaryCell label="Customer" value={preview.customer.businessName} icon={<Building2 size={14}/>}/>
                  <SummaryCell label="Customer code" value={preview.customer.customerCode} icon={<UserRound size={14}/>}/>
                  <SummaryCell label="GSTIN" value={preview.customer.gstin || "Not provided"} icon={<ReceiptText size={14}/>}/>
                  <SummaryCell label="Dispatch" value={preview.dispatch.reference} icon={<Truck size={14}/>}/>
                  <SummaryCell label="Sales order" value={preview.dispatch.salesOrder?.orderNumber} icon={<FileText size={14}/>}/>
                  <SummaryCell label="Dispatch date" value={dateLabel(preview.dispatch.dispatchedAt)} icon={<CalendarDays size={14}/>}/>
                  <SummaryCell label="Billing address" value={[preview.customer.businessAddress, preview.customer.city, preview.customer.state, preview.customer.pincode].filter(Boolean).join(", ")} icon={<MapPin size={14}/>}/>
                  <SummaryCell label="Shipping address" value={[preview.dispatch.salesOrder?.deliveryAddress || preview.customer.deliveryAddress, preview.dispatch.salesOrder?.deliveryCity, preview.dispatch.salesOrder?.deliveryState, preview.dispatch.salesOrder?.deliveryPincode].filter(Boolean).join(", ") || "Unavailable"} icon={<Truck size={14}/>}/>
                </div>
              </section>

              <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
                <SectionTitle icon={<MapPin size={16}/>} title="Supply and tax configuration"/>
                <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><SummaryCell label="Treatment" value={treatment === "INTRA_STATE" ? "Intra-state · CGST + SGST" : "Inter-state · IGST"} icon={<ReceiptText size={14}/>}/><SummaryCell label="Place of supply" value={placeOfSupply} icon={<MapPin size={14}/>}/><SummaryCell label="State code" value={stateCode} icon={<FileText size={14}/>}/><SummaryCell label="Reverse charge" value={reverseCharge ? "Applies" : "Does not apply"} icon={<Check size={14}/>}/></div>
              </section>

              <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                <div className="border-b border-slate-100 p-4"><SectionTitle icon={<PackageCheck size={16}/>} title="Invoice line items" description={`${preview.rows.length} product line${preview.rows.length === 1 ? "" : "s"} · values returned by the invoice calculation service`}/></div>
                <div className="admin-scrollbar overflow-x-auto"><table className="w-full min-w-[920px] text-left text-xs"><thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-3">Product / SKU · HSN</th><th className="px-3 py-3 text-right">Qty</th><th className="px-3 py-3 text-right">Unit price</th><th className="px-3 py-3 text-right">Discount</th><th className="px-3 py-3 text-right">Taxable</th><th className="px-3 py-3 text-right">GST</th><th className="px-3 py-3 text-right">Line total</th></tr></thead><tbody className="divide-y divide-slate-100">{preview.rows.map((row) => <tr key={row.salesOrderItemId} className="align-top text-slate-700"><td className="max-w-64 px-3 py-3"><p className="font-semibold text-slate-900">{row.productName}</p><p className="mt-0.5 text-[10px] text-slate-500">{row.sku} · HSN {row.hsnSacCode}</p><p className="mt-1 text-[10px] text-slate-400">Ordered {row.orderedQuantity} · dispatched {row.dispatchedQuantity} · prior invoiced {row.previouslyInvoicedQuantity}</p></td><td className="px-3 py-3 text-right tabular-nums">{row.invoiceableQuantity} {row.uom}</td><td className="px-3 py-3 text-right tabular-nums">{money(row.quotedPriceSnapshot ?? row.unitPrice)}</td><td className="px-3 py-3 text-right tabular-nums">{money(row.lineDiscount)}</td><td className="px-3 py-3 text-right tabular-nums">{money(row.taxableValue)}</td><td className="px-3 py-3 text-right tabular-nums">{percent(row.gstRateSnapshot)}<p className="mt-1 whitespace-nowrap text-[10px] text-slate-500">CGST {money(row.cgstAmount)} · SGST {money(row.sgstAmount)} · IGST {money(row.igstAmount)} · Cess {money(row.cessAmount)}</p></td><td className="px-3 py-3 text-right font-semibold tabular-nums text-slate-900">{money(row.lineTotal)}</td></tr>)}</tbody></table></div>
              </section>

              {preview.charges?.length > 0 && <section className="overflow-hidden rounded-xl border border-slate-200 bg-white"><div className="border-b border-slate-100 p-4"><SectionTitle icon={<BadgeIndianRupee size={16}/>} title="Additional charges"/></div><div className="admin-scrollbar overflow-x-auto"><table className="w-full min-w-[780px] text-left text-xs"><thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Charge</th><th className="px-4 py-3 text-right">Entered amount</th><th className="px-4 py-3 text-right">Taxable</th><th className="px-4 py-3 text-right">CGST</th><th className="px-4 py-3 text-right">SGST</th><th className="px-4 py-3 text-right">IGST</th><th className="px-4 py-3 text-right">Cess</th><th className="px-4 py-3 text-right">Total</th></tr></thead><tbody className="divide-y divide-slate-100">{preview.charges.map((charge) => <tr key={charge.configurationId}><td className="px-4 py-3 font-medium text-slate-800">{charge.label}</td><td className="px-4 py-3 text-right tabular-nums">{money(charge.amount)}</td><td className="px-4 py-3 text-right tabular-nums">{money(charge.taxableValue)}</td><td className="px-4 py-3 text-right tabular-nums">{money(charge.cgstAmount)}</td><td className="px-4 py-3 text-right tabular-nums">{money(charge.sgstAmount)}</td><td className="px-4 py-3 text-right tabular-nums">{money(charge.igstAmount)}</td><td className="px-4 py-3 text-right tabular-nums">{money(charge.cessAmount)}</td><td className="px-4 py-3 text-right font-semibold tabular-nums">{money(charge.total)}</td></tr>)}</tbody></table></div></section>}

              <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5">
                <SectionTitle icon={<BadgeIndianRupee size={16}/>} title="Tax breakdown and invoice totals"/>
                <div className="mt-4 grid gap-4 lg:grid-cols-2">
                  <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-4"><p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Tax summary</p><TotalsLine label="Taxable subtotal" value={preview.totals.taxableSubtotal}/><TotalsLine label="CGST" value={preview.totals.cgstTotal}/><TotalsLine label="SGST" value={preview.totals.sgstTotal}/><TotalsLine label="IGST" value={preview.totals.igstTotal}/><TotalsLine label="Cess" value={preview.totals.cessTotal}/></div>
                  <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-4"><p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Invoice total</p><TotalsLine label="Freight" value={preview.totals.freightTotal}/><TotalsLine label="Packing" value={preview.totals.packingTotal}/><TotalsLine label="Other charges" value={preview.totals.otherChargesTotal}/><TotalsLine label="Discount" value={preview.totals.discountTotal}/><TotalsLine label="Round-off" value={preview.totals.roundOff}/><TotalsLine label="Final invoice amount" value={preview.totals.grandTotal} emphasized/></div>
                </div>
              </section>
            </> : <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"><CircleAlert size={18} className="mb-2"/>Preview data is unavailable. Return to configuration and generate a new preview.</div>}
          </div>
        </div>

        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white px-4 py-3 sm:px-6">
          <button type="button" disabled={busy} onClick={stage === "preview" ? () => setStage("configure") : closeModal} className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D]/30 disabled:opacity-50">{stage === "preview" ? <><ArrowLeft size={15}/>Back to configuration</> : "Cancel"}</button>
          {stage === "configure" ? <button type="submit" disabled={busy || chargeLoading} className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#9D174D] px-4 text-sm font-semibold text-white transition hover:bg-[#83133f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D]/30 disabled:cursor-not-allowed disabled:bg-slate-400">{busy ? <><LoaderCircle size={16} className="animate-spin"/>Preparing preview…</> : <><ReceiptText size={16}/>Preview invoice</>}</button> : <button type="button" disabled={busy || !preview} onClick={() => void createDraft()} className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white transition hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/30 disabled:cursor-not-allowed disabled:bg-slate-400">{busy ? <><LoaderCircle size={16} className="animate-spin"/>Creating draft…</> : <><Plus size={16}/>Create invoice draft</>}</button>}
        </footer>
      </form>
    </DialogContent>
  </Dialog>;
}
