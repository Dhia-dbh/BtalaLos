import type { ComponentProps } from "react";

import { cn } from "@/lib/cn";

export type Count = {
  label: string;
  /** A number, or a figure already in words, such as "40%". */
  value: number | string;
  /** Needs the user's action while above 0: the number turns airmail red (Red Means Act). */
  live?: boolean;
};

/**
 * Numbers before words, "295 postings 26 scored 269 unscored": how a screen
 * shows its statistics instead of a sentence (DESIGN.md, Count Strip).
 */
export function CountStrip({ counts, className, ...props }: ComponentProps<"dl"> & { counts: Count[] }) {
  return (
    <dl className={cn("flex flex-wrap items-baseline gap-x-4 gap-y-1 text-meta text-muted", className)} {...props}>
      {counts.map(({ label, value, live = false }) => (
        <div key={label} className="flex items-baseline gap-1">
          <dt>{label}</dt>
          <dd className={cn("order-first text-section tabular-nums", live && typeof value === "number" && value > 0 ? "text-live" : "text-ink")}>
            {typeof value === "number" ? value.toLocaleString("en") : value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
