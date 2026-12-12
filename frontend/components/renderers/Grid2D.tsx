"use client";

import type { StructureState, TraceEvent } from "@tracelab/types";

import { cellKey, isUnset, type DepArrow, type OverlayResolution } from "@/lib/analysis";
import { formatCell, formatValue } from "@/lib/utils";

import { Cell, cellWidth } from "./Cell";

const CELL_H = 34;
const GAP = 4;
const HEAD_W = 26;
const HEAD_H = 18;

/**
 * 2-D grid with row/column headers. Used by DP2D (dp=true) and Array2D.
 * DP2D: uncomputed (-1) cells show "—", computed cells are filled; a write
 * draws arrows from its input cells; a memo cache hit pulses green with HIT.
 * Array2D: optional overlay (visited dims, window bracket, corner numbers).
 */
export function Grid2D({
  state,
  events,
  stepKey,
  dp,
  memo,
  arrows,
  maxChars,
  overlay,
}: {
  state: StructureState;
  events: TraceEvent[];
  stepKey: number;
  dp: boolean;
  memo: boolean;
  arrows: DepArrow[];
  maxChars: number;
  overlay?: OverlayResolution;
}) {
  const rows = (state.value as unknown[][]) ?? [];
  if (rows.length === 0) return <p className="font-mono text-[12px] text-subtle">empty</p>;
  const cols = Math.max(0, ...rows.map((r) => r.length));
  // DP cells need room for the HIT label beside the value
  const w = cellWidth(maxChars, dp && memo ? 48 : 36);

  const written = new Map<string, unknown>();
  const reads = new Set<string>();
  const hits = new Set<string>();
  for (const e of events) {
    if (e.kind === "structure_write" && e.name === state.name && e.path.length === 2) written.set(cellKey(e.path), e.old);
    if (e.kind === "structure_read" && e.name === state.name && e.path.length === 2) {
      if (dp && memo && e.hit) hits.add(cellKey(e.path));
      else reads.add(cellKey(e.path));
    }
  }
  const depCells = new Set(arrows.map((a) => cellKey(a.from)));

  const cx = (c: number) => HEAD_W + GAP + c * (w + GAP) + w / 2;
  const cy = (r: number) => HEAD_H + GAP + r * (CELL_H + GAP) + CELL_H / 2;
  const totalW = HEAD_W + GAP + cols * (w + GAP);
  const totalH = HEAD_H + GAP + rows.length * (CELL_H + GAP);
  const markerId = `tl-arrow-${state.name}`;
  const win = overlay?.window;

  return (
    <div className="space-y-2">
      <div className="max-h-[60vh] overflow-auto pb-1">
        <div className="relative" style={{ width: totalW, height: totalH }}>
          <div
            className="grid"
            style={{
              gridTemplateColumns: `${HEAD_W}px repeat(${cols}, ${w}px)`,
              gridTemplateRows: `${HEAD_H}px repeat(${rows.length}, ${CELL_H}px)`,
              gap: GAP,
            }}
          >
            <span />
            {Array.from({ length: cols }, (_, c) => (
              <span key={`h${c}`} className="self-end text-center font-mono text-[11px] text-subtle">
                {c}
              </span>
            ))}
            {rows.map((row, r) => (
              <RowCells
                key={r}
                r={r}
                row={row}
                cols={cols}
                name={state.name}
                w={w}
                stepKey={stepKey}
                dp={dp}
                written={written}
                reads={reads}
                hits={hits}
                depCells={depCells}
                overlay={overlay}
              />
            ))}
          </div>

          {(arrows.length > 0 || win) && (
            <svg className="pointer-events-none absolute inset-0" width={totalW} height={totalH} aria-hidden>
              <defs>
                <marker id={markerId} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                  <path d="M0,0 L10,5 L0,10 z" className="fill-accent" />
                </marker>
              </defs>
              {arrows.map((a, i) => {
                const x1 = cx(a.from[1]);
                const y1 = cy(a.from[0]);
                const x2 = cx(a.to[1]);
                const y2 = cy(a.to[0]);
                const dx = x2 - x1;
                const dy = y2 - y1;
                const len = Math.hypot(dx, dy) || 1;
                const trim = Math.min(w, CELL_H) / 2 + 2;
                const sx = x1 + (dx / len) * (trim - 4);
                const sy = y1 + (dy / len) * (trim - 4);
                const ex = x2 - (dx / len) * trim;
                const ey = y2 - (dy / len) * trim;
                return (
                  <path
                    key={`${stepKey}-${i}`}
                    d={`M${sx},${sy} L${ex},${ey}`}
                    pathLength={1}
                    className="tl-draw stroke-accent"
                    strokeWidth={1.75}
                    fill="none"
                    markerEnd={`url(#${markerId})`}
                  />
                );
              })}
              {win && win[1] >= 0 && win[0] < rows.length && (
                <WindowBracket top={cy(Math.max(0, win[0])) - CELL_H / 2} bottom={cy(Math.min(rows.length - 1, win[1])) + CELL_H / 2} right={totalW} />
              )}
            </svg>
          )}
        </div>
      </div>
      {overlay && (
        <p className="text-[11px] text-subtle">
          {overlay.note ??
            (overlay.kind === "window"
              ? `window rows [${win![0]}..${win![1]}] from ${overlay.source}`
              : overlay.kind === "visited"
                ? `dimmed = visited (${overlay.source === "self" ? "this grid" : overlay.source})`
                : `corner = ${overlay.kind} (${overlay.source})`)}
        </p>
      )}
    </div>
  );
}

