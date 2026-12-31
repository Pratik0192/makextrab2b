import type { ReactNode } from "react";

export default function AdminPageHeader({
  title,
  description,
  icon,
  rightContent,
}: {
  title: string;
  description: string;
  icon: ReactNode;
  rightContent: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-5">
      <div className="flex min-w-0 items-center gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-rose-50 text-[#9D174D]">
          {icon}
        </span>
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-[#9D174D]">
            Customer &amp; sales
          </p>
          <h1 className="mt-0.5 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
            {title}
          </h1>
          <p className="mt-1 text-xs text-slate-500">{description}</p>
        </div>
      </div>
      <div className="flex shrink-0 items-center sm:justify-end">{rightContent}</div>
    </header>
  );
}
