"use client";

import type { RecursionTreeValue, StructureState } from "@tracelab/types";
import { motion } from "framer-motion";

import { naryTreeLayout } from "@/lib/layout";
import { cn, formatCell } from "@/lib/utils";
import { recursionChanges } from "@/lib/v2";
import { shortValue } from "@/lib/views";

const ROW = 64;
const H_BOX = 34;
const PAD = 20;

const label = (fn: string, args: Record<string, unknown>) =>
  `${fn}(${Object.values(args).map((a) => shortValue(a, 10)).join(", ")})`;

/**
 * Recursion tree: one box per call of the function, children under the call
 * that made them. The running call is filled, calls waiting for a child are
 * outlined, finished calls show "= value". New calls fade in; a returning
 * call's value flashes.
 */
export function RecursionTreeView({ state, prevValue, stepKey }: { state: StructureState; prevValue?: RecursionTreeValue; stepKey: number }) {
  const v = state.value as RecursionTreeValue;
  if (!v.nodes.length) {
    return <p className="font-mono text-[12px] text-subtle">no call to {v.fn}() yet</p>;
  }
  const fnShort = v.fn.split("::").pop() ?? v.fn;
  const labels = new Map(v.nodes.map((n) => [n.id, label(fnShort, n.args)]));
  const widest = Math.max(...[...labels.values()].map((s) => s.length), 6);
  const col = Math.min(130, Math.max(64, widest * 7.4 + 18));
  const boxW = col - 10;
  const { pos, width, depth } = naryTreeLayout(v.nodes);
  const ch = recursionChanges(prevValue, v);
  const live = new Set(v.nodes.filter((n) => n.state !== "done").map((n) => n.id));

  const cx = (id: number) => PAD + pos.get(id)!.x * col + col / 2;
  const cy = (id: number) => PAD + pos.get(id)!.y * ROW + H_BOX / 2;
  const W = PAD * 2 + width * col;
  const H = PAD * 2 + (depth - 1) * ROW + H_BOX;

  return (
    <div className="space-y-2">
      <div className="max-h-[62vh] overflow-auto">
        <svg width={W} height={H} role="img" aria-label={`recursion tree of ${fnShort}: ${v.nodes.length} calls`}>
          {v.nodes.map((n) =>
            n.parent !== null && pos.has(n.parent) ? (
              <line
                key={`e-${n.id}`}
                x1={cx(n.parent)}
                y1={cy(n.parent) + H_BOX / 2}
                x2={cx(n.id)}
                y2={cy(n.id) - H_BOX / 2}
                className={live.has(n.id) ? "stroke-accent" : "stroke-border"}
                strokeWidth={live.has(n.id) ? 2 : 1.25}
              />
            ) : null,
          )}
          {v.nodes.map((n) => {
            const x = cx(n.id) - boxW / 2;
            const y = cy(n.id) - H_BOX / 2;
            const ret = n.ret !== undefined && n.ret !== null ? `= ${formatCell(n.ret)}` : n.state === "done" ? "done" : "";
            return (
              <motion.g
                key={n.id}
                initial={ch.added.has(n.id) ? { opacity: 0, y: -8 } : false}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3 }}
              >
                <title>{`${labels.get(n.id)}: ${n.state}${ret ? ` ${ret}` : ""}`}</title>
                <rect
                  x={x}
                  y={y}
                  width={boxW}
                  height={H_BOX}
                  rx={6}
                  className={cn(
                    n.state === "running" ? "fill-accent-soft stroke-accent" : n.state === "waiting" ? "fill-bg stroke-accent" : "fill-raised stroke-border",
                  )}
                  strokeWidth={n.state === "running" ? 2 : 1.25}
                  strokeDasharray={n.state === "waiting" ? "4 3" : undefined}
                />
                {ch.returned.has(n.id) && (
                  <motion.rect key={`r-${stepKey}`} x={x} y={y} width={boxW} height={H_BOX} rx={6} className="fill-accent" initial={{ opacity: 0.6 }} animate={{ opacity: 0 }} transition={{ duration: 0.4 }} />
                )}
                <text x={cx(n.id)} y={y + 14} textAnchor="middle" className={cn("font-mono text-[11px]", n.state === "done" ? "fill-muted" : "fill-fg")}>
                  {labels.get(n.id)}
                </text>
                <text x={cx(n.id)} y={y + 27} textAnchor="middle" className={cn("font-mono text-[10.5px]", ch.returned.has(n.id) ? "fill-accent" : "fill-subtle")}>
                  {n.state === "running" ? "running" : n.state === "waiting" ? "waiting" : ret}
                </text>
              </motion.g>
            );
          })}
        </svg>
      </div>
      <p className="text-[11px] text-subtle">
        {v.nodes.length} call{v.nodes.length === 1 ? "" : "s"} of {fnShort} · filled = running, dashed = waiting for a call it made, grey = returned
        {v.truncated ? " · showing the first 127 calls" : ""}
      </p>
    </div>
  );
}
