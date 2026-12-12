/**
 * Change detection for v2 structures (unit-tested). The backend sends full
 * snapshots; what changed since the previous step is derived here from stable
 * ids (node addresses, frame ids, array indices).
 */
import type { BinaryTreeValue, GraphValue, HeapValue, LinkedListValue, RecursionTreeValue } from "@tracelab/types";

const j = (v: unknown) => JSON.stringify(v);

export interface NodeChanges {
  added: Set<string>;
  valueChanged: Map<string, unknown>; // id → old value
  linkChanged: Set<string>; // ids whose outgoing link(s) changed
}

export function listChanges(prev: LinkedListValue | undefined, cur: LinkedListValue): NodeChanges {
  const out: NodeChanges = { added: new Set(), valueChanged: new Map(), linkChanged: new Set() };
  if (!prev) return out;
  const before = new Map(prev.nodes.map((n) => [n.id, n]));
  for (const n of cur.nodes) {
    const b = before.get(n.id);
    if (!b) out.added.add(n.id);
    else {
      if (j(b.val) !== j(n.val)) out.valueChanged.set(n.id, b.val);
      if (b.next !== n.next || (b.prev ?? null) !== (n.prev ?? null)) out.linkChanged.add(n.id);
    }
  }
  return out;
}

export function treeChanges(prev: BinaryTreeValue | undefined, cur: BinaryTreeValue): NodeChanges {
  const out: NodeChanges = { added: new Set(), valueChanged: new Map(), linkChanged: new Set() };
  if (!prev) return out;
  const before = new Map(prev.nodes.map((n) => [n.id, n]));
  for (const n of cur.nodes) {
    const b = before.get(n.id);
    if (!b) out.added.add(n.id);
    else {
      if (j(b.val) !== j(n.val)) out.valueChanged.set(n.id, b.val);
      if (b.left !== n.left || b.right !== n.right) out.linkChanged.add(n.id);
    }
  }
  return out;
}

/** Node ids on the path from `root` down to `target` (inclusive), or [] if unreachable. */
export function treePath(value: BinaryTreeValue, root: string | null, target: string | null): string[] {
  if (!root || !target) return [];
  const byId = new Map(value.nodes.map((n) => [n.id, n]));
  const path: string[] = [];
  const seen = new Set<string>();
  const dfs = (id: string | null): boolean => {
    if (!id || seen.has(id) || !byId.has(id)) return false;
    seen.add(id);
    path.push(id);
    if (id === target) return true;
    const n = byId.get(id)!;
    if (dfs(n.left) || dfs(n.right)) return true;
    path.pop();
    return false;
  };
  return dfs(root) ? path : [];
}

export const edgeKey = (u: unknown, v: unknown, directed: boolean) =>
  directed ? `${j(u)}>${j(v)}` : [j(u), j(v)].sort().join("~");

/**
 * Edges present now but not a step ago. `directed` must be decided once per
 * trace (see analysis.graphDirected): while an undirected graph is being
 * built, a half-added edge (u→v before v→u) makes a single snapshot look
 * directed, and keying by that would flicker and double-count.
 */
export function newEdges(prev: GraphValue | undefined, cur: GraphValue, directed: boolean): Set<string> {
  const out = new Set<string>();
  if (!prev) return out;
  const before = new Set(prev.edges.map((e) => edgeKey(e.u, e.v, directed)));
  for (const e of cur.edges) {
    const k = edgeKey(e.u, e.v, directed);
    if (!before.has(k)) out.add(k);
  }
  return out;
}

/** One entry per drawn edge under the trace-wide directedness. */
export function drawableEdges(value: GraphValue, directed: boolean) {
  const seen = new Set<string>();
  const out: { key: string; u: GraphValue["edges"][number]["u"]; v: GraphValue["edges"][number]["v"]; w?: unknown }[] = [];
  for (const e of value.edges) {
    const key = edgeKey(e.u, e.v, directed);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ key, u: e.u, v: e.v, w: e.w });
  }
  return out;
}

export interface HeapChanges {
  changed: Set<number>; // indices whose value differs from the previous step
  pushed: boolean;
  popped: unknown | undefined; // the old top, when an element left the heap
}

export function heapChanges(prev: HeapValue | undefined, cur: HeapValue): HeapChanges {
  const out: HeapChanges = { changed: new Set(), pushed: false, popped: undefined };
  if (!prev) return out;
  const a = prev.items;
  const b = cur.items;
  for (let i = 0; i < Math.max(a.length, b.length); i++) if (j(a[i]) !== j(b[i])) out.changed.add(i);
  if (b.length > a.length) out.pushed = true;
  if (b.length < a.length) out.popped = a[0];
  return out;
}

/** Recursion tree: calls that appeared or returned since the previous step. */
export function recursionChanges(prev: RecursionTreeValue | undefined, cur: RecursionTreeValue) {
  const before = new Map((prev?.nodes ?? []).map((n) => [n.id, n]));
  const added = new Set<number>();
  const returned = new Set<number>();
  for (const n of cur.nodes) {
    const b = before.get(n.id);
    if (!b) {
      if (prev) added.add(n.id);
    } else if (b.state !== "done" && n.state === "done") {
      returned.add(n.id);
    }
  }
  return { added, returned };
}

/** Per-node overlay values for a graph from a same-length 1-D variable in scope. */
const GRAPH_COMPANIONS: Record<string, string[]> = {
  visited: ["vis", "visited", "seen", "used"],
  distance: ["dist", "distance", "d", "level"],
  parent: ["parent", "par", "p", "pre", "prev"],
  indegree: ["indeg", "indegree", "in_degree", "inDegree"],
};

export function graphOverlay(
  kind: string | undefined,
  nodeCount: number,
  locals: Record<string, unknown>,
): { source: string; values: unknown[] } | { note: string } | null {
  if (!kind || kind === "window") return null;
  const names = GRAPH_COMPANIONS[kind];
  if (!names) return null;
  for (const n of names) {
    const v = locals[n];
    if (Array.isArray(v) && v.length >= nodeCount && v.every((x) => !Array.isArray(x))) return { source: n, values: v };
  }
  return { note: `${kind}: add a per-node array named ${names.slice(0, 2).join(" or ")} to Watch` };
}
