"use client";

import type { GraphValue, StructureState, TraceEvent } from "@tracelab/types";

import { circleLayout } from "@/lib/layout";
import { cn, formatCell } from "@/lib/utils";
import { drawableEdges, graphOverlay, newEdges } from "@/lib/v2";

const NODE_R = 17;

/**
 * Graph as a stable circle of nodes. New edges draw in; the node whose
 * neighbours the next line reads (adj[u]) is marked "exploring". Optional
 * overlay from a per-node array in scope: visited (filled), distance (d=…),
 * parent (the BFS/DFS tree edges are highlighted), indegree (in …).
 */
export function GraphView({
  state,
  prevValue,
  events,
  locals,
  directed,
  stableCount,
}: {
  state: StructureState;
  prevValue?: GraphValue;
  events: TraceEvent[];
  locals: Record<string, unknown>;
  directed: boolean;
  stableCount: number;
}) {
  const v = state.value as GraphValue;
  if (!v.nodes.length) return <p className="font-mono text-[12px] text-subtle">empty graph</p>;
  const n = Math.max(v.nodes.length, stableCount);
  const radius = Math.min(220, Math.max(70, n * 17));
  const size = radius * 2 + NODE_R * 2 + 56;
  const pts = circleLayout(n, radius, size / 2, size / 2);
  const index = new Map(v.nodes.map((id, i) => [JSON.stringify(id), i]));
  const at = (id: unknown) => pts[index.get(JSON.stringify(id)) ?? -1];

  const fresh = newEdges(prevValue, v, directed);
  const exploring = new Set(
    events.filter((e) => e.kind === "structure_read" && e.name === state.name && e.path.length === 1).map((e) => (e as { path: number[] }).path[0]),
  );
  const kind = state.flags?.overlay;
  const ov = graphOverlay(kind, v.nodes.length, locals);
  const values = ov && "values" in ov ? ov.values : null;
  const parentEdges = new Set<string>();
  if (kind === "parent" && values) {
    values.forEach((p, i) => {
      if (typeof p === "number" && p >= 0 && p !== i) parentEdges.add([JSON.stringify(p), JSON.stringify(i)].sort().join("~"));
    });
  }
  const markerId = `tl-garrow-${state.name}`;
  const edges = drawableEdges(v, directed);

  return (
    <div className="space-y-2">
      <div className="max-h-[62vh] overflow-auto">
        <svg width={size} height={size} role="img" aria-label={`graph ${state.name}: ${v.nodes.length} nodes, ${edges.length} edges`}>
          <defs>
            <marker id={markerId} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 z" className="fill-muted" />
            </marker>
          </defs>
          {edges.map((e) => {
            const a = at(e.u);
            const b = at(e.v);
            if (!a || !b) return null;
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const len = Math.hypot(dx, dy) || 1;
            const trim = NODE_R + (directed ? 4 : 0);
            const x1 = a.x + (dx / len) * NODE_R;
            const y1 = a.y + (dy / len) * NODE_R;
            const x2 = b.x - (dx / len) * trim;
            const y2 = b.y - (dy / len) * trim;
            const isNew = fresh.has(e.key);
            const tree = parentEdges.has([JSON.stringify(e.u), JSON.stringify(e.v)].sort().join("~"));
            return (
              <g key={e.key}>
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  pathLength={1}
                  className={cn(isNew ? "tl-draw stroke-accent" : tree ? "stroke-accent" : "stroke-border")}
                  strokeWidth={isNew || tree ? 2.25 : 1.5}
                  markerEnd={directed ? `url(#${markerId})` : undefined}
                />
                {e.w !== undefined && (
                  <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 4} textAnchor="middle" className="tl-halo fill-muted font-mono text-[10.5px]">
                    {formatCell(e.w)}
                  </text>
                )}
              </g>
            );
          })}
          {v.nodes.map((id, i) => {
            const p = pts[i];
            if (!p) return null;
            const val = values?.[i];
            const visited = kind === "visited" && (val === true || val === 1);
            const ex = exploring.has(i);
            const label =
              kind === "distance" && typeof val === "number" && val >= 0
                ? `d=${val}`
                : kind === "indegree" && val !== undefined
                  ? `in ${formatCell(val)}`
                  : kind === "parent" && typeof val === "number" && val >= 0 && val !== i
                    ? `p=${val}`
                    : null;
            return (
              <g key={JSON.stringify(id)}>
                <title>{`node ${formatCell(id)}${val !== undefined && kind ? ` · ${kind} ${formatCell(val)}` : ""}${ex ? " · exploring" : ""}`}</title>
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={NODE_R}
                  className={cn(visited ? "fill-accent-soft" : "fill-bg", ex ? "stroke-accent" : visited ? "stroke-accent/60" : "stroke-border")}
                  strokeWidth={ex ? 2.5 : 1.5}
                />
                <text x={p.x} y={p.y + 4} textAnchor="middle" className="fill-fg font-mono text-[12px]">
                  {formatCell(id)}
                </text>
                {label && (
                  <text x={p.x} y={p.y + NODE_R + 13} textAnchor="middle" className="tl-halo fill-accent font-mono text-[10.5px]">
                    {label}
                  </text>
                )}
                {ex && (
                  <text x={p.x} y={p.y - NODE_R - 6} textAnchor="middle" className="tl-halo fill-accent font-mono text-[10px]">
                    exploring
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
      <p className="text-[11px] text-subtle">
        {v.format === "matrix" ? "read as an adjacency matrix" : v.format === "map" ? "read as an adjacency map" : "read as an adjacency list"}
        {" · "}
        {directed ? "directed" : "undirected"}
        {ov && "note" in ov ? ` · ${ov.note}` : ov && "source" in ov ? ` · ${kind} from ${ov.source}` : ""}
      </p>
    </div>
  );
}
