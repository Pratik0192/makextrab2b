"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Image as ImageIcon,
  ImagePlus,
  LoaderCircle,
  Package,
  Plus,
  Search,
  Star,
  Trash2,
  Pencil,
  History,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { apiErrorMessage } from "@/services/service-utils";
import { productSaveError } from "@/services/product-form-errors";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import {
  createProduct,
  deleteProduct,
  deleteProductImage,
  getAdminProduct,
  getAdminProducts,
  saveProductImageOrder,
  updateProduct,
  uploadProductImages,
} from "@/services/product.service";
import { listCategories } from "@/services/category.service";
import { listCollections } from "@/services/collection.service";
import api from "@/lib/axios";
import { HsnCodeSelect, type HsnOption } from "@/components/common/HsnCodeSelect";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { Category } from "@/types/category";
import type { Collection } from "@/types/collection";
import type {
  AdminProduct,
  AdminProductImage,
  CreateProductRequest,
} from "@/types/product";

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ACCEPTED_TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};
const inputClass =
  "h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-[#9D174D] focus:ring-2 focus:ring-[#9D174D]/15 disabled:cursor-not-allowed disabled:bg-slate-50";
const textareaClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-[#9D174D] focus:ring-2 focus:ring-[#9D174D]/15";
const labelClass = "mb-1.5 block text-xs font-medium text-slate-700";

type DraftImage = {
  key: string;
  file?: File;
  existing?: AdminProductImage;
  preview: string;
};

function emptyForm(): CreateProductRequest {
  return {
    name: "",
    sku: "",
    wholesalePrice: "",
    categoryId: "",
    collectionId: null,
    hsnSacId: null,
    shortDescription: "",
    description: "",
    fabric: "",
    colour: "",
    workOrDesign: "",
    length: "",
    minimumOrderQuantity: 10,
    packSize: null,
    isActive: true,
    isFeatured: false,
    isNewArrival: false,
    displayOrder: 0,
  };
}

function ImagePreview({
  image,
  onRemove,
  onPrimary,
  isPrimary,
  onMoveUp,
  onMoveDown,
  canMoveUp,
  canMoveDown,
}: {
  image: DraftImage;
  onRemove: () => void;
  onPrimary: () => void;
  isPrimary: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
  canMoveUp: boolean;
  canMoveDown: boolean;
}) {
  return (
    <article className="min-w-0 rounded-xl border border-slate-200 bg-white p-2.5 shadow-sm">
      <div className="relative aspect-square overflow-hidden rounded-lg border border-slate-100 bg-slate-100">
        <img
          src={image.preview}
          alt={
            image.existing?.altText ??
            image.file?.name ??
            "Product image preview"
          }
          className="h-full w-full object-cover"
        />
        <button
          type="button"
          onClick={onRemove}
          aria-label="Remove image"
          className="absolute right-1.5 top-1.5 grid size-8 place-items-center rounded-lg border border-slate-200 bg-white/95 text-rose-700 shadow-sm transition hover:bg-rose-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"
        >
          <Trash2 size={14} />
        </button>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onPrimary}
          aria-pressed={isPrimary}
          className={
            "inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[10px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 " +
            (isPrimary
              ? "bg-rose-50 font-semibold text-[#9D174D]"
              : "text-slate-500 hover:bg-slate-50 hover:text-slate-800")
          }
        >
          <Star size={12} fill={isPrimary ? "currentColor" : "none"} />
          {isPrimary ? "Primary" : "Set primary"}
        </button>
        <span className="flex rounded-md border border-slate-200 bg-white">
          <button
            type="button"
            onClick={onMoveUp}
            aria-label="Move image earlier"
            disabled={!canMoveUp}
            className="grid size-7 place-items-center rounded-l-md text-slate-500 transition hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 disabled:cursor-not-allowed disabled:opacity-30"
          >
            <ArrowUp size={12} />
          </button>
          <button
            type="button"
            onClick={onMoveDown}
            aria-label="Move image later"
            disabled={!canMoveDown}
            className="grid size-7 place-items-center rounded-r-md text-slate-500 transition hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 disabled:cursor-not-allowed disabled:opacity-30"
          >
            <ArrowDown size={12} />
          </button>
        </span>
      </div>
      <p className="mt-1 truncate text-[10px] text-slate-500" title={image.file?.name ?? image.existing?.altText ?? "Uploaded image"}>
        {image.file?.name ?? "Uploaded image"}
      </p>
    </article>
  );
}

