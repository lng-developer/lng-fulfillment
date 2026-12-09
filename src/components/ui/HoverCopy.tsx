"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

const ALIGN_CLASSES = {
  left: "left-0",
  center: "left-1/2 -translate-x-1/2",
  right: "right-0",
} as const;

export function HoverCopy({
  children,
  copyValue,
  copyLabel = "Nhấn để sao chép",
  popoverText,
  tone = "default",
  align = "center",
  className,
}: {
  children: ReactNode;
  copyValue: string;
  copyLabel?: string;
  popoverText?: string;
  tone?: "default" | "danger";
  align?: "left" | "center" | "right";
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const display = popoverText ?? copyValue;

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);

  async function handleCopy(e: React.MouseEvent | React.KeyboardEvent) {
    e.stopPropagation();
    await navigator.clipboard.writeText(copyValue);
    setCopied(true);
  }

  return (
    <span className={cn("group relative inline-flex items-center", className)}>
      <button
        aria-label={`${copyLabel}: ${copyValue}`}
        className="inline-flex cursor-pointer items-center gap-1 rounded px-0.5 text-left transition-colors hover:bg-[#f1f2f4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#008060]"
        onClick={handleCopy}
        type="button"
      >
        {children}
      </button>
      <span
        role="tooltip"
        className={cn(
          "pointer-events-none invisible absolute top-full z-30 pt-1.5 opacity-0 transition-opacity group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100",
          tone === "danger" ? "w-80" : "w-max max-w-xs",
          ALIGN_CLASSES[align],
        )}
      >
        <span className="flex items-start gap-2 rounded-lg border border-[#e1e3e5] bg-white p-2 text-left text-[11px] font-normal leading-relaxed shadow-dropdown">
          <span
            className={cn(
              "min-w-0 flex-1 whitespace-normal break-words",
              tone === "danger" ? "text-rose-700" : "font-mono text-[#202223]",
            )}
          >
            {display}
          </span>
          <span
            className={cn(
              "inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold",
              copied
                ? "bg-[#e3f1df] text-[#004c3f]"
                : "bg-[#f6f6f7] text-[#6d7175]",
            )}
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-[#008060]" aria-hidden />
                Đã chép
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" aria-hidden />
                Copy
              </>
            )}
          </span>
        </span>
      </span>
    </span>
  );
}
