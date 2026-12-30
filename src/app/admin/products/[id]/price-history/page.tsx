"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowDownRight,
  ArrowLeft,
  ArrowUpRight,
  CircleAlert,
  History,
  Image as ImageIcon,
  Minus,
  Package,
} from "lucide-react";
import { getAdminProduct } from "@/services/product.service";
import api from "@/lib/axios";
import type { AdminProduct } from "@/types/product";

type PriceHistoryRow = {
  id: string;
  previousPrice: string | null;
  newPrice: string;
  updatedAt: string;
  updatedBy?: {
    firstName?: string | null;
    lastName?: string | null;
    email?: string | null;
  } | null;
};

type PriceHistoryProduct = Pick<AdminProduct, "id" | "name" | "sku">;

function cents(value: string | number | null | undefined): bigint | null {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const match = String(value).trim().match(/^([+-]?)(\d+)(?:\.(\d{1,2}))?$/);
  if (!match) return null;
  const sign = match[1] === "-" ? BigInt(-1) : BigInt(1);
  const whole = BigInt(match[2]);
  const fraction = BigInt((match[3] ?? "").padEnd(2, "0"));
  return sign * (whole * BigInt(100) + fraction);
}

function moneyFromCents(value: bigint | null, missingLabel = "Price unavailable") {
  if (value === null) return missingLabel;
  const amount = Number(value) / 100;
  if (!Number.isFinite(amount)) return "Price unavailable";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

function priceLabel(value: string | number | null | undefined, missingLabel = "Not set") {
  if (value === null || value === undefined || String(value).trim() === "") return missingLabel;
  return moneyFromCents(cents(value));
}

function signedMoney(value: bigint) {
  const sign = value > BigInt(0) ? "+" : value < BigInt(0) ? "−" : "";
  const absolute = value < BigInt(0) ? -value : value;
  return `${sign}${moneyFromCents(absolute)}`;
}

function percentChange(change: bigint, previous: bigint) {
  if (previous === BigInt(0)) return null;
  const denominator = previous < BigInt(0) ? -previous : previous;
  const numerator = change * BigInt(10000);
  const absolute = numerator < BigInt(0) ? -numerator : numerator;
  const rounded = (absolute + denominator / BigInt(2)) / denominator;
  const sign = numerator > BigInt(0) ? "+" : numerator < BigInt(0) ? "−" : "";
  const whole = rounded / BigInt(100);
  const fraction = String(rounded % BigInt(100)).padStart(2, "0");
  return `${sign}${whole.toLocaleString("en-IN")}.${fraction}%`;
}

function dateParts(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return { date: "Date unavailable", time: "" };
  return {
    date: new Intl.DateTimeFormat("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      timeZone: "Asia/Kolkata",
    }).format(date),
    time: new Intl.DateTimeFormat("en-IN", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
      timeZone: "Asia/Kolkata",
    }).format(date).toLowerCase(),
  };
}

function SummaryCard({
  label,
  value,
  detail,
  icon,
  tone,
}: {
  label: string;
  value: string;
  detail?: string;
  icon: React.ReactNode;
  tone: string;
}) {
  return (
    <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-center gap-2.5">
        <span className={`grid size-8 place-items-center rounded-lg ${tone}`}>{icon}</span>
        <p className="text-xs font-medium text-slate-500">{label}</p>
      </div>
      <p className="mt-3 break-words text-lg font-semibold tabular-nums tracking-tight text-slate-900">{value}</p>
      {detail && <p className="mt-1 text-[11px] text-slate-500">{detail}</p>}
    </article>
  );
}