function RowCells({
  r,
  row,
  cols,
  name,
  w,
  stepKey,
  dp,
  written,
  reads,
  hits,
  depCells,
  overlay,
}: {
  r: number;
  row: unknown[];
  cols: number;
  name: string;
  w: number;
  stepKey: number;
  dp: boolean;
  written: Map<string, unknown>;
  reads: Set<string>;
  hits: Set<string>;
  depCells: Set<string>;
  overlay?: OverlayResolution;
}) {
  return (
    <>
      <span className="self-center pr-1 text-right font-mono text-[11px] text-subtle">{r}</span>
      {Array.from({ length: cols }, (_, c) => {
        if (c >= row.length) return <span key={c} />;
        const v = row[c];
        const k = `${r},${c}`;
        const wrote = written.has(k);
        const unset = dp && isUnset(v);
        const flag = overlay?.kind === "visited" ? overlay.grid?.[r]?.[c] : undefined;
        const cornerRaw =
          overlay && overlay.kind !== "visited" && overlay.kind !== "window" ? overlay.grid?.[r]?.[c] : undefined;
        const corner = cornerRaw === undefined || isUnset(cornerRaw) ? undefined : formatCell(cornerRaw);
        return (
          <Cell
            key={c}
            text={formatCell(v)}
            title={`${name}[${r}][${c}] = ${formatValue(v, 200)}${wrote ? `  (was ${formatValue(written.get(k), 80)})` : ""}${corner !== undefined ? `  · ${overlay!.kind} ${corner}` : ""}`}
            width={w}
            height={CELL_H}
            stepKey={stepKey}
            written={wrote}
            read={reads.has(k)}
            hit={hits.has(k)}
            dep={depCells.has(k)}
            unset={unset}
            filled={dp && !unset}
            dim={flag === true || flag === 1}
            corner={corner}
          />
        );
      })}
    </>
  );
}

function WindowBracket({ top, bottom, right }: { top: number; bottom: number; right: number }) {
  const x = HEAD_W - 3;
  return (
    <g className="stroke-accent" fill="none" strokeWidth={1.5}>
      <path d={`M${x + 5},${top} L${x},${top} L${x},${bottom} L${x + 5},${bottom}`} />
      <rect
        x={HEAD_W + GAP - 2}
        y={top - 2}
        width={right - HEAD_W - GAP}
        height={bottom - top + 4}
        rx={6}
        strokeDasharray="4 3"
        strokeOpacity={0.6}
      />
    </g>
  );
}
