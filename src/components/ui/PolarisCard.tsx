import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function PolarisCard({
  children,
  className,
  title,
  subtitle,
  actions,
  noPadding = false,
}: {
  children: ReactNode;
  className?: string;
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  noPadding?: boolean;
}) {
  const hasHeader = Boolean(title || subtitle || actions);

  return (
    <section
      className={cn(
        "overflow-hidden rounded-xl border border-[#e1e3e5] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)]",
        className,
      )}
    >
      {hasHeader && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f1f2f4] px-4 py-3.5">
          <div className="min-w-0">
            {title && (
              <h2 className="text-sm font-semibold text-[#202223]">{title}</h2>
            )}
            {subtitle && (
              <p className="mt-0.5 text-xs text-[#6d7175]">{subtitle}</p>
            )}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={noPadding ? undefined : "p-4"}>{children}</div>
    </section>
  );
}
