"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  Check,
  ClipboardList,
  FilePlus2,
  Info,
  LoaderCircle,
  NotebookPen,
  Package,
  Plus,
  Search,
  ShoppingBag,
  Trash2,
  UserPlus,
  UsersRound,
} from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import api from "@/lib/axios";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";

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
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [optionsError, setOptionsError] = useState("");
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
    setOptionsLoading(true);
    setOptionsError("");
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
      .catch((e) => {
        const responseError = e.response?.data?.error;
        setOptionsError(typeof responseError === "string" ? responseError : "Unable to load customers and products. Please try again.");
      })
      .finally(() => setOptionsLoading(false));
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
  const filteredCustomers = customers.filter((customer) =>
    `${customer.customerCode} ${customer.businessName} ${customer.buyerName} ${customer.mobile}`
      .toLowerCase()
      .includes(customerSearch.toLowerCase()),
  );
  const searchedProducts = products.filter((item) =>
    !productSearch || `${item.name} ${item.sku}`.toLowerCase().includes(productSearch.toLowerCase()),
  );
  const selectedCustomer = customers.find((customer) => customer.id === customerId);
  const selectedProductCount = lines.filter((line) => line.productId).length;
  const selectedQuantity = lines.reduce((sum, line) => {
    const product = products.find((item) => item.id === line.productId);
    const quantity = Number(line.quantity);
    return line.productId && Number.isInteger(quantity) && quantity >= (product?.minimumOrderQuantity ?? 1)
      ? sum + quantity
      : sum;
  }, 0);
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
      const responseError = e.response?.data?.error;
      const message = fieldErrors ? Object.values(fieldErrors).join(" ") : typeof responseError === "string" ? responseError : "Could not create customer.";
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
      className="mx-auto w-full max-w-[1500px] space-y-5 lg:space-y-6"
    >
      <div>
        <nav aria-label="Breadcrumb" className="mb-4 flex flex-wrap items-center gap-2 text-xs text-slate-500 sm:text-sm">
          <a href={`${base}/orders`} className="hover:text-[#9D174D]">Customer &amp; Sales</a><span aria-hidden="true">/</span>
          <a href={`${base}/orders`} className="hover:text-[#9D174D]">Sales Orders</a><span aria-hidden="true">/</span>
          <span aria-current="page" className="font-medium text-slate-700">Create order</span>
        </nav>
        <header className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-950/[0.02] sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-rose-50 text-[#9D174D]"><ClipboardList size={19} /></span>
            <div><p className="text-xs font-semibold uppercase tracking-[.12em] text-slate-500">New draft</p><h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">Create Sales Order</h1><p className="mt-1 text-sm text-slate-600">Create a draft directly for an active customer.</p><p className="mt-1 text-xs text-slate-500">Stock is checked and reserved during approval.</p></div>
          </div>
          <a href={`${base}/orders`} className="inline-flex min-h-10 w-fit items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"><ArrowLeft size={16} />Back to Sales Orders</a>
        </header>
      </div>

      {error && <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><AlertCircle size={17} className="mt-0.5 shrink-0" />{error}</div>}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.8fr)_minmax(300px,.8fr)] xl:gap-6">
        <div className="min-w-0 space-y-5">
          <section aria-labelledby="customer-info-heading" aria-busy={optionsLoading} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm shadow-slate-950/[0.02] sm:p-5 lg:p-6">
            <div className="flex items-start gap-3"><span className="grid size-9 shrink-0 place-items-center rounded-lg bg-rose-50 text-[#9D174D]"><UsersRound size={18} /></span><div><h2 id="customer-info-heading" className="font-semibold text-slate-900">Customer information</h2><p className="mt-1 text-sm text-slate-500">Select an existing customer or create a new customer.</p></div></div>
            <div className="mt-5 inline-flex w-full rounded-lg border border-slate-200 bg-slate-50 p-1 sm:w-auto" role="group" aria-label="Customer selection mode">
              <button type="button" aria-pressed={customerMode === "EXISTING"} onClick={() => setCustomerMode("EXISTING")} className={`min-h-10 flex-1 rounded-md px-3 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 sm:flex-none ${customerMode === "EXISTING" ? "bg-white text-[#9D174D] shadow-sm" : "text-slate-600 hover:text-slate-900"}`}>Existing customer</button>
              <button type="button" aria-pressed={customerMode === "NEW"} onClick={() => setCustomerMode("NEW")} className={`min-h-10 flex-1 rounded-md px-3 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 sm:flex-none ${customerMode === "NEW" ? "bg-white text-[#9D174D] shadow-sm" : "text-slate-600 hover:text-slate-900"}`}>New customer</button>
            </div>
            {optionsError && <div role="alert" className="mt-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-800"><AlertCircle size={16} className="mt-0.5 shrink-0" />{optionsError}</div>}

            {customerMode === "EXISTING" ? <div className="mt-5 space-y-4">
              <label className="block text-sm font-medium text-slate-700">Search customers<span className="relative mt-1.5 block"><Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><Input value={customerSearch} onChange={(event) => setCustomerSearch(event.target.value)} placeholder="Search name, business, code or mobile" className="h-10 rounded-lg border-slate-300 bg-white pl-9 focus-visible:ring-2 focus-visible:ring-rose-200" /></span></label>
              <label htmlFor="sales-order-customer" className="block text-sm font-medium text-slate-700">Customer <span className="text-rose-700">*</span><select id="sales-order-customer" required value={customerId} onChange={(event) => void loadCustomerInterests(event.target.value)} disabled={optionsLoading} className="mt-1.5 block h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 outline-none transition focus:border-rose-300 focus:ring-2 focus:ring-rose-100 disabled:cursor-wait disabled:bg-slate-50"><option value="">Select an active customer</option>{filteredCustomers.map((customer) => <option key={customer.id} value={customer.id}>{customer.customerCode} · {customer.businessName} — {customer.buyerName}, {customer.mobile}</option>)}</select></label>
              {optionsLoading ? <div role="status" className="space-y-2" aria-label="Loading customers"><div className="h-4 w-48 animate-pulse rounded bg-slate-100 motion-reduce:animate-none" /><div className="h-4 w-64 animate-pulse rounded bg-slate-100 motion-reduce:animate-none" /></div> : !optionsError && customers.length === 0 ? <p className="rounded-lg bg-slate-50 px-3 py-2.5 text-sm text-slate-600">No active customers are available. Create one here to continue.</p> : !optionsError && filteredCustomers.length === 0 ? <p className="rounded-lg bg-slate-50 px-3 py-2.5 text-sm text-slate-600">No customers match this search.</p> : null}
              {selectedCustomer && <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"><span className="grid size-10 shrink-0 place-items-center rounded-full bg-white text-slate-600 ring-1 ring-inset ring-slate-200"><Building2 size={18} /></span><div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-900">{selectedCustomer.businessName}</p><p className="mt-1 text-xs text-slate-600">{selectedCustomer.buyerName} · {selectedCustomer.customerCode}</p><p className="mt-1 text-xs text-slate-500">Mobile {selectedCustomer.mobile}</p></div><span className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2 py-1 text-[10px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200"><Check size={12} />Selected</span></div>}
            </div> : <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <label className="block text-sm font-medium text-slate-700">Customer name <span className="text-rose-700">*</span><Input required maxLength={160} value={newCustomer.buyerName} onChange={(event) => setNewCustomer({ ...newCustomer, buyerName: event.target.value })} className="mt-1.5 h-10 rounded-lg border-slate-300 bg-white focus-visible:ring-2 focus-visible:ring-rose-200" /></label>
              <label className="block text-sm font-medium text-slate-700">Business name <span className="text-rose-700">*</span><Input required maxLength={180} value={newCustomer.businessName} onChange={(event) => setNewCustomer({ ...newCustomer, businessName: event.target.value })} className="mt-1.5 h-10 rounded-lg border-slate-300 bg-white focus-visible:ring-2 focus-visible:ring-rose-200" /></label>
              <label className="block text-sm font-medium text-slate-700">Mobile number <span className="text-rose-700">*</span><Input required type="tel" maxLength={25} value={newCustomer.mobile} onChange={(event) => setNewCustomer({ ...newCustomer, mobile: event.target.value })} className="mt-1.5 h-10 rounded-lg border-slate-300 bg-white focus-visible:ring-2 focus-visible:ring-rose-200" /></label>
              <label className="block text-sm font-medium text-slate-700">Email <span className="text-xs font-normal text-slate-500">(optional)</span><Input type="email" maxLength={254} value={newCustomer.email} onChange={(event) => setNewCustomer({ ...newCustomer, email: event.target.value })} className="mt-1.5 h-10 rounded-lg border-slate-300 bg-white focus-visible:ring-2 focus-visible:ring-rose-200" /></label>
              <label className="block text-sm font-medium text-slate-700">GSTIN <span className="text-xs font-normal text-slate-500">(optional)</span><Input maxLength={15} value={newCustomer.gstin} onChange={(event) => setNewCustomer({ ...newCustomer, gstin: event.target.value.toUpperCase() })} className="mt-1.5 h-10 rounded-lg border-slate-300 bg-white uppercase focus-visible:ring-2 focus-visible:ring-rose-200" /></label>
              <label className="block text-sm font-medium text-slate-700">Business type <span className="text-rose-700">*</span><select required value={newCustomer.businessType} onChange={(event) => setNewCustomer({ ...newCustomer, businessType: event.target.value })} className="mt-1.5 block h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 outline-none focus:border-rose-300 focus:ring-2 focus:ring-rose-100"><option value="WHOLESALER">Wholesaler</option><option value="RETAILER">Retailer</option><option value="BOUTIQUE">Boutique</option><option value="DISTRIBUTOR">Distributor</option><option value="RESELLER">Reseller</option><option value="OTHER">Other</option></select></label>
              <div className="sm:col-span-2"><p className="text-xs leading-relaxed text-slate-500">Billing and delivery address details can be completed on the customer profile before invoicing.</p><button type="button" onClick={() => void createCustomer()} disabled={creatingCustomer} className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#9D174D] px-4 text-sm font-semibold text-white transition hover:bg-[#861442] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50">{creatingCustomer ? <LoaderCircle size={16} className="animate-spin motion-reduce:animate-none" /> : <UserPlus size={16} />}{creatingCustomer ? "Creating customer…" : "Create and select customer"}</button></div>
            </div>}
          </section>

          <section aria-labelledby="products-pricing-heading" aria-busy={optionsLoading || interestsLoading} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm shadow-slate-950/[0.02] sm:p-5 lg:p-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div className="flex items-start gap-3"><span className="grid size-9 shrink-0 place-items-center rounded-lg bg-sky-50 text-sky-700"><ShoppingBag size={18} /></span><div><h2 id="products-pricing-heading" className="font-semibold text-slate-900">Products &amp; pricing</h2><p className="mt-1 text-sm text-slate-500">Add products and manage order quantities and pricing.</p></div></div><button type="button" onClick={() => setLines((current) => [...current, { productId: "", quantity: "", unitPrice: "", discount: "0" }])} className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 transition hover:border-slate-400 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"><Plus size={16} className="text-[#9D174D]" />Add product</button></div>
            {interestsLoading && <p role="status" className="mt-4 flex items-center gap-2 text-sm text-slate-500"><LoaderCircle size={15} className="animate-spin motion-reduce:animate-none" />Loading originating enquiry products…</p>}
            {interestMessage && <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2.5 text-sm text-slate-600">{interestMessage}</p>}
            <label className="mt-5 block max-w-lg text-sm font-medium text-slate-700">Search products<span className="relative mt-1.5 block"><Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><Input value={productSearch} onChange={(event) => setProductSearch(event.target.value)} placeholder="Search products by name or SKU" className="h-10 rounded-lg border-slate-300 bg-white pl-9 focus-visible:ring-2 focus-visible:ring-rose-200" /></span></label>
            {optionsLoading ? <div role="status" aria-label="Loading products" className="mt-5 space-y-3"><div className="h-20 animate-pulse rounded-xl bg-slate-100 motion-reduce:animate-none" /><div className="h-20 animate-pulse rounded-xl bg-slate-100 motion-reduce:animate-none" /></div> : <div className="mt-5 space-y-3">
              {lines.map((line, index) => {
                const product = products.find((item) => item.id === line.productId);
                const lineProducts = searchedProducts.filter((item) => !selectedProducts.has(item.id) || item.id === line.productId);
                return <div key={index} className="grid min-w-0 gap-3 rounded-xl border border-slate-200 bg-white p-3 transition-colors hover:border-slate-300 sm:grid-cols-2 xl:grid-cols-[minmax(260px,2fr)_minmax(90px,.65fr)_minmax(120px,.9fr)_minmax(120px,.9fr)_2.5rem] xl:items-end">
                  <label className="min-w-0 text-xs font-medium text-slate-600">Product <span className="text-rose-700">*</span>{line.source === "ENQUIRY" && <span className="ml-2 inline-flex rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-semibold text-violet-700">From enquiry</span>}<span className="mt-1.5 flex items-center gap-2"><span className="grid size-9 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-500"><Package size={16} /></span><select required value={line.productId} onChange={(event) => selectProduct(index, event.target.value)} className="h-10 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-800 outline-none focus:border-rose-300 focus:ring-2 focus:ring-rose-100"><option value="">Select product</option>{lineProducts.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.sku} (MOQ {item.minimumOrderQuantity})</option>)}</select></span></label>
                  <label className="text-xs font-medium text-slate-600">Quantity <span className="text-rose-700">*</span><Input required type="number" min={product?.minimumOrderQuantity ?? 1} step="1" value={line.quantity} onChange={(event) => changeLine(index, "quantity", event.target.value)} className="mt-1.5 h-10 rounded-lg border-slate-300 bg-white text-right tabular-nums focus-visible:ring-2 focus-visible:ring-rose-200" /></label>
                  <label className="text-xs font-medium text-slate-600">Unit price (₹) <span className="text-rose-700">*</span><span className="relative mt-1.5 block"><span aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-500">₹</span><Input required type="number" min="0.01" step="0.01" readOnly={!isAdmin} value={line.unitPrice} onChange={(event) => changeLine(index, "unitPrice", event.target.value)} className="h-10 rounded-lg border-slate-300 bg-white pl-7 text-right tabular-nums read-only:bg-slate-50 focus-visible:ring-2 focus-visible:ring-rose-200" /></span></label>
                  <label className="text-xs font-medium text-slate-600">Line discount (₹)<Input type="number" min="0" step="0.01" value={line.discount} onChange={(event) => changeLine(index, "discount", event.target.value)} className="mt-1.5 h-10 rounded-lg border-slate-300 bg-white text-right tabular-nums focus-visible:ring-2 focus-visible:ring-rose-200" /></label>
                  <button type="button" disabled={lines.length === 0} onClick={() => setLines((current) => current.filter((_, at) => at !== index))} title="Remove product" aria-label={`Remove product row ${index + 1}`} className="inline-flex size-10 items-center justify-center justify-self-end rounded-lg border border-transparent text-slate-500 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 disabled:cursor-not-allowed disabled:opacity-40"><Trash2 size={17} /></button>
                </div>;
              })}
              {products.length === 0 ? <p className="rounded-lg bg-slate-50 px-3 py-3 text-sm text-slate-600">No active products are available.</p> : searchedProducts.length === 0 ? <p className="rounded-lg bg-slate-50 px-3 py-3 text-sm text-slate-600">No products match this search.</p> : null}
            </div>}
          </section>

          <section aria-labelledby="order-notes-heading" className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm shadow-slate-950/[0.02] sm:p-5 lg:p-6"><div className="mb-4 flex items-start gap-3"><span className="grid size-9 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-600"><NotebookPen size={18} /></span><div><h2 id="order-notes-heading" className="font-semibold text-slate-900">Order notes</h2><p className="mt-1 text-sm text-slate-500">Optional notes included with this draft.</p></div></div><label htmlFor="sales-order-notes" className="block text-sm font-medium text-slate-700">Notes <span className="text-xs font-normal text-slate-500">(optional)</span><textarea id="sales-order-notes" value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={2000} rows={4} className="mt-1.5 block min-h-28 w-full resize-y rounded-lg border border-slate-300 bg-white p-3 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-rose-300 focus:ring-2 focus:ring-rose-100" /></label><p className="mt-1 text-right text-xs text-slate-400">{notes.length}/2000</p></section>
        </div>

        <aside aria-label="Order summary" className="admin-scrollbar xl:sticky xl:top-[6.25rem] xl:max-h-[calc(100vh-7.25rem)] xl:overflow-y-auto">
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-950/[0.03] sm:p-6"><div className="flex items-center gap-3"><span className="grid size-9 place-items-center rounded-lg bg-rose-50 text-[#9D174D]"><ClipboardList size={18} /></span><div><h2 className="font-semibold text-slate-900">Order summary</h2><p className="mt-0.5 text-xs text-slate-500">Draft values from the current form.</p></div></div>
            <div className="mt-5 grid grid-cols-2 gap-3"><div className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">Selected products</p><p className="mt-1 text-xl font-semibold tabular-nums text-slate-900">{selectedProductCount}</p></div><div className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">Valid quantity entered</p><p className="mt-1 text-xl font-semibold tabular-nums text-slate-900">{selectedQuantity}</p></div></div>
            <div className="mt-5 border-t border-slate-100 pt-4"><label htmlFor="additional-order-discount" className="block text-sm font-medium text-slate-700">Additional order discount (₹)</label><div className="relative mt-1.5"><span aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-500">₹</span><Input id="additional-order-discount" type="number" min="0" step="0.01" value={discountAmount} onChange={(event) => setDiscountAmount(event.target.value)} className="h-10 rounded-lg border-slate-300 bg-white pl-7 text-right tabular-nums focus-visible:ring-2 focus-visible:ring-rose-200" /></div></div>
            <div className="mt-5 border-t border-slate-100 pt-4"><p className="text-xs font-medium text-slate-500">Draft subtotal</p><p className="mt-1 text-2xl font-semibold tabular-nums tracking-tight text-slate-900">₹{Math.max(0, total).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p><p className="mt-1 text-xs text-slate-500">Excludes invoice-time GST and other invoice configuration.</p></div>
            <button type="submit" disabled={busy || !customerId || customerMode === "NEW"} className="mt-5 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#9D174D] px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-[#861442] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50">{busy ? <LoaderCircle size={17} className="animate-spin motion-reduce:animate-none" /> : <FilePlus2 size={17} />}{busy ? "Creating draft…" : "Create draft order"}</button>
            <div className="mt-5 space-y-3 border-t border-slate-100 pt-4"><p className="flex items-start gap-2 text-xs leading-relaxed text-slate-600"><Info size={15} className="mt-0.5 shrink-0 text-slate-500" /><span>GST is calculated from current tax configuration when invoicing.</span></p><p className="flex items-start gap-2 text-xs leading-relaxed text-slate-600"><Info size={15} className="mt-0.5 shrink-0 text-slate-500" /><span>Product availability is validated before approval and reservation.</span></p><p className="flex items-start gap-2 text-xs leading-relaxed text-slate-600"><Info size={15} className="mt-0.5 shrink-0 text-slate-500" /><span>Stock is checked and reserved during approval; creating a draft does not reserve stock.</span></p></div>
            <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5"><p className="text-xs font-semibold text-slate-700">Order workflow</p><ol className="mt-2 space-y-2 text-xs text-slate-600"><li className="flex items-center gap-2"><span className="grid size-5 shrink-0 place-items-center rounded-full bg-white text-[10px] font-semibold text-[#9D174D] ring-1 ring-slate-200">1</span>Create draft</li><li className="flex items-center gap-2"><span className="grid size-5 shrink-0 place-items-center rounded-full bg-white text-[10px] font-semibold text-slate-500 ring-1 ring-slate-200">2</span>Submit for approval and stock reservation</li><li className="flex items-center gap-2"><span className="grid size-5 shrink-0 place-items-center rounded-full bg-white text-[10px] font-semibold text-slate-500 ring-1 ring-slate-200">3</span>Dispatch and invoicing</li></ol></div>
          </section>
        </aside>
      </div>
    </form>
  );
}
