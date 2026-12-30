"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import api from "@/lib/axios";
import { toast } from "sonner";

type Preview = {
  rows: Array<any>;
  totals: Record<string, string>;
  dispatch: any;
  customer: any;
};
export default function GenerateDispatchInvoice({
  dispatchId,
  existingInvoiceId,
}: {
  dispatchId: string;
  existingInvoiceId?: string | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [treatment, setTreatment] = useState("");
  const [placeOfSupply, setPlaceOfSupply] = useState("");
  const [stateCode, setStateCode] = useState("");
  const [reverseCharge, setReverseCharge] = useState(false);
  const [chargeConfigs, setChargeConfigs] = useState<any[]>([]);
  const [chargeAmounts, setChargeAmounts] = useState<Record<string, string>>(
    {},
  );
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open)
      api
        .get("/api/admin/settings/charges")
        .then((r) =>
          setChargeConfigs(r.data.items.filter((x: any) => x.isActive)),
        )
        .catch(() => setChargeConfigs([]));
  }, [open]);
  const charges = Object.entries(chargeAmounts)
    .filter(([, amount]) => amount.trim() !== "")
    .map(([configurationId, amount]) => ({ configurationId, amount }));
  const decision = {
    dispatchId,
    treatment,
    placeOfSupply,
    stateCode,
    reverseCharge,
    charges,
  };

  async function runPreview() {
    setPreview(null);
    if (!treatment) return toast.error("Select the authorized place-of-supply tax treatment.");
    if (!placeOfSupply.trim() || !/^\d{2}$/.test(stateCode)) return toast.error("Enter the professionally determined place of supply and two-digit state code.");
    setBusy(true);
    try {
      const r = await api.post("/api/invoices/preview", decision);
      setPreview(r.data.preview);
    } catch (e: any) {
      toast.error(e.response?.data?.error?.message || e.response?.data?.error || "Could not preview dispatch invoice.");
    } finally {
      setBusy(false);
    }
  }

  async function createDraft() {
    setBusy(true);
    try {
      const r = await api.post("/api/invoices", decision);
      router.push(`/admin/invoices/${r.data.item.id}`);
    } catch (e: any) {
      toast.error(e.response?.data?.error?.message || e.response?.data?.error || "Could not create invoice draft.");
    } finally {
      setBusy(false);
    }
  }

  if (existingInvoiceId)
    return (
      <a
        className="inline-flex min-h-9 items-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-[#9D174D] transition hover:border-rose-200 hover:bg-rose-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D]/30"
        href={`/admin/invoices/${existingInvoiceId}`}
      >
        View invoice
      </a>
    );
  return (
    <div className="w-full">
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="inline-flex min-h-9 items-center justify-center rounded-lg border border-[#9D174D]/25 bg-white px-3 text-xs font-semibold text-[#9D174D] shadow-sm transition hover:bg-rose-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D]/30"
      >
        {open ? "Close invoice preview" : "Prepare invoice draft"}
      </button>
      {open && (
        <div className="admin-scrollbar mt-3 max-h-[70vh] overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5">
          <p className="font-semibold text-slate-900">Dispatch invoice preview</p>
          <p className="mt-1 max-w-3xl text-xs leading-5 text-slate-500">
            Invoice quantities and quoted prices come from the confirmed
            dispatch and Sales Order. Enter professionally reviewed
            place-of-supply details; the application does not infer statutory
            treatment.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <label className="text-xs font-semibold text-slate-700">
              Supply treatment
              <select
                value={treatment}
                onChange={(e) => setTreatment(e.target.value)}
                className="mt-1.5 block h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-800 shadow-sm outline-none focus:border-[#9D174D] focus:ring-2 focus:ring-[#9D174D]/15"
              >
                <option value="">Select treatment</option>
                <option value="INTRA_STATE">Intra-state (CGST + SGST)</option>
                <option value="INTER_STATE">Inter-state (IGST)</option>
              </select>
            </label>
            <label className="text-xs font-semibold text-slate-700">
              Place of supply
              <input
                value={placeOfSupply}
                onChange={(e) => setPlaceOfSupply(e.target.value)}
                className="mt-1.5 block h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-800 shadow-sm outline-none focus:border-[#9D174D] focus:ring-2 focus:ring-[#9D174D]/15"
              />
            </label>
            <label className="text-xs font-semibold text-slate-700">
              State code
              <input
                maxLength={2}
                value={stateCode}
                onChange={(e) => setStateCode(e.target.value)}
                className="mt-1.5 block h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-800 shadow-sm outline-none focus:border-[#9D174D] focus:ring-2 focus:ring-[#9D174D]/15"
              />
            </label>
            <label className="flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={reverseCharge}
                onChange={(e) => setReverseCharge(e.target.checked)}
                className="size-4 accent-[#9D174D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D]/30"
              />
              Reverse charge
            </label>
            <button
              disabled={busy}
              onClick={() => void runPreview()}
              className="min-h-10 rounded-lg bg-[#9D174D] px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-[#861440] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D]/30 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy ? "Loading…" : "Preview"}
            </button>
          </div>
          {chargeConfigs.length > 0 && (
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {chargeConfigs.map((c: any) => (
                <label key={c.id} className="rounded-lg border border-slate-200 bg-white p-3 text-xs font-semibold text-slate-700">
                  {c.label}
                  {c.isTaxable ? " (taxable)" : ""}
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Optional amount"
                    value={chargeAmounts[c.id] ?? ""}
                    onChange={(e) =>
                      setChargeAmounts({
                        ...chargeAmounts,
                        [c.id]: e.target.value,
                      })
                    }
                    className="mt-1.5 block h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-800 outline-none focus:border-[#9D174D] focus:ring-2 focus:ring-[#9D174D]/15"
                  />
                </label>
              ))}
            </div>
          )}
          {preview && (
            <>
              <div className="mt-4 grid gap-2 text-sm md:grid-cols-2">
                <p>Customer: {preview.customer.businessName}</p>
                <p>Dispatch: {preview.dispatch.reference}</p>
                <p>Order: {preview.dispatch.salesOrder.orderNumber}</p>
                <p>GSTIN: {preview.customer.gstin || "Not provided"}</p>
                <p>
                  Billing: {preview.customer.businessAddress},{" "}
                  {preview.customer.city}, {preview.customer.state}{" "}
                  {preview.customer.pincode}
                </p>
                <p>
                  Shipping:{" "}
                  {preview.dispatch.salesOrder.deliveryAddress ||
                    preview.customer.deliveryAddress ||
                    preview.customer.businessAddress}
                </p>
                <p>
                  Place of supply: {placeOfSupply} · State code {stateCode} ·{" "}
                  {treatment}
                </p>
              </div>
              <div className="admin-scrollbar mt-3 overflow-x-auto rounded-lg border border-slate-200 bg-white">
                <table className="w-full min-w-[1000px] text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr className="border-b">
                      {[
                        "Product / SKU",
                        "HSN",
                        "Ordered",
                        "Dispatched",
                        "Prior invoiced",
                        "This invoice",
                        "Remaining",
                        "Sales Order price / pc",
                        "Discount",
                        "Taxable",
                        "GST",
                        "Total",
                      ].map((x) => (
                        <th className="p-2" key={x}>
                          {x}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {preview.rows.map((row) => (
                      <tr className="border-b border-slate-100 text-slate-700" key={row.salesOrderItemId}>
                        <td className="p-2">
                          {row.productName} / {row.sku}
                        </td>
                        <td className="p-2">{row.hsnSacCode}</td>
                        <td className="p-2">{row.orderedQuantity}</td>
                        <td className="p-2">{row.dispatchedQuantity}</td>
                        <td className="p-2">
                          {row.previouslyInvoicedQuantity}
                        </td>
                        <td className="p-2">
                          {row.invoiceableQuantity} {row.uom}
                        </td>
                        <td className="p-2">{row.remainingQuantity}</td>
                        <td className="p-2">{row.quotedPriceSnapshot}</td>
                        <td className="p-2">{row.lineDiscount}</td>
                        <td className="p-2">{row.taxableValue}</td>
                        <td className="p-2">{row.gstRateSnapshot}%</td>
                        <td className="p-2">{row.lineTotal}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-3 ml-auto max-w-sm space-y-1 rounded-xl border border-slate-200 bg-white p-4 text-right text-sm text-slate-600">
                <p>Taxable: ₹{preview.totals.taxableSubtotal}</p>
                <p>
                  CGST ₹{preview.totals.cgstTotal} · SGST ₹
                  {preview.totals.sgstTotal} · IGST ₹{preview.totals.igstTotal}{" "}
                  · Cess ₹{preview.totals.cessTotal}
                </p>
                <p>
                  Charges ₹{preview.totals.freightTotal} freight · ₹
                  {preview.totals.packingTotal} packing · ₹
                  {preview.totals.otherChargesTotal} other
                </p>
                <p>
                  Discount ₹{preview.totals.discountTotal} · Round-off ₹
                  {preview.totals.roundOff}
                </p>
                <p className="text-base font-semibold">
                  Invoice total ₹{preview.totals.grandTotal}
                </p>
              </div>
              <button
                disabled={busy}
                onClick={() => void createDraft()}
                className="mt-3 min-h-10 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/30 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Create invoice draft for review
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
