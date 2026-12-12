"use client";

import { motion } from "framer-motion";

import { cn } from "@/lib/utils";

export interface CellProps {
  text: string;
  title: string;
  width: number;
  height: number;
  stepKey: number;
  /** structure_write this step → accent flash, then settle (300 ms) */
  written?: boolean;
  /** the next line reads this cell → dashed outline */
  read?: boolean;
  /** memo cache hit → green pulse (200 ms) + HIT label */
  hit?: boolean;
  /** input of the value written this step (DP dependency) */
  dep?: boolean;
  /** DP "not computed yet" → em dash, muted */
  unset?: boolean;
  /** DP computed value → filled background */
  filled?: boolean;
  /** visited overlay → dimmed */
  dim?: boolean;
  /** distance / parent / indegree overlay value */
  corner?: string;
  className?: string;
}

export function Cell({
  text,
  title,
  width,
  height,
  stepKey,
  written,
  read,
  hit,
  dep,
  unset,
  filled,
  dim,
  corner,
  className,
}: CellProps) {
  return (
    <div
      title={title}
      style={{ width, height }}
      className={cn(
        "relative flex shrink-0 items-center justify-center overflow-hidden rounded-md border font-mono text-[13px] tabular-nums",
        "transition-[background-color,border-color,opacity] duration-300",
        filled ? "bg-raised" : "bg-bg",
        hit ? "border-hit" : written ? "border-accent/70" : dep ? "border-accent/40" : read ? "border-dashed border-subtle" : "border-border",
        dim && "opacity-40",
        className,
      )}
    >
      {written && (
        <motion.span
          key={`w-${stepKey}`}
          className="absolute inset-0 bg-accent"
          initial={{ opacity: 0.85 }}
          animate={{ opacity: 0 }}
          transition={{ duration: 0.3, ease: "easeOut" }}
          aria-hidden
        />
      )}
      {hit && (
        <>
          <motion.span
            key={`h-${stepKey}`}
            className="absolute inset-0 rounded-md border-2 border-hit"
            initial={{ opacity: 1, scale: 1.12 }}
            animate={{ opacity: 0.9, scale: 1 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            aria-hidden
          />
          <span className="absolute right-0.5 top-0 text-[8px] font-semibold leading-3 tracking-wide text-hit">HIT</span>
        </>
      )}
      {corner !== undefined && (
        <span className="absolute right-1 top-0.5 text-[9px] leading-none text-accent">{corner}</span>
      )}
      <motion.span
        key={written ? `v-${stepKey}` : "v"}
        className={cn("relative truncate px-1", unset ? "text-subtle" : "text-fg")}
        initial={written ? { y: -5, opacity: 0 } : false}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.3, ease: "easeOut" }}
      >
        {unset ? "—" : text}
      </motion.span>
    </div>
  );
}

/** Cell width from the widest value in the whole trace, so the grid never jumps. */
export function cellWidth(maxChars: number, min = 36, max = 104) {
  return Math.max(min, Math.min(max, Math.round(maxChars * 7.8 + 18)));
}
