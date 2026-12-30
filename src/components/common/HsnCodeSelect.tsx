"use client";

import { useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

export type HsnOption = {
  id: string;
  code: string;
  description: string | null;
  isActive: boolean;
};

export type HsnCodeSelectProps = {
  value: string | null | undefined;
  onChange: (id: string | null) => void;
  options: HsnOption[];
  selectedFallback?: HsnOption | null;
  loading?: boolean;
  error?: string;
  onRetry?: () => void;
  placeholder?: string;
  searchPlaceholder?: string;
  label?: string;
  helperText?: string;
  disabled?: boolean;
  labelClassName?: string;
  triggerClassName?: string;
};

const labelClass = "mb-1.5 block text-xs font-medium text-[#9D174D]";

export function HsnCodeSelect({
  value,
  options,
  selectedFallback,
  loading = false,
  error = "",
  onChange,
  onRetry,
  placeholder = "No HSN code selected",
  searchPlaceholder = "Search code or description…",
  label = "HSN Code",
  helperText = "Optional. HSN tax details can also be managed in Product Tax Mapping.",
  disabled = false,
  labelClassName,
  triggerClassName,
}: HsnCodeSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const selected =
    options.find((option) => option.id === value) ??
    (selectedFallback?.id === value ? selectedFallback : null);
  const filtered = options.filter((option) =>
    (option.code + " " + (option.description ?? ""))
      .toLowerCase()
      .includes(query.toLowerCase()),
  );

  return (
    <div className="sm:col-span-2 lg:col-span-1">
      <span className={labelClassName ?? labelClass}>{label}</span>
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setQuery("");
        }}
      >
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            aria-label="Select HSN code"
            aria-expanded={open}
            disabled={disabled}
            className={triggerClassName ?? "h-10 w-full justify-between rounded-full border-[#D4D4D8] bg-[#fff] px-3 text-left font-normal text-gray-600 hover:border-[#D4D4D8] hover:bg-[#fff] focus:bg-[#fff]"}
          >
            <span className="truncate text-slate-400">
              {selected
                ? selected.code +
                  (selected.description ? " · " + selected.description : "") +
                  (!selected.isActive ? " · Inactive (current)" : "")
                : loading
                  ? "Loading HSN codes…"
                  : placeholder}
            </span>
            <ChevronsUpDown
              size={15}
              className="ml-2 shrink-0 text-slate-400 opacity-50"
            />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="w-[min(22rem,calc(100vw-2rem))] rounded-xl border border-slate-200 bg-white p-2 shadow-lg"
        >
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={searchPlaceholder}
            className="mb-2 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-[#9D174D] focus:ring-2 focus:ring-[#9D174D]/15"
          />
          {loading ? (
            <p className="p-3 text-sm text-slate-500">Loading HSN/SAC codes…</p>
          ) : error ? (
            <div className="p-3 text-sm">
              <p role="alert" className="text-rose-700">
                {error}
              </p>
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="mt-2 text-[#9D174D] underline"
                >
                  Retry
                </button>
              )}
            </div>
          ) : options.length === 0 ? (
            <p className="p-3 text-sm text-slate-600">
              No active HSN/SAC codes are configured. You can leave this field
              blank.
            </p>
          ) : filtered.length === 0 ? (
            <p className="p-3 text-sm text-slate-600">
              No HSN/SAC codes match this search.
            </p>
          ) : (
            <div className="max-h-60 overflow-auto">
              <button
                type="button"
                onClick={() => {
                  onChange(null);
                  setOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded px-2 py-2 text-left text-sm text-gray-600 hover:bg-gray-200"
              >
                <span className="w-4" />
                No HSN code
                {!value && <Check size={14} className="ml-auto" />}
              </button>
              {filtered.map((option) => (
                <button
                  type="button"
                  key={option.id}
                  onClick={() => {
                    onChange(option.id);
                    setOpen(false);
                  }}
                  className="flex w-full items-start gap-2 rounded px-2 py-2 text-left text-sm hover:bg-gray-200"
                >
                  <span className="w-4 pt-0.5">
                    {option.id === value && <Check size={14} />}
                  </span>
                  <span>
                    <span className="font-medium text-slate-600">
                      {option.code}
                    </span>
                    {option.description && (
                      <span className="block text-xs text-slate-500">
                        {option.description}
                      </span>
                    )}
                  </span>
                </button>
              ))}
            </div>
          )}
        </PopoverContent>
      </Popover>
      {error && (
        <p role="alert" className="mt-1 text-xs text-rose-700">
          {error}{" "}
          {onRetry && (
            <button type="button" onClick={onRetry} className="underline">
              Retry
            </button>
          )}
        </p>
      )}
      {helperText && <p className="mt-1 text-[10px] text-slate-500">{helperText}</p>}
    </div>
  );
}