function FormSectionTitle({ title, description }: { title: string; description: string }) {
  return <div className="border-b border-slate-100 pb-3"><h3 className="text-sm font-semibold text-slate-900">{title}</h3><p className="mt-1 text-xs text-slate-500">{description}</p></div>;
}

export default function ProductsPage() {
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [hsnOptions, setHsnOptions] = useState<HsnOption[]>([]);
  const [hsnLoading, setHsnLoading] = useState(true);
  const [hsnError, setHsnError] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [loadErrorMessage, setLoadErrorMessage] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [collectionFilter, setCollectionFilter] = useState("");
  const [activeFilter, setActiveFilter] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<AdminProduct | null>(null);
  const [form, setForm] = useState<CreateProductRequest>(emptyForm());
  const [draftImages, setDraftImages] = useState<DraftImage[]>([]);
  const [removedImageIds, setRemovedImageIds] = useState<string[]>([]);
  const [primaryKey, setPrimaryKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<AdminProduct | null>(null);
  const [wholesalePriceError, setWholesalePriceError] = useState("");

  async function loadProducts() {
    setLoading(true);
    setLoadError(false);
    setLoadErrorMessage("");
    try {
      const response = await getAdminProducts({
        page,
        pageSize: 20,
        search,
        categoryId: categoryFilter || undefined,
        collectionId: collectionFilter || undefined,
        active: activeFilter === "" ? undefined : activeFilter === "true",
      });
      setProducts(response.items);
      setTotalPages(Math.max(1, response.pagination.totalPages));
      setTotalItems(response.pagination.total);
    } catch (caught: unknown) {
      setLoadError(true);
      setLoadErrorMessage(apiErrorMessage(caught, "Could not load products."));
    } finally {
      setLoading(false);
    }
  }

  async function loadHsnOptions() {
    setHsnLoading(true);
    setHsnError("");
    try {
      const response = await api.get("/api/admin/settings/hsn");
      setHsnOptions(
        (response.data.items ?? []).filter((item: HsnOption) => item.isActive),
      );
    } catch (caught: unknown) {
      setHsnError(apiErrorMessage(caught, "Could not load HSN/SAC codes."));
    } finally {
      setHsnLoading(false);
    }
  }

  useEffect(() => {
    void loadProducts();
    void Promise.all([
      listCategories({ pageSize: 100 }),
      listCollections({ pageSize: 100 }),
    ])
      .then(([categoryPage, collectionPage]) => {
        setCategories(categoryPage.items);
        setCollections(collectionPage.items);
      })
      .catch((caught: unknown) =>
        setError(apiErrorMessage(caught, "Could not load catalogue filters.")),
      );
  }, [page, search, categoryFilter, collectionFilter, activeFilter]);

  useEffect(() => {
    void loadHsnOptions();
  }, []);

  const orderedImages = useMemo(() => draftImages, [draftImages]);

  function revokeDraftPreviews(images: DraftImage[]) {
    images.forEach((image) => {
      if (image.file) URL.revokeObjectURL(image.preview);
    });
  }

  function startAdd() {
    setEditing(null);
    setForm(emptyForm());
    setDraftImages([]);
    setRemovedImageIds([]);
    setPrimaryKey("");
    setError("");
    setWholesalePriceError("");
    setDialogOpen(true);
  }

  function startEdit(product: AdminProduct) {
    setEditing(product);
    setForm({
      name: product.name,
      sku: product.sku,
      wholesalePrice: product.wholesalePrice ?? "",
      categoryId: product.categoryId,
      collectionId: product.collectionId,
      hsnSacId: product.hsnSacId,
      shortDescription: product.shortDescription,
      description: product.description,
      fabric: product.fabric,
      colour: product.colour,
      workOrDesign: product.workOrDesign,
      length: product.length,
      minimumOrderQuantity: 10,
      packSize: product.packSize,
      isActive: product.isActive,
      isFeatured: product.isFeatured,
      isNewArrival: product.isNewArrival,
      displayOrder: product.displayOrder,
    });
    setDraftImages(
      product.images.map((image) => ({
        key: "existing:" + image.id,
        existing: image,
        preview: image.imageUrl,
      })),
    );
    setRemovedImageIds([]);
    const primaryImage =
      product.images.find((image) => image.isPrimary) ?? product.images[0];
    setPrimaryKey(primaryImage ? "existing:" + primaryImage.id : "");
    setError("");
    setWholesalePriceError("");
    setDialogOpen(true);
  }

  function closeDialog(open: boolean) {
    if (!open) revokeDraftPreviews(draftImages);
    setDialogOpen(open);
  }

  function updateField<K extends keyof CreateProductRequest>(
    key: K,
    value: CreateProductRequest[K],
  ) {
    setForm((previous) => ({ ...previous, [key]: value }));
    setError("");
    if (key === "wholesalePrice") setWholesalePriceError("");
  }

  function addFiles(fileList: FileList | null) {
    if (!fileList) return;
    const additions = Array.from(fileList);
    const currentCount = draftImages.length;
    if (currentCount + additions.length > 12) {
      setError("A product can have at most 12 images.");
      toast.error("Too many images", {
        description: "A product can have at most 12 images.",
      });
      return;
    }
    for (const file of additions) {
      const extension = "." + (file.name.split(".").pop()?.toLowerCase() ?? "");
      if (file.size > MAX_FILE_BYTES) {
        setError("Each image must be 10 MB or smaller.");
        toast.error("Image too large", {
          description: "The selected image exceeds the 10 MB file size limit.",
        });
        return;
      }
      if (file.size === 0 || ACCEPTED_TYPES[extension] !== file.type) {
        setError("Choose JPG, JPEG, PNG, or WEBP images.");
        toast.error("Invalid image format", {
          description: "Please upload JPG, PNG or WEBP images only.",
        });
        return;
      }
    }
    const drafts = additions.map((file) => ({
      key: "new:" + crypto.randomUUID(),
      file,
      preview: URL.createObjectURL(file),
    }));
    if (!primaryKey && drafts.length) setPrimaryKey(drafts[0].key);
    setDraftImages((previous) => [...previous, ...drafts]);
    setError("");
  }

  function removeDraftImage(image: DraftImage) {
    if (image.file) URL.revokeObjectURL(image.preview);
    if (image.existing)
      setRemovedImageIds((ids) => [...ids, image.existing!.id]);
    const remaining = draftImages.filter((item) => item.key !== image.key);
    setDraftImages(remaining);
    if (primaryKey === image.key) setPrimaryKey(remaining[0]?.key ?? "");
  }

  function moveDraftImage(index: number, delta: number) {
    const target = index + delta;
    if (target < 0 || target >= draftImages.length) return;
    const reordered = [...draftImages];
    [reordered[index], reordered[target]] = [
      reordered[target],
      reordered[index],
    ];
    setDraftImages(reordered);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setError("");
    if (!form.name.trim()) {
      const message = "Please enter a product name.";
      setError(message);
      toast.error("Product name required", { description: message });
      return;
    }
    if (!form.sku.trim()) {
      const message = "Please enter a product SKU.";
      setError(message);
      toast.error("Product SKU required", { description: message });
      return;
    }
    if (!form.categoryId) {
      setError("Please select a category.");
      toast.error("Category required", {
        description: "Please select a category for this product.",
      });
      return;
    }
    const wholesalePrice = form.wholesalePrice.trim();
    if (
      !/^\d{1,10}(?:\.\d{1,2})?$/.test(wholesalePrice) ||
      Number(wholesalePrice) <= 0
    ) {
      const message =
        "Enter a valid wholesale price greater than zero, with up to two decimal places.";
      setWholesalePriceError(message);
      toast.error("Wholesale price required", { description: message });
      return;
    }
    if (
      form.packSize !== null &&
      form.packSize !== undefined &&
      (!Number.isInteger(form.packSize) || form.packSize < 1)
    ) {
      setError("Pack size must be a positive whole number.");
      return;
    }
    setSaving(true);
    try {
      const payload: CreateProductRequest = {
        ...form,
        name: form.name.trim(),
        sku: form.sku.trim().toUpperCase(),
        wholesalePrice,
        collectionId: form.collectionId || null,
      };
      if (editing) {
        await updateProduct(editing.id, payload);
        const files = draftImages
          .filter((image) => image.file)
          .map((image) => image.file!);
        if (files.length) await uploadProductImages(editing.id, files);
        for (const imageId of removedImageIds)
          await deleteProductImage(editing.id, imageId);
        const saved = await getAdminProduct(editing.id);
        if (saved.images.length) {
          const originalIds = new Set(editing.images.map((image) => image.id));
          const newImages = saved.images
            .filter((image) => !originalIds.has(image.id))
            .sort((a, b) => a.displayOrder - b.displayOrder);
          let newIndex = 0;
          const finalOrder = draftImages
            .map((draft) => {
              if (draft.existing) return draft.existing.id;
              const newImage = newImages[newIndex++];
              return newImage?.id ?? "";
            })
            .filter(Boolean);
          const selectedPrimaryId = primaryKey.startsWith("existing:")
            ? primaryKey.slice("existing:".length)
            : primaryKey.startsWith("new:")
              ? (newImages[
                  draftImages
                    .filter((draft) => draft.file)
                    .findIndex((draft) => draft.key === primaryKey)
                ]?.id ?? "")
              : "";
          const allIds = new Set(saved.images.map((image) => image.id));
          const normalizedOrder = finalOrder.filter((id) => allIds.has(id));
          for (const image of saved.images)
            if (!normalizedOrder.includes(image.id))
              normalizedOrder.push(image.id);
          const chosenPrimary = allIds.has(selectedPrimaryId)
            ? selectedPrimaryId
            : normalizedOrder[0];
          await saveProductImageOrder(
            editing.id,
            normalizedOrder.map((id, index) => ({
              id,
              displayOrder: index,
              isPrimary: id === chosenPrimary,
            })),
          );
        }
      } else {
        const files = draftImages
          .filter((image) => image.file)
          .map((image) => image.file!);
        const primaryIndex = Math.max(
          0,
          files.findIndex(
            (file) =>
              draftImages.find((image) => image.file === file)?.key ===
              primaryKey,
          ),
        );
        await createProduct(payload, files, primaryIndex);
      }
      revokeDraftPreviews(draftImages);
      setDialogOpen(false);
      setEditing(null);
      setDraftImages([]);
      setForm(emptyForm());
      await loadProducts();
      toast.success(editing ? "Product updated" : "Product created", {
        description: editing
          ? "Your product changes have been saved."
          : "The product has been added to the catalogue.",
      });
    } catch (caught: unknown) {
      const result = productSaveError(
        caught,
        Boolean(editing),
        form.sku.trim().toUpperCase(),
      );
      const response = (
        caught as {
          response?: {
            data?: { error?: { field?: string; message?: string } };
          };
        }
      ).response?.data?.error;
      if (response?.field === "wholesalePrice")
        setWholesalePriceError(response.message ?? result.message);
      toast.error(result.title, { description: result.message });
    } finally {
      setSaving(false);
    }
  }

  async function deleteOne(product: AdminProduct) {
    try {
      const result = await deleteProduct(product.id);
      toast.success(
        result.deactivated
          ? "Product deactivated because stock records must be preserved."
          : "Product deleted successfully.",
      );
      await loadProducts();
    } catch (caught: unknown) {
      toast.error(apiErrorMessage(caught, "The product could not be deleted."));
    }
  }

  return (
    <div className="w-full space-y-5 pb-8">
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Delete product?"
        icon={<Trash2 size={17} />}
        description={
          deleteTarget
            ? `Delete “${deleteTarget.name}”? Products with stock history will be deactivated to preserve records.`
            : "This action cannot be undone."
        }
        confirmText="Delete product"
        variant="destructive"
        onConfirm={async () => {
          if (deleteTarget) await deleteOne(deleteTarget);
          setDeleteTarget(null);
        }}
      />
      <header className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="flex min-w-0 items-center gap-3"><span className="grid size-11 shrink-0 place-items-center rounded-xl bg-rose-50 text-[#9D174D]"><Package size={20} /></span><div className="min-w-0"><p className="text-[10px] font-semibold uppercase tracking-[.16em] text-[#9D174D]">Catalogue management</p><h1 className="mt-0.5 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">Products</h1><p className="mt-1 text-xs text-slate-500">Manage product details, wholesale pricing, images and storefront visibility.</p></div></div>
        <button
          type="button"
          onClick={startAdd}
          className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-[#9D174D] px-4 text-sm font-semibold text-white transition hover:bg-[#83133f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 focus-visible:ring-offset-2"
        >
          <Plus size={16} /> Add product
        </button>
      </header>
      {error && !dialogOpen && !loadError && (
        <p
          role="alert"
          className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {error}
        </p>
      )}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-200 p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div><h2 className="text-base font-semibold text-slate-900">Product register</h2><p className="mt-1 text-sm text-slate-500">Manage catalogue information and product availability.</p></div>
          <span className="text-xs tabular-nums text-slate-500">{loading ? "Loading products…" : loadError ? "Product count unavailable" : `${totalItems.toLocaleString("en-IN")} ${search || categoryFilter || collectionFilter || activeFilter ? "matching " : ""}${totalItems === 1 ? "product" : "products"}`}</span>
        </div>
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search
            size={16}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
          />
          <input
            aria-label="Search products"
            value={search}
            onChange={(event) => {
              setPage(1);
              setSearch(event.target.value);
            }}
            placeholder="Search by product name or SKU"
          className={`${inputClass} pl-9`}
          />
        </div>
        <select
          aria-label="Filter category"
          value={categoryFilter}
          onChange={(event) => {
            setPage(1);
            setCategoryFilter(event.target.value);
          }}
          className={`${inputClass} lg:w-48`}
        >
          <option value="">All categories</option>
          {categories.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter collection"
          value={collectionFilter}
          onChange={(event) => {
            setPage(1);
            setCollectionFilter(event.target.value);
          }}
          className={`${inputClass} lg:w-48`}
        >
          <option value="">All collections</option>
          {collections.map((collection) => (
            <option key={collection.id} value={collection.id}>
              {collection.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter product status"
          value={activeFilter}
          onChange={(event) => {
            setPage(1);
            setActiveFilter(event.target.value);
          }}
          className={`${inputClass} lg:w-36`}
        >
          <option value="">All status</option>
          <option value="true">Active</option>
          <option value="false">Inactive</option>
        </select>
      </div>
      </div>
        <TooltipProvider>
        <div className="admin-scrollbar overflow-x-auto">
          <table className="w-full min-w-[1120px] text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3 text-left">Product</th>
                <th className="px-4 py-3 text-left">SKU</th>
                <th className="px-4 py-3 text-right">Wholesale price / piece</th>
                <th className="px-4 py-3 text-left">Category / Collection</th>
                <th className="px-4 py-3 text-left">HSN code</th>
                <th className="px-4 py-3 text-center">MOQ</th>
                {/* <th className="px-4 py-3">Flags</th> */}
                <th className="px-4 py-3 text-center">Status</th>
                <th className="px-4 py-3 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-4 py-16 text-center text-slate-500"
                  >
                    <LoaderCircle
                      className="mr-2 inline animate-spin"
                      size={16}
                    />
                    Loading products…
                  </td>
                </tr>
              ) : loadError ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center">
                    <CircleAlert className="mx-auto text-amber-600" size={20} />
                    <p className="mt-2 text-sm font-semibold text-slate-800">Products could not be loaded</p>
                    <p className="mt-1 text-xs text-slate-500">{loadErrorMessage || "Check your connection and try again."}</p>
                    <button type="button" onClick={() => void loadProducts()} className="mt-3 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300">Try again</button>
                  </td>
                </tr>
              ) : products.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center">
                    <span className="mx-auto grid size-10 place-items-center rounded-xl bg-slate-100 text-slate-500"><ImageIcon size={18} /></span>
                    <p className="mt-3 text-sm font-semibold text-slate-800">{search || categoryFilter || collectionFilter || activeFilter ? "No matching products" : "No products yet"}</p>
                    <p className="mt-1 text-xs text-slate-500">{search || categoryFilter || collectionFilter || activeFilter ? "Try another search or clear the product filters." : "Add a product to begin building the catalogue."}</p>
                    {(search || categoryFilter || collectionFilter || activeFilter) && <button type="button" onClick={() => { setSearch(""); setCategoryFilter(""); setCollectionFilter(""); setActiveFilter(""); setPage(1); }} className="mt-3 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Clear filters</button>}
                  </td>
                </tr>
              ) : (
                products.map((product) => (
                  <tr key={product.id} className="transition-colors hover:bg-slate-50/70">
                    <td className="max-w-[280px] px-4 py-3">
                      <div className="flex min-w-0 items-center gap-3 text-left">
                        <div className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
                          {product.images?.[0] ? (
                            <img
                              src={product.images[0].imageUrl}
                              alt={product.images[0].altText ?? product.name}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <ImageIcon size={19} className="text-slate-400" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="break-words font-semibold text-slate-800">{product.name || "Product name unavailable"}</p>
                          <p className="mt-0.5 truncate text-xs text-slate-500">{product.fabric || product.workOrDesign || "Fabric details not provided"}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">
                      {product.sku || "—"}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums text-slate-800">
                      {product.wholesalePrice === null || product.wholesalePrice === undefined || product.wholesalePrice.trim() === "" ? (
                        <span className="font-medium text-amber-700">Not configured</span>
                      ) : (
                        Number.isFinite(Number(product.wholesalePrice))
                          ? new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(product.wholesalePrice))
                          : <span className="font-medium text-slate-400">Price unavailable</span>
                      )}
                    </td>
                    <td className="max-w-[190px] px-4 py-3 text-left">
                      <p className="break-words font-medium text-slate-800">{product.category?.name ?? "Category unavailable"}</p>
                      <p className="mt-0.5 break-words text-xs text-slate-500">
                        {product.collection?.name ?? "No collection"}
                      </p>
                    </td>
                    <td className="max-w-[190px] px-4 py-3 text-left">
                      <p className="font-mono text-xs font-semibold text-slate-700">{product.hsnSac?.code ?? "—"}</p>
                      {product.hsnSac?.description ? (
                        <Tooltip>
                          <TooltipTrigger asChild><button type="button" className="mt-0.5 block max-w-full truncate text-left text-xs text-slate-500 underline decoration-dotted underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300" aria-label={`Full HSN description: ${product.hsnSac.description}`}>{product.hsnSac.description}</button></TooltipTrigger>
                          <TooltipContent className="max-w-sm">{product.hsnSac.description}</TooltipContent>
                        </Tooltip>
                      ) : <p className="mt-0.5 text-xs text-slate-400">Not assigned</p>}
                    </td>
                    <td className="px-4 py-3 text-center tabular-nums">
                      <span className="font-semibold text-slate-800">{product.minimumOrderQuantity}</span>
                      {product.packSize ? (
                        <span className="mt-0.5 block text-xs text-slate-500">Pack {product.packSize}</span>
                      ) : null}
                    </td>
                    {/* <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {product.isFeatured && (
                          <span className="rounded bg-amber-50 px-2 py-1 text-[10px] text-amber-800">
                            Featured
                          </span>
                        )}
                        {product.isNewArrival && (
                          <span className="rounded bg-blue-50 px-2 py-1 text-[10px] text-blue-800">
                            New
                          </span>
                        )}
                        {!product.isFeatured && !product.isNewArrival && (
                          <span className="text-slate-400">—</span>
                        )}
                      </div>
                    </td> */}
                    <td className="px-4 py-3 text-center">
                      <span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold ring-1 ring-inset ${product.isActive ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : "bg-slate-100 text-slate-600 ring-slate-200"}`}>
                        {product.isActive ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-center gap-1">
                        <button
                          type="button"
                          onClick={() => startEdit(product)}
                          title="Edit Product"
                          aria-label={`Edit ${product.name}`}
                          className="grid size-9 place-items-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"
                        >
                          <Pencil size={16} />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            window.location.href = `/admin/products/${product.id}/price-history`;
                          }}
                          title="Price history"
                          aria-label={`Price history for ${product.name}`}
                          className="grid size-9 place-items-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"
                        >
                          <History size={16} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(product)}
                          title="Delete / deactivate"
                          aria-label={`Delete or deactivate ${product.name}`}
                          className="grid size-9 place-items-center rounded-lg text-slate-500 transition hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        </TooltipProvider>
        <div className="flex flex-col gap-3 border-t border-slate-200 px-4 py-3.5 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <span>{loading ? "Loading product results…" : loadError ? "Product count unavailable" : `${totalItems.toLocaleString("en-IN")} ${search || categoryFilter || collectionFilter || activeFilter ? "matching products" : totalItems === 1 ? "product" : "products"} · Page ${page} of ${totalPages}`}</span>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => setPage((value) => value - 1)}
              aria-label="Previous product page"
              className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 font-medium text-slate-700 shadow-sm transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronLeft size={15} /> Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((value) => value + 1)}
              aria-label="Next product page"
              className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 font-medium text-slate-700 shadow-sm transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Next <ChevronRight size={15} />
            </button>
          </div>
        </div>
      </section>

      <Dialog open={dialogOpen} onOpenChange={closeDialog}>
        <DialogContent className="flex h-[calc(100dvh-1rem)] max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-5xl flex-col gap-0 overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 text-slate-800 shadow-2xl sm:h-[calc(100dvh-2rem)] sm:max-h-[calc(100dvh-2rem)] [&>button]:right-5 [&>button]:top-5 [&>button]:rounded-lg [&>button]:border [&>button]:border-slate-200 [&>button]:bg-white [&>button]:p-2 [&>button]:text-slate-500 [&>button]:opacity-100 [&>button]:hover:bg-slate-50 [&>button]:hover:text-slate-900">
          <DialogHeader className="shrink-0 border-b border-slate-200 px-5 py-4 pr-16 text-left sm:px-6">
            <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-[#9D174D]">Catalogue record</p>
            <DialogTitle className="mt-1 text-xl font-semibold tracking-tight text-slate-900">{editing ? "Edit product" : "Add product"}</DialogTitle>
            <DialogDescription className="text-xs leading-5 text-slate-500">Manage product information and storefront settings. Wholesale pricing is internal and never shown on the public storefront.</DialogDescription>
          </DialogHeader>
          <form onSubmit={(event) => void submit(event)} className="flex min-h-0 flex-1 flex-col">
            <div className="admin-scrollbar min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6">
              <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
                <FormSectionTitle title="Basic information" description="Identify and organise this catalogue product." />
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <label><span className={labelClass}>Product name *</span><input maxLength={180} placeholder="Add product name" value={form.name} onChange={(event) => updateField("name", event.target.value)} className={inputClass} /></label>
                  <label><span className={labelClass}>SKU *</span><input maxLength={80} value={form.sku} placeholder="Add SKU" onChange={(event) => updateField("sku", event.target.value)} className={inputClass} /></label>
                  <label><span className={labelClass}>Category *</span><select value={form.categoryId} onChange={(event) => updateField("categoryId", event.target.value)} className={inputClass}><option value="">Select category</option>{categories.filter((item) => item.isActive).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
                  <label><span className={labelClass}>Collection</span><select value={form.collectionId ?? ""} onChange={(event) => updateField("collectionId", event.target.value || null)} className={inputClass}><option value="">No collection</option>{collections.filter((item) => item.isActive).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
                </div>
              </section>

              <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
                <FormSectionTitle title="Pricing and order configuration" description="Wholesale price is per piece and remains internal to the ERP." />
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <label><span className={labelClass}>Wholesale price (per piece) *</span><input type="number" min="0.01" max="9999999999.99" step="0.01" inputMode="decimal" placeholder="Enter price per piece" value={form.wholesalePrice} onChange={(event) => updateField("wholesalePrice", event.target.value)} aria-invalid={Boolean(wholesalePriceError)} aria-describedby="wholesale-price-help wholesale-price-error" className={inputClass + (wholesalePriceError ? " border-rose-500" : "")} /><span id="wholesale-price-help" className="mt-1.5 block text-xs leading-4 text-slate-500">Used as the default price when creating sales orders. It is not displayed on the public storefront.</span>{wholesalePriceError && <span id="wholesale-price-error" role="alert" className="mt-1 block text-xs text-rose-700">{wholesalePriceError}</span>}</label>
                  <label><span className={labelClass}>Minimum order quantity</span><input type="number" value={10} readOnly className={`${inputClass} bg-slate-50 text-slate-600`} /></label>
                  <label><span className={labelClass}>Pack size</span><input type="number" min={1} step={1} value={form.packSize ?? ""} placeholder="Add pack size" onChange={(event) => updateField("packSize", event.target.value ? Number(event.target.value) : null)} className={inputClass} /></label>
                  <div className="sm:col-span-2"><HsnCodeSelect value={form.hsnSacId} options={hsnOptions} selectedFallback={editing?.hsnSac ?? null} loading={hsnLoading} error={hsnError} onChange={(hsnSacId) => updateField("hsnSacId", hsnSacId)} onRetry={() => void loadHsnOptions()} labelClassName={labelClass} triggerClassName={`${inputClass} justify-between text-left font-normal`} /></div>
                </div>
              </section>

              <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
                <FormSectionTitle title="Product specifications" description="Add product attributes used across the catalogue." />
                <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <label><span className={labelClass}>Fabric</span><input maxLength={120} value={form.fabric ?? ""} placeholder="Add fabric type" onChange={(event) => updateField("fabric", event.target.value)} className={inputClass} /></label>
                  <label><span className={labelClass}>Colour</span><input maxLength={120} value={form.colour ?? ""} placeholder="Add colour" onChange={(event) => updateField("colour", event.target.value)} className={inputClass} /></label>
                  <label><span className={labelClass}>Work / design</span><input maxLength={200} value={form.workOrDesign ?? ""} placeholder="Add design type" onChange={(event) => updateField("workOrDesign", event.target.value)} className={inputClass} /></label>
                  <label><span className={labelClass}>Length</span><input maxLength={80} value={form.length ?? ""} placeholder="Add length" onChange={(event) => updateField("length", event.target.value)} className={inputClass} /></label>
                </div>
              </section>

              <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
                <FormSectionTitle title="Product descriptions" description="Provide concise and detailed product information." />
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <label><span className={labelClass}>Short description</span><textarea maxLength={300} rows={3} value={form.shortDescription ?? ""} onChange={(event) => updateField("shortDescription", event.target.value)} className={textareaClass} /></label>
                  <label><span className={labelClass}>Full description</span><textarea maxLength={10000} rows={3} value={form.description ?? ""} onChange={(event) => updateField("description", event.target.value)} className={textareaClass} /></label>
                </div>
              </section>

              <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
                <FormSectionTitle title="Storefront visibility" description="Control product ordering and storefront flags." />
                <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <label><span className={labelClass}>Display order</span><input type="number" min={0} step={1} value={form.displayOrder ?? 0} onChange={(event) => updateField("displayOrder", Number(event.target.value))} className={inputClass} /></label>
                  {([["isActive", "Active", "Make this product available in the catalogue."], ["isFeatured", "Featured", "Mark this product as featured."], ["isNewArrival", "New arrival", "Mark this product as a new arrival."]] as const).map(([key, title, description]) => <label key={key} className="flex min-h-16 items-start gap-3 rounded-lg border border-slate-200 bg-slate-50/50 p-3"><input type="checkbox" checked={Boolean(form[key])} onChange={(event) => updateField(key, event.target.checked)} className="mt-0.5 size-4 accent-[#9D174D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300" /><span><span className="block text-xs font-semibold text-slate-800">{title}</span><span className="mt-0.5 block text-[10px] leading-4 text-slate-500">{description}</span></span></label>)}
                </div>
              </section>

              <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div><h3 className="text-sm font-semibold text-slate-900">Product images</h3><p className="mt-1 text-xs text-slate-500">JPG, PNG or WEBP · maximum 10 MB each · up to 12 images</p></div>
                  <div className="flex items-center gap-2"><span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold tabular-nums text-slate-600">{orderedImages.length} of 12 images</span><label className="inline-flex min-h-9 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#9D174D] px-3 text-xs font-semibold text-white transition hover:bg-[#83133f] focus-within:outline-none focus-within:ring-2 focus-within:ring-rose-300"><ImagePlus size={15} />Choose images<input type="file" accept="image/jpeg,.jpg,.jpeg,image/png,.png,image/webp,.webp" multiple className="sr-only" onChange={(event) => { addFiles(event.target.files); event.currentTarget.value = ""; }} /></label></div>
                </div>
                {orderedImages.length ? <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">{orderedImages.map((image, index) => <ImagePreview key={image.key} image={image} isPrimary={primaryKey === image.key} onPrimary={() => setPrimaryKey(image.key)} onRemove={() => removeDraftImage(image)} onMoveUp={() => moveDraftImage(index, -1)} onMoveDown={() => moveDraftImage(index, 1)} canMoveUp={index > 0} canMoveDown={index < orderedImages.length - 1} />)}</div> : <div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-slate-50/50 px-4 py-8 text-center"><span className="mx-auto grid size-10 place-items-center rounded-xl bg-white text-slate-400 ring-1 ring-slate-200"><ImageIcon size={19} /></span><p className="mt-2 text-xs font-semibold text-slate-700">No images selected</p><p className="mt-1 text-[10px] text-slate-500">Choose images above, or save this product and add images later.</p></div>}
              </section>
              {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">{error}</p>}
            </div>
            <footer className="flex shrink-0 justify-end gap-2 border-t border-slate-200 bg-white px-4 py-3.5 sm:px-6">
              <button type="button" onClick={() => closeDialog(false)} disabled={saving} className="h-10 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 disabled:opacity-50">Cancel</button>
              <button type="submit" disabled={saving} className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#9D174D] px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#83133f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60">{saving && <LoaderCircle size={14} className="animate-spin" />}{saving ? "Saving…" : editing ? "Save changes" : "Create product"}</button>
            </footer>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
