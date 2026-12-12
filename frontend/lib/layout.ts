/**
 * Pure layout maths for the v2 renderers (unit-tested in tests/layout.test.ts).
 * Positions are in abstract units (column index, depth); renderers scale them.
 */

export interface Pos {
  x: number; // column (may be fractional for n-ary parents)
  y: number; // depth
}

/**
 * Binary tree: x = in-order index, y = depth. Guarantees left subtree < node
 * < right subtree horizontally, so nothing overlaps. Several roots (detached
 * subtrees) are placed side by side.
 */
export function binaryTreeLayout(
  roots: string[],
  childrenOf: (id: string) => { left: string | null; right: string | null } | undefined,
): { pos: Map<string, Pos>; width: number; depth: number } {
  const pos = new Map<string, Pos>();
  let col = 0;
  let maxDepth = 0;
  const visit = (id: string | null, d: number, guard: Set<string>) => {
    if (!id || guard.has(id) || pos.has(id)) return; // cycles / shared nodes: place once
    const kids = childrenOf(id);
    if (!kids) return;
    guard.add(id);
    visit(kids.left, d + 1, guard);
    pos.set(id, { x: col++, y: d });
    maxDepth = Math.max(maxDepth, d);
    visit(kids.right, d + 1, guard);
    guard.delete(id);
  };
  for (const r of roots) visit(r, 0, new Set());
  return { pos, width: col, depth: maxDepth + 1 };
}

/** Complete binary tree over array indices (heap): children of i are 2i+1, 2i+2. */
export function heapLayout(count: number) {
  return binaryTreeLayout(count ? ["0"] : [], (id) => {
    const i = Number(id);
    if (i >= count) return undefined;
    const l = 2 * i + 1;
    const r = 2 * i + 2;
    return { left: l < count ? String(l) : null, right: r < count ? String(r) : null };
  });
}

/**
 * N-ary tree (recursion tree): leaves get consecutive columns in DFS order,
 * a parent sits centred over its children. Children are ordered by `order`.
 */
export function naryTreeLayout<T extends { id: number; parent: number | null }>(
  nodes: T[],
): { pos: Map<number, Pos>; width: number; depth: number } {
  const children = new Map<number | null, number[]>();
  const ids = new Set(nodes.map((n) => n.id));
  for (const n of nodes) {
    const p = n.parent !== null && ids.has(n.parent) ? n.parent : null;
    children.set(p, [...(children.get(p) ?? []), n.id]);
  }
  const pos = new Map<number, Pos>();
  let leaf = 0;
  let maxDepth = 0;
  const visit = (id: number, d: number): number => {
    maxDepth = Math.max(maxDepth, d);
    const kids = children.get(id) ?? [];
    let x: number;
    if (kids.length === 0) {
      x = leaf++;
    } else {
      const xs = kids.map((k) => visit(k, d + 1));
      x = (xs[0] + xs[xs.length - 1]) / 2;
    }
    pos.set(id, { x, y: d });
    return x;
  };
  for (const r of children.get(null) ?? []) visit(r, 0);
  return { pos, width: Math.max(leaf, 1), depth: maxDepth + 1 };
}

/** Points on a circle, starting at the top, clockwise (stable for a given n). */
export function circleLayout(n: number, radius: number, cx: number, cy: number): { x: number; y: number }[] {
  if (n === 1) return [{ x: cx, y: cy }];
  return Array.from({ length: n }, (_, i) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / n;
    return { x: cx + radius * Math.cos(a), y: cy + radius * Math.sin(a) };
  });
}

/**
 * Linked list chains: every node exactly once. The anchor's chain comes first;
 * then chains starting at nodes nothing points to (detached pieces, e.g. the
 * reversed part while reversing); anything left is a pure cycle.
 */
export function linkedChains(nodes: { id: string; next: string | null }[], anchor: string | null): string[][] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const incoming = new Set(nodes.map((n) => n.next).filter((x): x is string => Boolean(x) && byId.has(x as string)));
  const placed = new Set<string>();
  const chains: string[][] = [];
  const walk = (start: string) => {
    const chain: string[] = [];
    let cur: string | null = start;
    while (cur && byId.has(cur) && !placed.has(cur)) {
      placed.add(cur);
      chain.push(cur);
      cur = byId.get(cur)!.next;
    }
    if (chain.length) chains.push(chain);
  };
  if (anchor && byId.has(anchor)) walk(anchor);
  for (const n of nodes) if (!incoming.has(n.id) && !placed.has(n.id)) walk(n.id);
  for (const n of nodes) if (!placed.has(n.id)) walk(n.id);
  return chains;
}
