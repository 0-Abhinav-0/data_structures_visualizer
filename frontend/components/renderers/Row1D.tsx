"use client";

import type { StructureState, TraceEvent } from "@tracelab/types";

import { cellKey, isUnset, type DepArrow } from "@/lib/analysis";
import { cn, formatCell, formatValue } from "@/lib/utils";

import { Cell, cellWidth } from "./Cell";

const CELL_H = 40;
const GAP = 4;
const ARC_SPACE = 30;

function collect(name: string, events: TraceEvent[], memo: boolean) {
  const written = new Map<number, unknown>();
  const reads = new Set<number>();
  const hits = new Set<number>();
  for (const e of events) {
    if (e.kind === "structure_write" && e.name === name && e.path.length === 1) written.set(e.path[0], e.old);
    if (e.kind === "structure_read" && e.name === name && e.path.length === 1) {
      if (memo && e.hit) hits.add(e.path[0]);
      else reads.add(e.path[0]);
    }
  }
  return { written, reads, hits };
}

/**
 * DP1D: like Array1D, but -1 shows "—", computed cells are filled, each write
 * draws arcs from its input cells (e.g. i-1, i-2), and base cells (written with
 * no inputs, e.g. dp[0]) carry a "base" tag. Memo hits pulse green.
 */
export function DP1D({
  state,
  events,
  stepKey,
  memo,
  arrows,
  baseCells,
  maxChars,
}: {
  state: StructureState;
  events: TraceEvent[];
  stepKey: number;
  memo: boolean;
  arrows: DepArrow[];
  baseCells: Set<string>;
  maxChars: number;
}) {
  const values = (state.value as unknown[]) ?? [];
  if (values.length === 0) return <p className="font-mono text-[12px] text-subtle">empty</p>;
  const w = cellWidth(maxChars, 40);
  const { written, reads, hits } = collect(state.name, events, memo);
  const deps = new Set(arrows.map((a) => a.from[0]));
  const cx = (i: number) => i * (w + GAP) + w / 2;
  const totalW = values.length * (w + GAP);
  const markerId = `tl-arc-${state.name}`;

  return (
    <div className="overflow-x-auto pb-1">
      <div className="relative" style={{ width: totalW, paddingTop: ARC_SPACE }}>
        {arrows.length > 0 && (
          <svg className="pointer-events-none absolute left-0 top-0" width={totalW} height={ARC_SPACE + 2} aria-hidden>
            <defs>
              <marker id={markerId} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" className="fill-accent" />
              </marker>
            </defs>
            {arrows.map((a, k) => {
              const x1 = cx(a.from[0]);
              const x2 = cx(a.to[0]);
              const span = Math.abs(a.to[0] - a.from[0]);
              const lift = Math.min(ARC_SPACE - 4, 8 + span * 6);
              const y = ARC_SPACE;
              return (
                <path
                  key={`${stepKey}-${k}`}
                  d={`M${x1},${y} Q${(x1 + x2) / 2},${y - lift * 2} ${x2},${y}`}
                  pathLength={1}
                  className="tl-draw stroke-accent"
                  strokeWidth={1.75}
                  fill="none"
                  markerEnd={`url(#${markerId})`}
                />
              );
            })}
          </svg>
        )}
        <div className="flex" style={{ gap: GAP }}>
          {values.map((v, i) => {
            const unset = isUnset(v);
            const wrote = written.has(i);
            const isBase = baseCells.has(cellKey([i])) && !unset;
            return (
              <div key={i} className="flex flex-col items-center gap-1">
                <Cell
                  text={formatCell(v)}
                  title={`${state.name}[${i}] = ${formatValue(v, 200)}${wrote ? `  (was ${formatValue(written.get(i), 80)})` : ""}`}
                  width={w}
                  height={CELL_H}
                  stepKey={stepKey}
                  written={wrote}
                  read={reads.has(i)}
                  hit={hits.has(i)}
                  dep={deps.has(i)}
                  unset={unset}
                  filled={!unset}
                />
                <span className={cn("font-mono text-[11px] tabular-nums", wrote ? "text-accent" : "text-subtle")}>{i}</span>
                <span className={cn("h-3 text-[9px] font-medium uppercase tracking-wider", isBase ? "text-accent" : "text-transparent")}>
                  base
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** String: a row of character cells; the quote "bracket" is dropped with chars_only. */
export function StringView({ state, events, stepKey }: { state: StructureState; events: TraceEvent[]; stepKey: number }) {
  const text = typeof state.value === "string" ? state.value : "";
  const chars = Array.from(text);
  const charsOnly = Boolean(state.flags?.chars_only);
  const { written, reads } = collect(state.name, events, false);
  const quote = <span className="select-none self-start pt-2 font-mono text-[18px] leading-none text-subtle">&quot;</span>;
  if (chars.length === 0) {
    return <p className="font-mono text-[12px] text-subtle">{charsOnly ? "empty" : '""  (empty string)'}</p>;
  }
  return (
    <div className="overflow-x-auto pb-1">
      <div className="inline-flex items-start gap-1">
        {!charsOnly && quote}
        {chars.map((ch, i) => {
          const wrote = written.has(i);
          const shown = ch === " " ? "␣" : ch;
          return (
            <div key={i} className="flex flex-col items-center gap-1">
              <Cell
                text={shown}
                title={`${state.name}[${i}] = '${ch}'${wrote ? `  (was ${formatValue(written.get(i), 20)})` : ""}`}
                width={30}
                height={36}
                stepKey={stepKey}
                written={wrote}
                read={reads.has(i)}
              />
              <span className={cn("font-mono text-[11px] tabular-nums", wrote ? "text-accent" : "text-subtle")}>{i}</span>
            </div>
          );
        })}
        {!charsOnly && quote}
      </div>
    </div>
  );
}
