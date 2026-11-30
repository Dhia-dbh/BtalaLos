import { cn } from "@/lib/cn";

/** A fit score (#208, E16-2) in a ring, filled from 85 up. */
export function ScoreBadge({ score, size = "md" }: { score: number; size?: "sm" | "md" }) {
  return (
    <span
      role="img"
      aria-label={`Score ${score} of 100`}
      className={cn(
        "grid flex-none place-items-center rounded-full border font-mono tabular-nums",
        size === "md" ? "size-11 text-sm" : "h-6 min-w-6 px-1.5 text-xs",
        score >= 85 ? "border-primary bg-primary text-on-primary" : score >= 70 ? "border-line-strong bg-card text-ink" : "border-line-field bg-paper text-muted",
      )}
    >
      {score}
    </span>
  );
}

/** The ring's colour for a score: deep green over 85, then green, ochre, orange and red. */
export function scoreColor(score: number): string {
  if (score > 85) return "var(--color-score-top)";
  if (score >= 75) return "var(--color-score-good)";
  if (score >= 65) return "var(--color-score-fair)";
  if (score >= 60) return "var(--color-score-low)";
  return "var(--color-score-poor)";
}

const RADIUS = 16.5;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/** A fit score in a ring that fills to it, out of 100, coloured by band, inside a postmark's thin outer rule (Find jobs). */
export function ScoreRing({ score, className }: { score: number; className?: string }) {
  const color = scoreColor(score);
  return (
    <span
      role="img"
      aria-label={`Score ${score} of 100`}
      className={cn("relative grid size-11 flex-none place-items-center", className)}
    >
      <svg viewBox="0 0 44 44" aria-hidden className="absolute inset-0 size-full -rotate-90">
        <circle cx="22" cy="22" r="21" fill="none" strokeWidth="1" className="stroke-line-strong" />
        <circle cx="22" cy="22" r={RADIUS} fill="none" strokeWidth="3.5" className="stroke-track" />
        <circle
          cx="22"
          cy="22"
          r={RADIUS}
          fill="none"
          strokeWidth="3.5"
          strokeLinecap="round"
          stroke={color}
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={CIRCUMFERENCE * (1 - Math.min(100, Math.max(0, score)) / 100)}
        />
      </svg>
      <span className="text-sm font-semibold text-ink tabular-nums">{score}</span>
    </span>
  );
}