export default function ProductPriceHistoryPage() {
  const { id } = useParams<{ id: string }>();
  const [product, setProduct] = useState<AdminProduct | null>(null);
  const [historyProduct, setHistoryProduct] = useState<PriceHistoryProduct | null>(null);
  const [items, setItems] = useState<PriceHistoryRow[]>([]);
  const [error, setError] = useState("");
  const [productError, setProductError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    setProductError("");

    const historyRequest = api
      .get(`/api/admin/products/${id}/price-history`)
      .then((response) => {
        if (!active) return;
        setHistoryProduct(response.data.data.product);
        setItems(Array.isArray(response.data.data.items) ? response.data.data.items : []);
      })
      .catch((caught) => {
        if (active) setError(caught.response?.data?.error?.message || "Unable to load price history.");
      });

    const productRequest = getAdminProduct(id)
      .then((value) => { if (active) setProduct(value); })
      .catch(() => { if (active) setProductError("Current product details are unavailable."); });

    void Promise.all([historyRequest, productRequest]).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [id]);

  const latest = items[0] ?? null;
  const previousCents = cents(latest?.previousPrice);
  const newCents = cents(latest?.newPrice);
  const difference = previousCents !== null && newCents !== null ? newCents - previousCents : null;
  const percentage = difference !== null && previousCents !== null
    ? percentChange(difference, previousCents)
    : null;
  const primaryImage = useMemo(
    () => product?.images?.find((image) => image.isPrimary) ?? product?.images?.[0] ?? null,
    [product],
  );

  let changeIcon = <Minus size={17} />;
  let changeTone = "bg-slate-100 text-slate-500";
  let changeTitle = "No recorded price change";
  let changeDetail = "No pricing audit row is available.";
  if (latest && latest.previousPrice === null) {
    changeIcon = <History size={17} />;
    changeTone = "bg-blue-50 text-blue-700";
    changeTitle = "Initial price";
    changeDetail = newCents === null ? "Initial price unavailable." : `Set to ${moneyFromCents(newCents)}.`;
  } else if (difference !== null) {
    if (difference > BigInt(0)) {
      changeIcon = <ArrowUpRight size={18} />;
      changeTone = "bg-emerald-50 text-emerald-700";
      changeTitle = `${signedMoney(difference)} increase`;
    } else if (difference < BigInt(0)) {
      changeIcon = <ArrowDownRight size={18} />;
      changeTone = "bg-rose-50 text-rose-700";
      changeTitle = `${signedMoney(difference)} decrease`;
    } else {
      changeIcon = <Minus size={17} />;
      changeTone = "bg-slate-100 text-slate-600";
      changeTitle = "Unchanged";
    }
    changeDetail = percentage === null
      ? "Percentage unavailable because the previous price was zero."
      : `${percentage} from the previous recorded price.`;
  }

  const displayName = product?.name ?? historyProduct?.name ?? "Product unavailable";
  const displaySku = product?.sku ?? historyProduct?.sku ?? "SKU unavailable";

  return (
    <section className="mx-auto w-full max-w-6xl space-y-4 pb-8">
      <Link href="/admin/products" className="inline-flex items-center gap-1.5 text-sm font-medium text-[#9D174D] transition hover:text-[#83133f] focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300">
        <ArrowLeft size={15} aria-hidden="true" /> Back to products
      </Link>

      <header>
        <p className="text-[10px] font-semibold uppercase tracking-[.15em] text-[#9D174D]">Catalogue management</p>
        <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">Wholesale price history</h1>
        <p className="mt-1 text-sm text-slate-500">Track historical wholesale price changes and their audit records.</p>
      </header>

      <article className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:p-5">
        <div className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50 text-slate-400">
          {primaryImage ? <img src={primaryImage.imageUrl} alt={primaryImage.altText ?? displayName} className="h-full w-full object-cover" /> : <Package size={22} />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="break-words text-sm font-semibold text-slate-900">{loading && !product && !historyProduct ? "Loading product…" : displayName}</p>
          <p className="mt-0.5 font-mono text-xs text-slate-500">{displaySku}</p>
          {productError && <p className="mt-1 text-[11px] text-amber-700">{productError}</p>}
        </div>
        <div className="border-t border-slate-100 pt-3 sm:border-l sm:border-t-0 sm:pl-5 sm:pt-0 sm:text-right">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Current wholesale price / piece</p>
          <p className="mt-1 text-xl font-semibold tabular-nums tracking-tight text-slate-900">{loading ? "Loading…" : productError ? "Price unavailable" : priceLabel(product?.wholesalePrice, "Not configured")}</p>
        </div>
      </article>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <SummaryCard
          label="Previous price"
          value={loading ? "Loading…" : error ? "Unavailable" : latest ? priceLabel(latest.previousPrice) : "—"}
          detail={loading ? "Loading pricing records." : error ? "Price history could not be retrieved." : latest ? "Price recorded immediately before the latest change." : "No prior price change is recorded."}
          icon={<History size={16} />}
          tone="bg-slate-100 text-slate-600"
        />
        <SummaryCard
          label="Latest price change"
          value={loading ? "Loading…" : error ? "Unavailable" : changeTitle}
          detail={loading ? "Loading pricing records." : error ? "Price history could not be retrieved." : changeDetail}
          icon={changeIcon}
          tone={changeTone}
        />
        <SummaryCard
          label="Last updated"
          value={loading ? "Loading…" : error ? "Unavailable" : latest ? dateParts(latest.updatedAt).date : "—"}
          detail={loading ? "Loading pricing records." : error ? "Price history could not be retrieved." : latest ? dateParts(latest.updatedAt).time : "No update timestamp available."}
          icon={<History size={16} />}
          tone="bg-blue-50 text-blue-700"
        />
      </div>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-end justify-between gap-2 border-b border-slate-100 px-4 py-4 sm:px-5">
          <div><h2 className="text-sm font-semibold text-slate-900">Price changes</h2><p className="mt-1 text-xs text-slate-500">Historical pricing and audit records.</p></div>
          {!loading && !error && <span className="text-xs tabular-nums text-slate-500">{items.length.toLocaleString("en-IN")} {items.length === 1 ? "record" : "records"}</span>}
        </div>
        {error ? (
          <div role="alert" className="px-5 py-12 text-center"><CircleAlert className="mx-auto text-amber-600" size={20} /><p className="mt-2 text-sm font-semibold text-slate-800">Price history could not be loaded</p><p className="mt-1 text-xs text-slate-500">{error}</p></div>
        ) : (
          <div className="admin-scrollbar overflow-x-auto">
            <table className="w-full min-w-[760px] table-fixed text-left text-sm">
              <colgroup><col className="w-[19%]" /><col className="w-[19%]" /><col className="w-[23%]" /><col className="w-[21%]" /><col className="w-[18%]" /></colgroup>
              <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Previous price</th><th className="px-4 py-3 text-right">New price</th><th className="px-4 py-3">Change</th><th className="px-4 py-3">Changed by</th><th className="px-4 py-3">Date</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? <tr><td colSpan={5} className="px-4 py-12 text-center text-sm text-slate-500">Loading price history…</td></tr> : items.length === 0 ? <tr><td colSpan={5} className="px-4 py-12 text-center"><span className="mx-auto grid size-10 place-items-center rounded-xl bg-slate-100 text-slate-500"><ImageIcon size={18} /></span><p className="mt-3 text-sm font-semibold text-slate-800">No price changes recorded</p><p className="mt-1 text-xs text-slate-500">There are no historical price updates for this product.</p></td></tr> : items.map((row) => {
                  const oldPrice = cents(row.previousPrice);
                  const newPrice = cents(row.newPrice);
                  const rowDifference = oldPrice !== null && newPrice !== null ? newPrice - oldPrice : null;
                  const rowPercent = rowDifference !== null && oldPrice !== null ? percentChange(rowDifference, oldPrice) : null;
                  const actor = [row.updatedBy?.firstName, row.updatedBy?.lastName].filter(Boolean).join(" ");
                  const timestamp = dateParts(row.updatedAt);
                  return <tr key={row.id} className="transition-colors hover:bg-slate-50/70"><td className="px-4 py-3.5 tabular-nums text-slate-600">{priceLabel(row.previousPrice)}</td><td className="px-4 py-3.5 text-right font-semibold tabular-nums text-slate-900">{moneyFromCents(newPrice)}</td><td className="px-4 py-3.5">{row.previousPrice === null ? <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-2.5 py-1 text-[10px] font-semibold text-blue-700 ring-1 ring-inset ring-blue-200">Initial price</span> : rowDifference === null ? <span className="text-xs text-slate-400">Change unavailable</span> : <div className={`flex flex-col items-start ${rowDifference > BigInt(0) ? "text-emerald-700" : rowDifference < BigInt(0) ? "text-rose-700" : "text-slate-600"}`}><span className="inline-flex items-center gap-1 text-xs font-semibold tabular-nums">{rowDifference > BigInt(0) ? <ArrowUpRight size={14} /> : rowDifference < BigInt(0) ? <ArrowDownRight size={14} /> : <Minus size={13} />}{rowDifference === BigInt(0) ? "Unchanged" : signedMoney(rowDifference)}</span><span className="mt-0.5 pl-4 text-[10px] tabular-nums">{rowPercent ?? "Percentage unavailable"}</span></div>}</td><td className="px-4 py-3.5"><p className="break-words font-medium text-slate-800">{actor || "User unavailable"}</p>{row.updatedBy?.email && <p className="mt-0.5 break-all text-[10px] text-slate-500">{row.updatedBy.email}</p>}</td><td className="whitespace-nowrap px-4 py-3.5"><p className="text-xs text-slate-700">{timestamp.date}</p><p className="mt-0.5 text-[10px] text-slate-500">{timestamp.time}</p></td></tr>;
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </section>
  );
}
