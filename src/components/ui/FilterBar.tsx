"use client";

import { Search, X } from "lucide-react";
import type { KeyboardEvent, ReactNode } from "react";
import { cn } from "@/lib/utils";

export const CONTROL_INPUT_CLASS =
  "h-9 rounded-lg border border-[#c9cccf] bg-white px-2.5 text-xs text-[#202223] placeholder:text-[#8c9196] focus:border-[#008060] focus:outline-none focus:ring-1 focus:ring-[#008060]";

export function FilterBar({
  topSlot,
  children,
  rightSlot,
  className,
}: {
  topSlot?: ReactNode;
  children: ReactNode;
  rightSlot?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border border-[#e1e3e5] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)]",
        className,
      )}
    >
      {topSlot}
      <div className="flex flex-wrap items-end justify-between gap-3 px-4 py-3">
        <div className="flex flex-1 flex-wrap items-end gap-2.5">{children}</div>
        {rightSlot && <div className="flex flex-wrap items-center gap-2">{rightSlot}</div>}
      </div>
    </div>
  );
}

export function SearchInput({
  value,
  onChange,
  placeholder = "Tìm kiếm...",
  ariaLabel = "Tìm kiếm",
  onKeyDown,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
  className?: string;
}) {
  return (
    <div className={cn("relative min-w-[220px] flex-1", className)}>
      <Search
        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8c9196]"
        aria-hidden
      />
      <input
        aria-label={ariaLabel}
        className={cn(CONTROL_INPUT_CLASS, "w-full pl-9 pr-8")}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        type="text"
        value={value}
      />
      {value && (
        <button
          aria-label="Xóa từ khóa tìm kiếm"
          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6d7175] hover:text-[#202223]"
          onClick={() => onChange("")}
          type="button"
        >
          <X className="h-3.5 w-3.5" aria-hidden />
        </button>
      )}
    </div>
  );
}

export function FilterSelect({
  label,
  value,
  onChange,
  options,
  ariaLabel,
  className,
}: {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  options: ReadonlyArray<{ label: string; value: string }>;
  ariaLabel?: string;
  className?: string;
}) {
  const selectEl = (
    <select
      aria-label={ariaLabel ?? label}
      className={cn(CONTROL_INPUT_CLASS, "font-medium", className)}
      onChange={(e) => onChange(e.target.value)}
      value={value}
    >
      {options.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </select>
  );

  if (!label) return selectEl;

  return (
    <label className="grid gap-1 text-xs font-medium text-[#6d7175]">
      {label}
      {selectEl}
    </label>
  );
}
