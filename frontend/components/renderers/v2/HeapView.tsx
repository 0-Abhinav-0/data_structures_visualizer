"use client";

import type { HeapValue, StructureState } from "@tracelab/types";
import { motion } from "framer-motion";

import { heapLayout } from "@/lib/layout";
import { cn, formatCell, formatValue } from "@/lib/utils";
import { heapChanges } from "@/lib/v2";

const COL = 42;
const ROW = 56;
const R = 16;
const PAD = 22;

/**
 * Heap: the complete binary tree and the array underneath it (index i has
 * children 2i+1, 2i+2). Index 0 is the top. Moved / changed slots flash in
 * both views; a pop shows the value that left.
 */
export function HeapView({ state, prevValue, stepKey }: { state: StructureState; prevValue?: HeapValue; stepKey: number }) {
  const v = state.value as HeapValue;
  const items = v.items;
  const ch = heapChanges(prevValue, v);
  const order = v.order === "min" ? "min-heap: smallest on top" : "max-heap: largest on top";

  if (!items.length) {
    return (
      <div className="space-y-1">
        <p className="font-mono text-[12px] text-subtle">empty heap</p>
        {ch.popped !== undefined && <Popped value={ch.popped} stepKey={stepKey} />}
      </div>
    );
  }
  const { pos, width, depth } = heapLayout(items.length);
  const px = (i: number) => PAD + pos.get(String(i))!.x * COL + COL / 2;
  const py = (i: number) => PAD + pos.get(String(i))!.y * ROW;
  const W = PAD * 2 + width * COL;
  const H = PAD * 2 + (depth - 1) * ROW + R;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
        <span className="text-muted">{order}</span>
        {ch.pushed && <span className="rounded-sm bg-accent-soft px-1.5 font-mono text-accent">push</span>}
        {ch.popped !== undefined && <Popped value={ch.popped} stepKey={stepKey} />}
      </div>
      <div className="max-h-[44vh] overflow-auto">
        <svg width={W} height={H} role="img" aria-label={`heap ${state.name}, ${items.length} items, top ${formatValue(items[0], 20)}`}>
          {items.map((_, i) =>
            [2 * i + 1, 2 * i + 2]
              .filter((c) => c < items.length)
              .map((c) => <line key={`${i}-${c}`} x1={px(i)} y1={py(i)} x2={px(c)} y2={py(c)} className="stroke-border" strokeWidth={1.5} />),
          )}
          {items.map((it, i) => (
            <g key={i}>
              <title>{`[${i}] = ${formatValue(it, 60)}${i === 0 ? " (top)" : ""}`}</title>
              <circle cx={px(i)} cy={py(i)} r={R} className={i === 0 ? "fill-raised stroke-accent" : "fill-bg stroke-border"} strokeWidth={i === 0 ? 2 : 1.25} />
              {ch.changed.has(i) && (
                <motion.circle key={`f-${stepKey}`} cx={px(i)} cy={py(i)} r={R} className="fill-accent" initial={{ opacity: 0.75 }} animate={{ opacity: 0 }} transition={{ duration: 0.35 }} />
              )}
              <text x={px(i)} y={py(i) + 4} textAnchor="middle" className="fill-fg font-mono text-[12px]">
                {formatCell(it).slice(0, 5)}
              </text>
            </g>
          ))}
        </svg>
      </div>
      <div className="overflow-x-auto pb-1">
        <div className="inline-flex gap-1">
          {items.map((it, i) => (
            <div key={i} className="flex flex-col items-center gap-1">
              <div
                className={cn(
                  "relative flex h-9 min-w-[38px] items-center justify-center overflow-hidden rounded-md border px-2 font-mono text-[12.5px]",
                  i === 0 ? "border-accent/70 bg-raised" : "border-border bg-bg",
                )}
              >
                {ch.changed.has(i) && (
                  <motion.span key={`a-${stepKey}`} className="absolute inset-0 bg-accent" initial={{ opacity: 0.75 }} animate={{ opacity: 0 }} transition={{ duration: 0.35 }} aria-hidden />
                )}
                <span className="relative">{formatCell(it)}</span>
              </div>
              <span className={cn("font-mono text-[10.5px]", i === 0 ? "text-accent" : "text-subtle")}>{i === 0 ? "top" : i}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function Popped({ value, stepKey }: { value: unknown; stepKey: number }) {
  return (
    <motion.span
      key={`p-${stepKey}`}
      className="rounded-sm border border-danger/50 bg-danger/10 px-1.5 font-mono text-danger"
      initial={{ y: 0, opacity: 1 }}
      animate={{ y: -4, opacity: 0.75 }}
      transition={{ duration: 0.4 }}
    >
      popped {formatCell(value)}
    </motion.span>
  );
}
