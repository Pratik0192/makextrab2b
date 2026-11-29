"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import api from "@/lib/axios";
import { toast } from "sonner";

type Customer = {
  id: string;
  customerCode: string;
  businessName: string;
  buyerName: string;
  mobile: string;
};
type NewCustomerInput = {
  buyerName: string;
  businessName: string;
  gstin: string;
  mobile: string;
  email: string;
  businessType: string;
};
type Product = {
  id: string;
  name: string;
  sku: string;
  minimumOrderQuantity: number;
  wholesalePrice: string | null;
};
type Line = {
  productId: string;
  quantity: string;
  unitPrice: string;
  discount: string;
  source?: "ENQUIRY" | "MANUAL";
};

export default function SalesOrderCreate({ isAdmin }: { isAdmin: boolean }) {
  const base = usePathname().startsWith("/sales") ? "/sales" : "/admin";
  const router = useRouter();
  const search = useSearchParams();
  const initialCustomerId = search.get("customerId") ?? "";
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [customerId, setCustomerId] = useState(initialCustomerId);
  const [lines, setLines] = useState<Line[]>([
    { productId: "", quantity: "", unitPrice: "", discount: "0" },
  ]);
  const [discountAmount, setDiscountAmount] = useState("0");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [interestsLoading, setInterestsLoading] = useState(false);
  const [interestMessage, setInterestMessage] = useState("");
  const [productSearch, setProductSearch] = useState("");
  const [customerMode, setCustomerMode] = useState<"EXISTING" | "NEW">("EXISTING");
  const [customerSearch, setCustomerSearch] = useState("");
  const [creatingCustomer, setCreatingCustomer] = useState(false);
  const [newCustomer, setNewCustomer] = useState<NewCustomerInput>({ buyerName: "", businessName: "", gstin: "", mobile: "", email: "", businessType: "WHOLESALER" });
  const customerRequest = useRef(0);

  useEffect(() => {
    api
      .get(
        `/api/sales-orders/options${initialCustomerId ? `?customerId=${encodeURIComponent(initialCustomerId)}` : ""}`,
      )
      .then((response) => {
        setCustomers(response.data.customers);
        setProducts(response.data.products);
        if (
          initialCustomerId &&
          !response.data.customers.some(
            (customer: Customer) => customer.id === initialCustomerId,
          )
        )
          setError(
            "This customer is not available to your account or is inactive.",
          );
        else if (initialCustomerId) void loadCustomerInterests(initialCustomerId, response.data.products);
      })
      .catch((e) =>
        setError(
          e.response?.data?.error || "Unable to load customers and products.",
        ),
      );
  }, [initialCustomerId]);

  async function loadCustomerInterests(nextCustomerId: string, availableProducts = products) {
    const requestId = ++customerRequest.current;
    setCustomerId(nextCustomerId);
    setLines([]);
    setInterestMessage("");
    if (!nextCustomerId) { setLines([{ productId: "", quantity: "", unitPrice: "", discount: "0", source: "MANUAL" }]); return; }
    setInterestsLoading(true);
    try {
      const response = await api.get(`/api/sales-orders/options?customerId=${encodeURIComponent(nextCustomerId)}`);
      if (requestId !== customerRequest.current) return;
      const lead = response.data.originatingLead;
      const interests = lead?.leadProducts ?? [];
      const mapped: Line[] = interests.flatMap((interest: any) => {
        const product = interest.productId ? availableProducts.find((item) => item.id === interest.productId) : null;
        return product ? [{ productId: product.id, quantity: String(interest.requestedQuantity || ""), unitPrice: product.wholesalePrice ?? "", discount: "0", source: "ENQUIRY" as const }] : [];
      });
      setLines(mapped);
      setInterestMessage(interests.length ? (mapped.length ? `Products loaded from enquiry ${lead.referenceNumber}.` : "The originating enquiry has product interests, but none are currently active in the catalogue.") : "No product interests were recorded on this customer's originating enquiry. Add products manually.");
      if (interests.length && mapped.length < interests.length) toast.warning("Some enquiry products are no longer active and were not added.");
    } catch (e: any) {
      if (requestId === customerRequest.current) { setInterestMessage("Could not load enquiry products. You can still add products manually."); toast.error(e.response?.data?.error || "Unable to load customer enquiry products."); }
    } finally { if (requestId === customerRequest.current) setInterestsLoading(false); }
  }

  const selectedProducts = useMemo(
    () => new Set(lines.map((line) => line.productId).filter(Boolean)),
    [lines],
  );
  function selectProduct(index: number, productId: string) {
    const product = products.find((item) => item.id === productId);
    setLines((current) =>
      current.map((line, at) =>
        at === index
          ? { ...line, productId, unitPrice: product?.wholesalePrice ?? "", source: "MANUAL" }
          : line,
      ),
    );
  }
  function changeLine(index: number, field: keyof Line, value: string) {
    setLines((current) =>
      current.map((line, at) =>
        at === index ? { ...line, [field]: value } : line,
      ),
    );
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await api.post("/api/sales-orders", {
        customerId,
        items: lines.map((line) => ({
          ...line,
          quantity: Number(line.quantity),
          unitPrice: Number(line.unitPrice),
          discount: Number(line.discount),
        })),
        discountAmount: Number(discountAmount),
        notes,
      });
      toast.success("Sales order created. Submit it for approval when ready.");
      router.push(`${base}/orders/${response.data.order.id}`);
    } catch (error: unknown) {
      const responseError =
        typeof error === "object" && error !== null && "response" in error
          ? (error as { response?: { data?: { error?: unknown } } }).response
              ?.data?.error
          : undefined;
      const message =
        typeof responseError === "string"
          ? responseError
          : "Could not create sales order.";
      setError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  }

  async function createCustomer() {
    if (!newCustomer.buyerName.trim() || !newCustomer.businessName.trim() || !newCustomer.mobile.trim()) {
      toast.error("Customer name, business name and mobile number are required.");
      return;
    }
    setCreatingCustomer(true);
    setError("");
    try {
      const response = await api.post("/api/customers", newCustomer);
      const created = response.data.customer as Customer;
      setCustomers((current) => [created, ...current.filter((item) => item.id !== created.id)]);
      setCustomerSearch("");
      setCustomerMode("EXISTING");
      await loadCustomerInterests(created.id);
      setNewCustomer({ buyerName: "", businessName: "", gstin: "", mobile: "", email: "", businessType: "WHOLESALER" });
      toast.success(`Customer ${created.customerCode} created and selected. Add products to continue.`);
    } catch (e: any) {
      const fieldErrors = e.response?.data?.fields as Record<string, string> | undefined;
      const message = fieldErrors ? Object.values(fieldErrors).join(" ") : e.response?.data?.error || "Could not create customer.";
      setError(message);
      toast.error(message);
    } finally { setCreatingCustomer(false); }
  }

  const total =
    lines.reduce(
      (sum, line) =>
        sum +
        Math.max(0, Number(line.quantity) || 0) *
          Math.max(0, Number(line.unitPrice) || 0) -
        Math.max(0, Number(line.discount) || 0),
      0,
    ) - Math.max(0, Number(discountAmount) || 0);
  return (
    <form
      onSubmit={(event) => void submit(event)}
      className="mx-auto max-w-5xl space-y-5"
    >
      <header className="flex items-start justify-between gap-4">
        <div>
          <a
            className="text-sm text-[#9D174D] underline"
            href={`${base}/orders`}
          >
            Sales Orders
          </a>
          <h2 className="mt-1 text-2xl font-semibold">Create Sales Order</h2>
          <p className="mt-1 text-sm text-slate-500">
            Create a draft directly for an active customer. Stock is checked and
            reserved during approval.
          </p>
        </div>
        <button
          type="submit"
          disabled={busy || !customerId || customerMode === "NEW"}
          className="rounded bg-[#9D174D] px-4 py-2 text-sm text-white disabled:opacity-50"
        >
          {busy ? "Creating…" : "Create draft order"}
        </button>
      </header>
      {error && (
        <p
          role="alert"
          className="rounded bg-rose-50 p-3 text-sm text-rose-700"
        >
          {error}
        </p>
      )}
      <section className="rounded-lg border bg-white p-5">
        <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Customer selection mode">
          <button type="button" role="tab" aria-selected={customerMode === "EXISTING"} onClick={() => setCustomerMode("EXISTING")} className={`rounded px-3 py-2 text-sm ${customerMode === "EXISTING" ? "bg-[#9D174D] text-white" : "border"}`}>Select Existing Customer</button>
          <button type="button" role="tab" aria-selected={customerMode === "NEW"} onClick={() => setCustomerMode("NEW")} className={`rounded px-3 py-2 text-sm ${customerMode === "NEW" ? "bg-[#9D174D] text-white" : "border"}`}>Create New Customer</button>
        </div>
        {customerMode === "EXISTING" ? <>
          <label className="mb-3 block text-xs text-slate-600">Search customers<input value={customerSearch} onChange={(event) => setCustomerSearch(event.target.value)} placeholder="Search name, business, code or mobile" className="mt-1 block w-full rounded border bg-white p-2" /></label>
          <label className="block text-sm font-medium">Customer<select required value={customerId} onChange={(event) => void loadCustomerInterests(event.target.value)} className="mt-1 block w-full rounded border bg-white p-2"><option value="">Select an active customer</option>{customers.filter((customer) => `${customer.customerCode} ${customer.businessName} ${customer.buyerName} ${customer.mobile}`.toLowerCase().includes(customerSearch.toLowerCase())).map((customer) => <option key={customer.id} value={customer.id}>{customer.customerCode} · {customer.businessName} — {customer.buyerName}, {customer.mobile}</option>)}</select></label>
          {!customers.length && <p className="mt-2 text-xs text-slate-500">No active customers are available. Create one here to continue.</p>}
          {customerId && customers.find((customer) => customer.id === customerId) && <p className="mt-2 text-xs text-slate-600">Selected: {customers.find((customer) => customer.id === customerId)?.businessName} · {customers.find((customer) => customer.id === customerId)?.customerCode}</p>}
        </> : <div className="grid gap-3 md:grid-cols-2">
          <label className="text-sm">Customer Name *<input required maxLength={160} value={newCustomer.buyerName} onChange={e => setNewCustomer({ ...newCustomer, buyerName: e.target.value })} className="mt-1 w-full rounded border bg-white p-2" /></label>
          <label className="text-sm">Business Name *<input required maxLength={180} value={newCustomer.businessName} onChange={e => setNewCustomer({ ...newCustomer, businessName: e.target.value })} className="mt-1 w-full rounded border bg-white p-2" /></label>
          <label className="text-sm">Mobile Number *<input required type="tel" maxLength={25} value={newCustomer.mobile} onChange={e => setNewCustomer({ ...newCustomer, mobile: e.target.value })} className="mt-1 w-full rounded border bg-white p-2" /></label>
          <label className="text-sm">Email<input type="email" maxLength={254} value={newCustomer.email} onChange={e => setNewCustomer({ ...newCustomer, email: e.target.value })} className="mt-1 w-full rounded border bg-white p-2" /></label>
          <label className="text-sm">GSTIN<input maxLength={15} value={newCustomer.gstin} onChange={e => setNewCustomer({ ...newCustomer, gstin: e.target.value.toUpperCase() })} className="mt-1 w-full rounded border bg-white p-2 uppercase" /></label>
          <label className="text-sm">Business Type *<select required value={newCustomer.businessType} onChange={e => setNewCustomer({ ...newCustomer, businessType: e.target.value })} className="mt-1 w-full rounded border bg-white p-2"><option value="WHOLESALER">Wholesaler</option><option value="RETAILER">Retailer</option><option value="BOUTIQUE">Boutique</option><option value="DISTRIBUTOR">Distributor</option><option value="RESELLER">Reseller</option><option value="OTHER">Other</option></select></label>
          <div className="md:col-span-2"><p className="text-xs text-slate-500">Billing and delivery address details can be completed on the customer profile before invoicing.</p><button type="button" onClick={() => void createCustomer()} disabled={creatingCustomer} className="mt-3 rounded bg-[#9D174D] px-4 py-2 text-sm text-white disabled:opacity-50">{creatingCustomer ? "Creating customer…" : "Create and select customer"}</button></div>
        </div>}
      </section>
      <section className="space-y-3 rounded-lg border bg-white p-5">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold">Products and pricing</h3>
          <button
            type="button"
            onClick={() =>
              setLines((current) => [
                ...current,
                { productId: "", quantity: "", unitPrice: "", discount: "0" },
              ])
            }
            className="rounded border px-3 py-1.5 text-sm"
          >
            Add product
          </button>
        </div>
        {interestsLoading && <p className="text-sm text-slate-500">Loading originating enquiry products…</p>}
        {interestMessage && <p className="text-sm text-slate-600">{interestMessage}</p>}
        <label className="block max-w-md text-xs text-slate-600">Search products<input value={productSearch} onChange={(e) => setProductSearch(e.target.value)} placeholder="Search name or SKU" className="mt-1 w-full rounded border bg-white p-2" /></label>
        {lines.map((line, index) => {
          const product = products.find((item) => item.id === line.productId);
          return (
            <div
              key={index}
              className="grid gap-3 border-t pt-3 md:grid-cols-[2fr_1fr_1fr_1fr_auto]"
            >
              <label className="text-xs text-slate-600">
                Product
                {line.source === "ENQUIRY" && <span className="ml-2 rounded bg-violet-50 px-2 py-0.5 text-[10px] text-violet-700">From enquiry</span>}
                <select
                  required
                  value={line.productId}
                  onChange={(event) => selectProduct(index, event.target.value)}
                  className="mt-1 block w-full rounded border bg-white p-2 text-sm"
                >
                  <option value="">Select product</option>
                  {products
                    .filter((item) => (!productSearch || `${item.name} ${item.sku}`.toLowerCase().includes(productSearch.toLowerCase())) && (!selectedProducts.has(item.id) || item.id === line.productId))
                    .map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name} · {item.sku} (MOQ{" "}
                        {item.minimumOrderQuantity})
                      </option>
                    ))}
                </select>
              </label>
              <label className="text-xs text-slate-600">
                Quantity
                <input
                  required
                  type="number"
                  min={product?.minimumOrderQuantity ?? 1}
                  step="1"
                  value={line.quantity}
                  onChange={(event) =>
                    changeLine(index, "quantity", event.target.value)
                  }
                  className="mt-1 block w-full rounded border p-2 text-sm bg-white"
                />
              </label>
              <label className="text-xs text-slate-600">
                Unit price
                <input
                  required
                  type="number"
                  min="0.01"
                  step="0.01"
                  readOnly={!isAdmin}
                  value={line.unitPrice}
                  onChange={(event) =>
                    changeLine(index, "unitPrice", event.target.value)
                  }
                  className="mt-1 block w-full rounded border p-2 text-sm read-only:bg-slate-50 bg-white"
                />
              </label>
              <label className="text-xs text-slate-600">
                Line discount
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={line.discount}
                  onChange={(event) =>
                    changeLine(index, "discount", event.target.value)
                  }
                  className="mt-1 block w-full rounded border p-2 text-sm bg-white"
                />
              </label>
              <button
                type="button"
                disabled={lines.length === 0}
                onClick={() =>
                  setLines((current) => current.filter((_, at) => at !== index))
                }
                className="self-end rounded border px-3 py-2 text-sm disabled:opacity-40"
              >
                Remove
              </button>
            </div>
          );
        })}
        {products.length === 0 && (
          <p className="text-sm text-slate-500">
            No active products available.
          </p>
        )}
        <label className="block max-w-sm text-xs text-slate-600">
          Additional order discount
          <input
            type="number"
            min="0"
            step="0.01"
            value={discountAmount}
            onChange={(event) => setDiscountAmount(event.target.value)}
            className="mt-1 block w-full rounded border p-2 text-sm bg-white"
          />
        </label>
        <p className="border-t pt-3 text-right text-lg font-semibold">
          Draft subtotal ₹
          {Math.max(0, total).toLocaleString("en-IN", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })}
        </p>
        <p className="text-xs text-slate-500">
          GST is calculated from current tax configuration when invoicing.
          Product availability is validated before approval and reservation.
        </p>
      </section>
      <section className="rounded-lg border bg-white p-5">
        <label className="block text-sm font-medium">
          Order notes
          <textarea
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            maxLength={2000}
            rows={3}
            className="mt-1 block w-full rounded border p-2 bg-white"
          />
        </label>
      </section>
    </form>
  );
}
