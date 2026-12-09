import type { ReactNode } from "react";

export function PageHeader({
  kicker,
  title,
  description,
  actions,
}: {
  kicker?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        {kicker && (
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6d7175]">
            {kicker}
          </p>
        )}
        <h1 className="mt-0.5 text-xl font-bold tracking-tight text-[#202223]">
          {title}
        </h1>
        {description && (
          <p className="mt-1 text-xs text-[#6d7175]">{description}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
