"use client";

import { useCallback, useEffect, useState, type ChangeEvent, type ReactNode } from "react";
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleOff,
  FolderOpen,
  Image as ImageIcon,
  ImagePlus,
  Layers,
  LoaderCircle,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { apiErrorMessage } from "@/services/service-utils";
import {
  listCategories,
  createCategory,
  updateCategory,
  deleteCategory,
  deleteCategoryImage,
  uploadCategoryImage,
} from "@/services/category.service";
import {
  listCollections,
  createCollection,
  updateCollection,
  deleteCollection,
  deleteCollectionImage,
  uploadCollectionImage,
} from "@/services/collection.service";
import type { Category, CreateCategoryRequest } from "@/types/category";
import type { Collection, CreateCollectionRequest } from "@/types/collection";

type Entry = Category | Collection;
type Props = { kind: "categories" | "collections" };
type SummaryCounts = { total: number | null; active: number | null; inactive: number | null };
const blank: CreateCategoryRequest = {
  name: "",
  description: "",
  isActive: true,
  displayOrder: 0,
};
const inputClass = "mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-[#9D174D] focus:ring-2 focus:ring-rose-100";

function EntityImage({ src, name, className = "size-14" }: { src?: string | null; name?: string; className?: string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const failed = Boolean(src && failedSrc === src);
  if (!src || failed) return <span className={`grid shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-400 ${className}`} aria-label={name ? `${name} image unavailable` : "Image unavailable"}><ImageIcon size={18} /></span>;
  return <img src={src} alt={name ? `${name} image` : "Catalogue image"} onError={() => setFailedSrc(src)} className={`shrink-0 rounded-lg border border-slate-200 bg-slate-100 object-cover ${className}`} />;
}

function MetricCard({ icon, label, value, tone }: { icon: ReactNode; label: string; value: number | null; tone: "neutral" | "active" | "inactive" }) {
  const iconTone = tone === "active" ? "bg-emerald-50 text-emerald-700" : tone === "inactive" ? "bg-slate-100 text-slate-600" : "bg-rose-50 text-[#9D174D]";
  return <article className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm sm:p-4"><div className="flex items-center gap-2.5"><span className={`grid size-8 place-items-center rounded-lg ${iconTone}`}>{icon}</span><span className="text-xs font-medium text-slate-500">{label}</span></div><p className="mt-3 text-xl font-semibold tabular-nums text-slate-900">{value === null ? <span className="text-sm font-medium text-slate-400">Unavailable</span> : value.toLocaleString("en-IN")}</p></article>;
}

export default function CatalogueTaxonomyManager({ kind }: Props) {
  const isCategory = kind === "categories";
  const singular = isCategory ? "Category" : "Collection";
  const plural = isCategory ? "Categories" : "Collections";
  const singularLower = isCategory ? "category" : "collection";
  const subtitle = isCategory
    ? "Organize products and manage storefront visibility."
    : "Curate product collections and manage storefront visibility.";
  const [rows, setRows] = useState<Entry[]>([]);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const [summary, setSummary] = useState<SummaryCounts>({ total: null, active: null, inactive: null });
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Entry | null>(null);
  const [editing, setEditing] = useState<Entry | null>(null);
  const [form, setForm] = useState<CreateCategoryRequest>(blank);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState("");
  const [imagePreviewFailed, setImagePreviewFailed] = useState(false);
  const [removeImage, setRemoveImage] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const result = isCategory
        ? await listCategories({ page, pageSize: 10, search })
        : await listCollections({ page, pageSize: 10, search });
      setRows(result.items);
      setTotalItems(result.pagination.total);
      setTotalPages(Math.max(1, result.pagination.totalPages));
    } catch (error) {
      const message = apiErrorMessage(error, `Could not load ${kind}.`);
      setLoadError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [isCategory, page, search, kind]);

  const loadSummary = useCallback(async () => {
    setSummaryLoading(true);
    const fetchPage = (active?: boolean) => isCategory
      ? listCategories({ page: 1, pageSize: 1, active })
      : listCollections({ page: 1, pageSize: 1, active });
    try {
      const [all, active, inactive] = await Promise.all([
        fetchPage(),
        fetchPage(true),
        fetchPage(false),
      ]);
      setSummary({ total: all.pagination.total, active: active.pagination.total, inactive: inactive.pagination.total });
    } catch {
      setSummary({ total: null, active: null, inactive: null });
    } finally {
      setSummaryLoading(false);
    }
  }, [isCategory]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { void loadSummary(); }, [loadSummary]);
  useEffect(() => {
    if (!imageFile) {
      setImagePreview("");
      return;
    }
    const url = URL.createObjectURL(imageFile);
    setImagePreview(url);
    setImagePreviewFailed(false);
    return () => URL.revokeObjectURL(url);
  }, [imageFile]);

  const start = (entry?: Entry) => {
    setEditing(entry ?? null);
    setImageFile(null);
    setImagePreviewFailed(false);
    setRemoveImage(false);
    setModalOpen(true);
    setForm(entry
      ? { name: entry.name, description: entry.description ?? "", isActive: entry.isActive, displayOrder: entry.displayOrder }
      : { ...blank });
  };

  const selectImage = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    if (file && (file.size > 10 * 1024 * 1024 || !/^image\/(jpeg|png|webp)$/.test(file.type))) {
      toast.error("Choose a JPG, PNG, or WEBP image up to 10 MB.");
      event.currentTarget.value = "";
      return;
    }
    setImageFile(file);
    setRemoveImage(false);
    setImagePreviewFailed(false);
    event.currentTarget.value = "";
  };

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const payload = {
        name: form.name,
        description: form.description || null,
        isActive: form.isActive,
        displayOrder: form.displayOrder,
      };
      let saved: Entry;
      if (isCategory) {
        saved = editing
          ? await updateCategory(editing.id, payload)
          : await createCategory(payload);
        setEditing(saved);
        if (imageFile) await uploadCategoryImage(saved.id, imageFile);
        else if (removeImage && editing) await deleteCategoryImage(saved.id);
      } else {
        saved = editing
          ? await updateCollection(editing.id, payload as CreateCollectionRequest)
          : await createCollection(payload as CreateCollectionRequest);
        setEditing(saved);
        if (imageFile) await uploadCollectionImage(saved.id, imageFile);
        else if (removeImage && editing) await deleteCollectionImage(saved.id);
      }
      toast.success(`${singular} ${editing ? "updated" : "created"}.`);
      setEditing(null);
      setImageFile(null);
      setRemoveImage(false);
      setModalOpen(false);
      await Promise.all([load(), loadSummary()]);
    } catch (error) {
      toast.error(apiErrorMessage(error, `Could not save ${singularLower}.`));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (entry: Entry) => {
    if (isCategory) await deleteCategory(entry.id);
    else await deleteCollection(entry.id);
    toast.success(`${singular} deleted.`);
    await Promise.all([load(), loadSummary()]);
  };

  const closeModal = (open: boolean) => {
    if (!open && !busy) {
      setModalOpen(false);
      setImageFile(null);
      setRemoveImage(false);
      setImagePreviewFailed(false);
    }
  };

  const titleIcon = isCategory ? <Layers size={20} /> : <FolderOpen size={20} />;
  const previewUrl = imageFile ? imagePreview : editing?.imageUrl && !removeImage ? editing.imageUrl : "";
  const resultStart = totalItems === 0 ? 0 : (page - 1) * 10 + 1;
  const resultEnd = Math.min(page * 10, totalItems);

  return (
    <section className="mx-auto w-full max-w-[1500px] space-y-5 text-slate-800">
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}
        title={`Delete ${singularLower}?`}
        description={deleteTarget
          ? isCategory
            ? `Delete “${deleteTarget.name}”? ${deleteTarget.productCount === null || deleteTarget.productCount === undefined ? "Its associated product count is unavailable." : `It currently has ${deleteTarget.productCount} associated products.`} The server prevents deletion while products are assigned; reassign or deactivate this category first.`
            : `Delete “${deleteTarget.name}”? Associated products are preserved when a collection is deleted.`
          : "This action cannot be undone."}
        confirmText={`Delete ${singularLower}`}
        variant="destructive"
        icon={<AlertTriangle size={18} />}
        onConfirm={async () => {
          if (!deleteTarget) return;
          try { await remove(deleteTarget); setDeleteTarget(null); }
          catch (error) { toast.error(apiErrorMessage(error, `Could not delete ${singularLower}.`)); }
        }}
      />

      <header className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="flex min-w-0 items-center gap-3"><span className="grid size-11 shrink-0 place-items-center rounded-xl bg-rose-50 text-[#9D174D]">{titleIcon}</span><div className="min-w-0"><p className="text-[10px] font-semibold uppercase tracking-[.16em] text-[#9D174D]">Catalogue management</p><h1 className="mt-0.5 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">{plural}</h1><p className="mt-1 text-xs text-slate-500">{subtitle}</p></div></div>
        <button type="button" onClick={() => start()} className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-[#9D174D] px-4 text-sm font-semibold text-white transition hover:bg-[#83133f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 focus-visible:ring-offset-2"><Plus size={16} />Add {singularLower}</button>
      </header>

      <section aria-label={`${plural} summary`} className="grid gap-3 sm:grid-cols-3">
        {summaryLoading ? [0, 1, 2].map((index) => <div key={index} className="h-24 animate-pulse rounded-xl border border-slate-200 bg-white" />) : <>
          <MetricCard icon={<Boxes size={16} />} label={`Total ${kind}`} value={summary.total} tone="neutral" />
          <MetricCard icon={<CheckCircle2 size={16} />} label={`Active ${kind}`} value={summary.active} tone="active" />
          <MetricCard icon={<CircleOff size={16} />} label={`Inactive ${kind}`} value={summary.inactive} tone="inactive" />
        </>}
      </section>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 p-4 sm:p-5"><div className="mb-4 flex flex-wrap items-end justify-between gap-2"><div><h2 className="text-sm font-semibold text-slate-900">{isCategory ? "Category" : "Collection"} directory</h2><p className="mt-1 text-xs text-slate-500">Manage names, product associations and display order.</p></div><span className="text-xs tabular-nums text-slate-500">{loading ? "Loading results…" : `${totalItems.toLocaleString("en-IN")} ${search ? "matching " : ""}${totalItems === 1 ? singularLower : kind}`}</span></div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center"><label className="relative block w-full max-w-lg"><Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input aria-label={`Search ${kind}`} value={search} onChange={(event) => { setPage(1); setSearch(event.target.value); }} placeholder={`Search ${kind} by name or description`} className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-10 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-[#9D174D] focus:ring-2 focus:ring-rose-100" />{search && <button type="button" onClick={() => { setSearch(""); setPage(1); }} aria-label="Clear search" className="absolute right-2 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300">×</button>}</label></div>
        </div>
        {loadError && <div role="alert" className="m-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-800"><span>{loadError}</span><button type="button" onClick={() => void load()} className="rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300">Try again</button></div>}
        <div className="admin-scrollbar overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500"><tr><th className="w-[47%] px-4 py-3.5">{singular}</th><th className="w-[14%] px-4 py-3.5 text-center">Products</th><th className="w-[14%] px-4 py-3.5 text-center">Display order</th><th className="w-[13%] px-4 py-3.5 text-center">Status</th><th className="w-[12%] px-4 py-3.5 text-center">Actions</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? Array.from({ length: 5 }, (_, index) => <tr key={index} aria-hidden="true">{[0, 1, 2, 3, 4].map((column) => <td key={column} className="px-4 py-4"><span className={`block h-4 animate-pulse rounded bg-slate-100 ${column === 0 ? "w-56" : "mx-auto w-16"}`} /></td>)}</tr>) : loadError ? <tr><td colSpan={5} className="px-4 py-10 text-center text-xs text-slate-500">Catalogue results could not be displayed. Use Try again above.</td></tr> : rows.length === 0 ? <tr><td colSpan={5} className="px-4 py-12 text-center"><span className="mx-auto grid size-10 place-items-center rounded-full bg-slate-100 text-slate-500">{titleIcon}</span><span className="mt-3 block text-sm font-semibold text-slate-800">{search ? `No matching ${kind}` : `No ${kind} yet`}</span><span className="mt-1 block text-xs text-slate-500">{search ? "Try another name or clear the current search." : `Add a ${singularLower} to organize the product catalogue.`}</span>{search && <button type="button" onClick={() => { setSearch(""); setPage(1); }} className="mt-3 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50">Clear search</button>}</td></tr> : rows.map((entry) => <tr key={entry.id} className="transition-colors hover:bg-slate-50/80"><td className="px-4 py-3"><div className="flex min-w-0 items-center gap-3"><EntityImage src={entry.imageUrl} name={entry.name} /><div className="min-w-0"><p className="break-words font-semibold text-slate-800">{entry.name || `${singular} name unavailable`}</p><p title={entry.description || undefined} className="mt-0.5 max-w-[42rem] text-xs leading-relaxed text-slate-500 line-clamp-2">{entry.description || "No description provided"}</p></div></div></td><td className="px-4 py-3 text-center font-medium tabular-nums text-slate-700">{entry.productCount === null || entry.productCount === undefined ? <span className="text-slate-400">Unavailable</span> : entry.productCount.toLocaleString("en-IN")}</td><td className="px-4 py-3 text-center tabular-nums text-slate-700">{entry.displayOrder}</td><td className="px-4 py-3 text-center"><span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold ring-1 ring-inset ${entry.isActive ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : "bg-slate-100 text-slate-600 ring-slate-200"}`}>{entry.isActive ? "Active" : "Inactive"}</span></td><td className="px-4 py-3"><div className="flex justify-center gap-1"><button type="button" title={`Edit ${entry.name}`} aria-label={`Edit ${entry.name}`} onClick={() => start(entry)} className="grid size-9 place-items-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"><Pencil size={16} /></button><button type="button" title={`Delete ${entry.name}`} aria-label={`Delete ${entry.name}`} onClick={() => setDeleteTarget(entry)} className="grid size-9 place-items-center rounded-lg text-rose-600 transition hover:bg-rose-50 hover:text-rose-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"><Trash2 size={16} /></button></div></td></tr>)}
            </tbody>
          </table>
        </div>
        <footer className="flex flex-col gap-3 border-t border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"><span className="text-xs tabular-nums text-slate-500">{loading ? `Page ${page} of ${totalPages}` : totalItems === 0 ? "Showing 0 results" : `Showing ${resultStart}–${resultEnd} of ${totalItems.toLocaleString("en-IN")}`} · Page {page} of {totalPages}</span><div className="flex items-center gap-2"><button type="button" disabled={page <= 1 || loading} onClick={() => setPage((current) => current - 1)} aria-label="Previous page" className="grid size-9 place-items-center rounded-lg border border-slate-300 text-slate-600 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 disabled:cursor-not-allowed disabled:opacity-40"><ChevronLeft size={16} /></button><button type="button" disabled={page >= totalPages || loading} onClick={() => setPage((current) => current + 1)} aria-label="Next page" className="grid size-9 place-items-center rounded-lg border border-slate-300 text-slate-600 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 disabled:cursor-not-allowed disabled:opacity-40"><ChevronRight size={16} /></button></div></footer>
      </section>

      <Dialog open={modalOpen} onOpenChange={closeModal}>
        <DialogContent className="flex h-[min(760px,calc(100dvh-1rem))] w-[calc(100%-1rem)] max-w-xl flex-col gap-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-0 shadow-2xl sm:w-[calc(100%-2rem)]">
          <DialogHeader className="shrink-0 border-b border-slate-100 px-4 py-4 pr-14 sm:px-5"><div className="flex items-start gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-lg bg-rose-50 text-[#9D174D]">{titleIcon}</span><div><p className="text-[10px] font-semibold uppercase tracking-[.15em] text-[#9D174D]">Catalogue management</p><DialogTitle className="mt-0.5 text-lg font-semibold text-slate-900">{editing ? `Edit ${singularLower}` : `Add ${singularLower}`}</DialogTitle><DialogDescription className="mt-1 text-xs text-slate-500">Set the name, description and storefront settings for this {singularLower}.</DialogDescription></div></div></DialogHeader>
          <form onSubmit={(event) => void save(event)} className="admin-scrollbar min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
            <div className="space-y-4">
              <label className="block text-xs font-medium text-slate-700">Name <span className="text-rose-700">*</span><input required maxLength={120} placeholder={`Enter ${singularLower} name`} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} className={inputClass} /></label>
              <label className="block text-xs font-medium text-slate-700">Description <span className="font-normal text-slate-400">(optional)</span><textarea rows={4} maxLength={1000} placeholder={`Write a short ${singularLower} description`} value={form.description ?? ""} onChange={(event) => setForm({ ...form, description: event.target.value })} className="mt-1.5 w-full resize-y rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-normal text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-[#9D174D] focus:ring-2 focus:ring-rose-100" /></label>
              <section className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5"><div className="mb-3"><h3 className="text-xs font-semibold text-slate-800">{singular} image</h3><p className="mt-1 text-[11px] text-slate-500">JPG, PNG or WEBP · maximum 10 MB.</p></div><div className="flex flex-col gap-3 sm:flex-row sm:items-center"><div className="flex min-h-24 min-w-28 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white p-2">{previewUrl && !imagePreviewFailed ? <img src={previewUrl} alt={`${singular} image preview`} onError={() => setImagePreviewFailed(true)} className="max-h-32 max-w-32 rounded-md object-cover" /> : imagePreviewFailed && previewUrl ? <span className="grid size-16 place-items-center rounded-lg bg-slate-100 text-slate-400"><ImageIcon size={20} /></span> : <span className="grid size-10 place-items-center rounded-full bg-slate-100 text-slate-500"><ImagePlus size={18} /></span>}</div><div className="min-w-0 flex-1"><label className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 focus-within:ring-2 focus-within:ring-rose-300"><ImagePlus size={14} />{previewUrl ? "Replace image" : "Choose image"}<input type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" onChange={selectImage} className="sr-only" /></label><p className="mt-2 truncate text-xs text-slate-500">{imageFile?.name ?? (removeImage ? "Image will be removed when saved" : editing?.imageUrl ? "Current stored image" : "No image selected")}</p>{previewUrl && <button type="button" onClick={() => { setImageFile(null); setRemoveImage(true); setImagePreviewFailed(false); }} className="mt-2 inline-flex min-h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-rose-700 transition hover:bg-rose-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"><Trash2 size={13} />Remove image</button>}</div></div></section>
              <section className="rounded-xl border border-slate-200 p-3.5"><div className="mb-3"><h3 className="text-xs font-semibold text-slate-800">Storefront settings</h3><p className="mt-1 text-[11px] text-slate-500">Display order is applied by the existing storefront catalogue sorting.</p></div><div className="grid gap-3 sm:grid-cols-2"><label className="block text-xs font-medium text-slate-700">Display order<input type="number" min={0} value={form.displayOrder ?? 0} onChange={(event) => setForm({ ...form, displayOrder: Number(event.target.value) })} className={inputClass} /><span className="mt-1 block text-[11px] font-normal text-slate-500">A lower number appears earlier.</span></label><label className="flex min-h-[4.4rem] cursor-pointer items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/60 px-3"><span><span className="block text-xs font-semibold text-slate-800">Active {singularLower}</span><span className="mt-0.5 block text-[11px] text-slate-500">Controls the saved active status.</span></span><input type="checkbox" checked={form.isActive ?? true} onChange={(event) => setForm({ ...form, isActive: event.target.checked })} className="size-4 shrink-0 accent-[#9D174D]" /></label></div></section>
            </div>
            <footer className="sticky bottom-0 mt-5 flex flex-col-reverse gap-2 border-t border-slate-100 bg-white py-3 sm:flex-row sm:items-center sm:justify-end"><button type="button" disabled={busy} onClick={() => closeModal(false)} className="min-h-10 rounded-lg border border-slate-300 px-4 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 disabled:opacity-50">Cancel</button><button type="submit" disabled={busy} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[#9D174D] px-4 text-xs font-semibold text-white transition hover:bg-[#83133f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60">{busy ? <LoaderCircle size={14} className="animate-spin" /> : editing ? <CheckCircle2 size={14} /> : <Plus size={14} />}{busy ? "Saving…" : editing ? "Save changes" : `Create ${singularLower}`}</button></footer>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
