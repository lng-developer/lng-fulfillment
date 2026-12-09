"use client";

import { Loader2 } from "lucide-react";
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export type ButtonVariant = "primary" | "secondary" | "soft" | "ghost" | "danger" | "outline";
export type ButtonSize = "sm" | "md" | "lg" | "icon-sm" | "icon-md";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    "border-[#008060] bg-[#008060] text-white shadow-sm hover:bg-[#006e52] hover:border-[#006e52] active:bg-[#005c44] focus:ring-[#008060]",
  secondary:
    "border-[#c9cccf] bg-white text-[#202223] shadow-sm hover:bg-[#f6f6f7] hover:border-[#aeb4b9] active:bg-[#edeeef] focus:ring-[#008060]",
  soft:
    "border-[#aee9d1] bg-[#e3f1df] text-[#004c3f] hover:bg-[#d1ebd0] active:bg-[#bce3bc] focus:ring-[#008060]",
  ghost:
    "border-transparent bg-transparent text-[#4a4a4a] hover:bg-[#f1f2f4] hover:text-[#202223] focus:ring-[#008060]",
  danger:
    "border-[#fed3d1] bg-[#fff4f4] text-[#7a1c0a] shadow-sm hover:bg-[#fed3d1] active:bg-[#fbc2bf] focus:ring-[#d72c0d]",
  outline:
    "border-[#c9cccf] bg-transparent text-[#202223] hover:bg-[#f6f6f7] hover:border-[#aeb4b9] focus:ring-[#008060]",
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: "h-8 rounded-lg px-3 text-xs",
  md: "h-9 rounded-lg px-4 text-xs font-semibold",
  lg: "h-10 rounded-lg px-5 text-sm font-semibold",
  "icon-sm": "h-8 w-8 rounded-lg p-0",
  "icon-md": "h-9 w-9 rounded-lg p-0",
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      children,
      className,
      disabled,
      isLoading = false,
      leftIcon,
      rightIcon,
      size = "md",
      type = "button",
      variant = "secondary",
      ...props
    },
    ref,
  ) => {
    const isDisabled = disabled || isLoading;
    const iconSize = size === "lg" ? 16 : 14;

    return (
      <button
        className={cn(
          "inline-flex shrink-0 items-center justify-center gap-1.5 border font-medium transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50",
          variantClasses[variant],
          sizeClasses[size],
          className,
        )}
        disabled={isDisabled}
        ref={ref}
        type={type}
        {...props}
      >
        {isLoading ? (
          <Loader2 className="animate-spin" size={iconSize} />
        ) : (
          leftIcon
        )}
        {children}
        {!isLoading && rightIcon}
      </button>
    );
  },
);

Button.displayName = "Button";
