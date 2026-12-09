"use client";

import { X } from "lucide-react";
import type { ReactNode } from "react";
import { dismissOnBackdrop } from "@/lib/modal-backdrop";
import { useFocusTrap } from "@/lib/use-focus-trap";
import { cn } from "@/lib/utils";

export type ModalSize = "sm" | "md" | "lg" | "xl" | "2xl";

const SIZE_CLASSES: Record<ModalSize, string> = {
  sm: "max-w-[420px]",
  md: "max-w-[480px]",
  lg: "max-w-[560px]",
  xl: "max-w-[800px]",
  "2xl": "max-w-[960px]",
};

export function Modal({
  open = true,
  onClose,
  disabled = false,
  size = "md",
  title,
  subtitle,
  icon,
  headerExtra,
  footer,
  children,
  bodyClassName,
  className,
  closeLabel = "Đóng",
}: {
  open?: boolean;
  onClose: () => void;
  disabled?: boolean;
  size?: ModalSize;
  title?: ReactNode;
  subtitle?: ReactNode;
  icon?: ReactNode;
  headerExtra?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  bodyClassName?: string;
  className?: string;
  closeLabel?: string;
}) {
  const trapRef = useFocusTrap<HTMLDivElement>(open, disabled ? undefined : onClose);

  if (!open) return null;

  const hasHeader = Boolean(title || subtitle || icon || headerExtra);

  return (
    <div
      aria-modal="true"
      className="fixed inset-0 z-50 grid place-items-center bg-[#202223]/40 p-4 backdrop-blur-xs"
      onMouseDown={(event) => dismissOnBackdrop(event, onClose, disabled)}
      role="dialog"
    >
      <div
        className={cn(
          "flex max-h-[92vh] w-full flex-col overflow-hidden rounded-xl border border-[#e1e3e5] bg-white shadow-modal",
          SIZE_CLASSES[size],
          className,
        )}
        ref={trapRef}
      >
        {hasHeader && (
          <div className="flex items-start justify-between gap-4 border-b border-[#e1e3e5] bg-[#f6f6f7] px-5 py-4">
            <div className="flex min-w-0 items-start gap-3">
              {icon}
              <div className="min-w-0">
                {title && (
                  <h2 className="text-sm font-semibold text-[#202223]">{title}</h2>
                )}
                {subtitle && (
                  <div className="mt-0.5 text-xs text-[#6d7175]">{subtitle}</div>
                )}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {headerExtra}
              <button
                aria-label={closeLabel}
                className="rounded-md border border-[#e1e3e5] bg-white p-1 text-[#8c9196] transition-colors hover:bg-[#f1f2f4] hover:text-[#4a4a4a] disabled:opacity-50"
                disabled={disabled}
                onClick={onClose}
                type="button"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>
          </div>
        )}

        <div className={cn("flex-1 overflow-y-auto px-5 py-4", bodyClassName)}>
          {children}
        </div>

        {footer && (
          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[#e1e3e5] bg-[#f6f6f7] px-5 py-3.5">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
