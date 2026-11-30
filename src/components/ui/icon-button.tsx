import type { ComponentProps, ReactNode } from "react";

import { cn } from "@/lib/cn";

import { Tooltip } from "./tooltip";

export type IconButtonVariant = "outline" | "ghost";
export type IconButtonSize = "sm" | "md";

const base =
  "inline-grid shrink-0 place-items-center rounded-control text-ink motion-safe:transition-colors disabled:cursor-not-allowed disabled:text-faint aria-disabled:cursor-not-allowed aria-disabled:text-muted aria-pressed:bg-selected aria-pressed:text-primary-text";

const variants: Record<IconButtonVariant, string> = {
  outline: "border border-line-control bg-input shadow-control hover:border-line-strong hover:bg-hover",
  ghost: "text-muted hover:bg-hover hover:text-ink",
};

// sm keeps WCAG 2.5.8's 24 px target with room to spare; md matches the md Button's height.
const sizes: Record<IconButtonSize, string> = {
  sm: "size-[30px]",
  md: "size-[34px]",
};

/** Icon button styles, for links that look like one. */
export function iconButtonClassName(variant: IconButtonVariant = "outline", size: IconButtonSize = "md", className?: string): string {
  return cn(base, variants[variant], sizes[size], className);
}

export type IconButtonProps = Omit<ComponentProps<"button">, "aria-label" | "children"> & {
  /** The accessible name, also shown as the tooltip. */
  label: string;
  /** A shorter tooltip, when the name has to say more, e.g. which posting. */
  tooltip?: string;
  /** A lucide icon, drawn aria-hidden. */
  icon: ReactNode;
  variant?: IconButtonVariant;
  size?: IconButtonSize;
};

/**
 * A button that shows only an icon: its label is the accessible name and a
 * tooltip on hover and keyboard focus. For repeated per-item actions, such
 * as Save or Dismiss on a posting.
 */
export function IconButton({ label, tooltip, icon, variant = "outline", size = "md", type = "button", className, ...props }: IconButtonProps) {
  return (
    <Tooltip label={tooltip ?? label}>
      <button type={type} aria-label={label} className={iconButtonClassName(variant, size, className)} {...props}>
        {icon}
      </button>
    </Tooltip>
  );
}
