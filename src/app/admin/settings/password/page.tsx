
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";

type PasswordEntry = {
  id: string;
  name: string;
  password: string;
  createdAt: string;
  updatedAt: string;
};

type PasswordForm = {
  name: string;
  password: string;
};

const emptyForm: PasswordForm = {
  name: "",
  password: "",
};

export default function PasswordManagerPage() {
  const [rows, setRows] = useState<PasswordEntry[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<PasswordEntry | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PasswordEntry | null>(
    null
  );
  const [form, setForm] = useState<PasswordForm>(emptyForm);
  const [showFormPassword, setShowFormPassword] = useState(false);
  const [visiblePasswords, setVisiblePasswords] = useState<
    Record<string, boolean>
  >({});

  const load = useCallback(async () => {
    setLoading(true);

    try {
      const response = await fetch("/api/admin/settings/password-manager", {
        cache: "no-store",
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Could not load password entries.");
      }

      setRows(data.items ?? []);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not load password entries."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filteredRows = useMemo(() => {
    const query = search.trim().toLowerCase();

    if (!query) return rows;

    return rows.filter((item) =>
      item.name.toLowerCase().includes(query)
    );
  }, [rows, search]);

  const start = (item?: PasswordEntry) => {
    setEditing(item ?? null);
    setForm(
      item
        ? {
            name: item.name,
            password: item.password,
          }
        : { ...emptyForm }
    );
    setShowFormPassword(false);
    setOpen(true);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();

    const name = form.name.trim();

    if (!name || !form.password) {
      toast.error("Please provide both the account name and password.");
      return;
    }

    setBusy(true);

    try {
      const response = await fetch(
        editing
          ? `/api/admin/settings/password-manager/${editing.id}`
          : "/api/admin/settings/password-manager",
        {
          method: editing ? "PATCH" : "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            name,
            password: form.password,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error ||
            `Password entry could not be ${editing ? "updated" : "created"}.`
        );
      }

      toast.success(
        `Password entry ${editing ? "updated" : "created"}.`
      );

      setOpen(false);
      setEditing(null);
      setForm(emptyForm);
      await load();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not save password entry."
      );
    } finally {
      setBusy(false);
    }
  };

  const remove = async (item: PasswordEntry) => {
    try {
      const response = await fetch(
        `/api/admin/password-manager/${item.id}`,
        {
          method: "DELETE",
        }
      );

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.error || "Could not delete password entry.");
      }

      toast.success("Password entry deleted.");

      setVisiblePasswords((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });

      await load();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not delete password entry."
      );
    }
  };

  const togglePassword = (id: string) => {
    setVisiblePasswords((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  const copyPassword = async (password: string) => {
    try {
      await navigator.clipboard.writeText(password);
      toast.success("Password copied to clipboard.");
    } catch {
      toast.error("Could not copy password.");
    }
  };

  return (
    <section className="mx-auto max-w-7xl space-y-5">
      {/* Delete confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(isOpen) => {
          if (!isOpen) setDeleteTarget(null);
        }}
        title="Delete password entry?"
        description={
          deleteTarget
            ? `Are you sure you want to delete ${deleteTarget.name}? This action cannot be undone.`
            : "This action cannot be undone."
        }
        confirmText="Delete entry"
        variant="destructive"
        onConfirm={async () => {
          if (deleteTarget) await remove(deleteTarget);
          setDeleteTarget(null);
        }}
      />

      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-[.18em] text-[#b21b57]">
            Administration
          </p>

          <h2 className="mt-1 font-serif text-3xl text-[#b21b57]">
            Password Manager
          </h2>

          <p className="mt-1 text-sm text-slate-600">
            Manage saved service and account credentials.
          </p>
        </div>

        <button
          type="button"
          onClick={() => start()}
          className="inline-flex items-center gap-2 rounded-full bg-[#9D174D] px-4 py-2.5 text-sm font-medium text-white"
        >
          <Plus size={16} />
          Add password
        </button>
      </div>

      {/* Search */}
      <div>
        <label className="flex max-w-sm items-center gap-2 rounded-full border border-[#F0DCE5] bg-white px-3 hover:border-[#D9A3BA]">
          <Search size={16} className="text-[#919297]" />

          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search passwords"
            className="h-10 w-full rounded-r-full bg-white text-sm text-[#9D174D] outline-none"
          />
        </label>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-[#D9A3BA] bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-center text-sm">
            <thead className="border-b border-[#D9A3BA] bg-white text-xs uppercase text-slate-600">
              <tr className="text-gray-600">
                <th className="px-5 py-3">Service / Account Name</th>
                <th className="px-5 py-3">Password</th>
                <th className="px-5 py-3">Actions</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-[#D9A3BA]">
              {loading ? (
                <tr>
                  <td colSpan={3} className="py-12 text-center">
                    <LoaderCircle className="mx-auto animate-spin text-[#9D174D]" />
                  </td>
                </tr>
              ) : filteredRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={3}
                    className="py-12 text-center text-slate-500"
                  >
                    {search
                      ? "No matching password entries found."
                      : "No password entries available."}
                  </td>
                </tr>
              ) : (
                filteredRows.map((item) => (
                  <tr key={item.id}>
                    <td className="px-5 py-3">
                      <div className="flex items-center justify-center gap-3">
                        <span className="grid h-10 w-10 place-items-center rounded bg-[#f2f1f4] text-pink-700">
                          <KeyRound size={18} />
                        </span>

                        <span className="font-medium text-slate-500">
                          {item.name}
                        </span>
                      </div>
                    </td>

                    <td className="px-5 py-3">
                      <span className="font-mono text-slate-600">
                        {visiblePasswords[item.id]
                          ? item.password
                          : "••••••••••••"}
                      </span>
                    </td>

                    <td className="px-5 py-3">
                      <div className="flex justify-center gap-1">
                        <button
                          type="button"
                          aria-label={
                            visiblePasswords[item.id]
                              ? `Hide ${item.name} password`
                              : `Show ${item.name} password`
                          }
                          onClick={() => togglePassword(item.id)}
                          className="rounded p-2 text-slate-500 hover:bg-[#f2f1f4]"
                        >
                          {visiblePasswords[item.id] ? (
                            <EyeOff size={16} />
                          ) : (
                            <Eye size={16} />
                          )}
                        </button>

                        <button
                          type="button"
                          aria-label={`Copy ${item.name} password`}
                          onClick={() =>
                            void copyPassword(item.password)
                          }
                          className="rounded p-2 text-slate-500 hover:bg-[#f2f1f4]"
                        >
                          <Copy size={16} />
                        </button>

                        <button
                          type="button"
                          aria-label={`Edit ${item.name}`}
                          onClick={() => start(item)}
                          className="rounded p-2 text-slate-500 hover:bg-[#f2f1f4]"
                        >
                          <Pencil size={16} />
                        </button>

                        <button
                          type="button"
                          aria-label={`Delete ${item.name}`}
                          onClick={() => setDeleteTarget(item)}
                          className="rounded p-2 text-rose-600 hover:bg-[#f2f1f4]"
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

        {!loading && (
          <div className="border-t border-[#D9A3BA] px-5 py-3 text-xs text-slate-500">
            Showing {filteredRows.length} of {rows.length} entries
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      {open && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-4">
          <form
            onSubmit={(e) => void save(e)}
            className="w-full max-w-lg space-y-5 rounded-xl border border-[#D9A3BA] bg-white p-6 shadow-xl"
          >
            <div>
              <h3 className="text-lg font-semibold text-[#9D174D]">
                {editing ? "Edit password entry" : "Add password entry"}
              </h3>

              <p className="mt-1 text-sm text-slate-500">
                Enter the service or account details below.
              </p>
            </div>

            <div className="space-y-4">
              {/* Account name */}
              <label className="block text-sm font-medium text-slate-500">
                Service / Account Name
                <input
                  required
                  maxLength={120}
                  value={form.name}
                  onChange={(e) =>
                    setForm({ ...form, name: e.target.value })
                  }
                  placeholder="e.g. Company Email, Cloudflare"
                  className="mt-1 h-10 w-full rounded-md border border-[#D4D4D8] bg-white px-3 font-normal text-[#9D174D] focus:border-[#9D174D] focus:outline-none focus:ring-0"
                />
              </label>

              {/* Password */}
              <label className="block text-sm font-medium text-slate-500">
                Password

                <div className="relative mt-1">
                  <input
                    required
                    maxLength={4096}
                    type={showFormPassword ? "text" : "password"}
                    value={form.password}
                    onChange={(e) =>
                      setForm({ ...form, password: e.target.value })
                    }
                    placeholder="Enter password"
                    className="h-10 w-full rounded-md border border-[#D4D4D8] bg-white px-3 pr-11 font-normal text-[#9D174D] focus:border-[#9D174D] focus:outline-none focus:ring-0"
                  />

                  <button
                    type="button"
                    onClick={() =>
                      setShowFormPassword((prev) => !prev)
                    }
                    aria-label={
                      showFormPassword ? "Hide password" : "Show password"
                    }
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-[#9D174D]"
                  >
                    {showFormPassword ? (
                      <EyeOff size={17} />
                    ) : (
                      <Eye size={17} />
                    )}
                  </button>
                </div>
              </label>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setOpen(false)}
                disabled={busy}
                className="rounded-md border border-gray-300 px-4 py-2 text-sm text-gray-600 disabled:opacity-50"
              >
                Cancel
              </button>

              <button
                type="submit"
                disabled={busy}
                className="rounded-md bg-[#9D174D] px-4 py-2 text-sm text-white disabled:opacity-50"
              >
                {busy
                  ? "Saving…"
                  : editing
                    ? "Update password"
                    : "Save password"}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
