"use client";

import type { StructureState, TraceEvent } from "@tracelab/types";
import { motion } from "framer-motion";

import { cn, formatCell, formatValue } from "@/lib/utils";

/**
 * Array1D: a horizontal row of cells, index labels below.
 * structure_write → cell flashes the accent and the new value settles in (300 ms);
 * a faint accent border stays for the whole step so a paused frame still shows what changed.
 * structure_read  → dashed outline (the line is about to read this cell).
 */
export function Array1D({ state, events, stepKey }: { state: StructureState; events: TraceEvent[]; stepKey: number }) {
  const values = (state.value as unknown[]) ?? [];
  const written = new Map<number, unknown>();
  const read = new Set<number>();
  for (const e of events) {
    if (e.kind === "structure_write" && e.name === state.name && e.path.length >= 1) written.set(e.path[0], e.old);
    if (e.kind === "structure_read" && e.name === state.name && e.path.length >= 1) read.add(e.path[0]);
  }

  if (values.length === 0) {
    return <p className="font-mono text-[12px] text-subtle">empty</p>;
  }

  return (
    <div className="overflow-x-auto pb-1">
      <div className="inline-flex gap-1">
        {values.map((v, i) => {
          const wrote = written.has(i);
          const reading = read.has(i);
          const text = formatCell(v);
          const title = `${state.name}[${i}] = ${formatValue(v, 200)}${wrote ? `  (was ${formatValue(written.get(i), 80)})` : ""}`;
          return (
            <div key={i} className="flex flex-col items-center gap-1">
              <div
                title={title}
                className={cn(
                  "relative flex h-11 min-w-[44px] max-w-[112px] items-center justify-center overflow-hidden rounded-md border px-2",
                  "bg-bg font-mono text-[13px] tabular-nums transition-colors duration-300",
                  wrote ? "border-accent/70" : reading ? "border-dashed border-subtle" : "border-border",
                )}
              >
                {wrote && (
                  <motion.span
                    key={`flash-${stepKey}`}
                    className="absolute inset-0 bg-accent"
                    initial={{ opacity: 0.85 }}
                    animate={{ opacity: 0 }}
                    transition={{ duration: 0.3, ease: "easeOut" }}
                    aria-hidden
                  />
                )}
                <motion.span
                  key={wrote ? `v-${stepKey}` : "v"}
                  className={cn("relative truncate", wrote ? "text-fg" : "text-fg/90")}
                  initial={wrote ? { y: -6, opacity: 0 } : false}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{ duration: 0.3, ease: "easeOut" }}
                >
                  {text}
                </motion.span>
              </div>
              <span className={cn("font-mono text-[11px] tabular-nums", wrote ? "text-accent" : "text-subtle")}>{i}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
