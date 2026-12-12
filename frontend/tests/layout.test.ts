/** v2 layout + change detection, on synthetic shapes and REAL traces. */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { BinaryTreeValue, LinkedListValue, RecursionTreeValue, TraceStep } from "@tracelab/types";
import { describe, expect, it } from "vitest";

import { binaryTreeLayout, circleLayout, heapLayout, linkedChains, naryTreeLayout } from "@/lib/layout";
import { analyzeTrace } from "@/lib/analysis";
import { graphOverlay, heapChanges, listChanges, newEdges, recursionChanges, treePath } from "@/lib/v2";

const load = (name: string): TraceStep[] =>
  JSON.parse(readFileSync(join(__dirname, "fixtures", `${name}.json`), "utf8")).steps;

describe("binary tree layout", () => {
  const tree: Record<string, { left: string | null; right: string | null }> = {
    a: { left: "b", right: "c" },
    b: { left: "d", right: null },
    c: { left: null, right: "e" },
    d: { left: null, right: null },
    e: { left: null, right: null },
  };
  it("left subtree < node < right subtree; one column per node", () => {
    const { pos, width, depth } = binaryTreeLayout(["a"], (id) => tree[id]);
    expect(width).toBe(5);
    expect(depth).toBe(3);
    for (const [id, n] of Object.entries(tree)) {
      if (n.left) expect(pos.get(n.left)!.x).toBeLessThan(pos.get(id)!.x);
      if (n.right) expect(pos.get(n.right)!.x).toBeGreaterThan(pos.get(id)!.x);
      if (n.left) expect(pos.get(n.left)!.y).toBe(pos.get(id)!.y + 1);
    }
    expect(new Set([...pos.values()].map((p) => p.x)).size).toBe(5);
  });
  it("survives cycles and detached extra roots", () => {
    const cyc = { a: { left: "b", right: null }, b: { left: "a", right: null }, z: { left: null, right: null } };
    const { pos } = binaryTreeLayout(["a", "z"], (id) => cyc[id as keyof typeof cyc]);
    expect([...pos.keys()].sort()).toEqual(["a", "b", "z"]);
  });
  it("heap: complete tree over indices", () => {
    const { pos, depth } = heapLayout(6);
    expect(pos.size).toBe(6);
    expect(depth).toBe(3);
    expect(pos.get("1")!.x).toBeLessThan(pos.get("0")!.x);
    expect(pos.get("2")!.x).toBeGreaterThan(pos.get("0")!.x);
  });
});

describe("n-ary (recursion) tree layout", () => {
  it("parents are centred over their children; leaves are distinct", () => {
    const nodes = [
      { id: 1, parent: null },
      { id: 2, parent: 1 },
      { id: 3, parent: 2 },
      { id: 4, parent: 2 },
      { id: 5, parent: 1 },
    ];
    const { pos, width } = naryTreeLayout(nodes);
    expect(width).toBe(3);
    expect(pos.get(2)!.x).toBe((pos.get(3)!.x + pos.get(4)!.x) / 2);
    expect(pos.get(1)!.x).toBe((pos.get(2)!.x + pos.get(5)!.x) / 2);
  });
  it("real fib(4) trace: 9 calls, depth 4, no two leaves overlap", () => {
    const steps = load("t18_fib_tree");
    const v = steps.at(-1)!.structures.fib.value as RecursionTreeValue;
    const { pos, depth } = naryTreeLayout(v.nodes);
    expect(pos.size).toBe(9);
    expect(depth).toBe(4);
    const leaves = v.nodes.filter((n) => !v.nodes.some((c) => c.parent === n.id)).map((n) => pos.get(n.id)!.x);
    expect(new Set(leaves).size).toBe(leaves.length);
  });
});

describe("graph + list layout", () => {
  it("circle points are distinct and start at the top", () => {
    const pts = circleLayout(6, 100, 120, 120);
    expect(pts[0]).toEqual({ x: 120, y: 20 });
    expect(new Set(pts.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`)).size).toBe(6);
  });
  it("linked chains: anchor first, detached pieces next, every node once, cycles end", () => {
    const nodes = [
      { id: "a", next: "b" },
      { id: "b", next: null },
      { id: "c", next: "a" }, // detached piece pointing into the anchor chain
      { id: "x", next: "y" },
      { id: "y", next: "x" }, // a pure cycle
    ];
    const chains = linkedChains(nodes, "a");
    expect(chains[0]).toEqual(["a", "b"]);
    expect(chains.flat().sort()).toEqual(["a", "b", "c", "x", "y"]);
  });
});

describe("change detection on real traces", () => {
  it("list reversal: every step's link changes are real next-pointer changes", () => {
    const steps = load("t14_reverse_list");
    let flips = 0;
    for (let i = 1; i < steps.length; i++) {
      const a = steps[i - 1].structures.head;
      const b = steps[i].structures.head;
      if (!a.in_scope || !b.in_scope) continue;
      const ch = listChanges(a.value as LinkedListValue, b.value as LinkedListValue);
      for (const id of ch.linkChanged) {
        const before = (a.value as LinkedListValue).nodes.find((n) => n.id === id)!.next;
        const after = (b.value as LinkedListValue).nodes.find((n) => n.id === id)!.next;
        expect(before).not.toBe(after);
        flips++;
      }
    }
    expect(flips).toBeGreaterThanOrEqual(4 + 3); // 3 links while building + 4 flips while reversing
  });

  it("BST: the running call's `root` has a path from the real root", () => {
    const steps = load("t15_bst");
    let checked = 0;
    for (const s of steps) {
      const st = s.structures.root;
      if (!st.in_scope) continue;
      const v = st.value as BinaryTreeValue;
      const target = v.pointers.root;
      if (v.frame_fn !== "insert" || !target || target === v.anchor) continue;
      const path = treePath(v, v.anchor, target);
      expect(path[0]).toBe(v.anchor);
      expect(path.at(-1)).toBe(target);
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("graph: edges appear exactly once each while the graph is built", () => {
    const steps = load("t16_graph_bfs");
    const seen = new Set<string>();
    for (let i = 1; i < steps.length; i++) {
      const a = steps[i - 1].structures.adj;
      const b = steps[i].structures.adj;
      if (!a.in_scope || !b.in_scope) continue;
      for (const k of newEdges(a.value as never, b.value as never, false)) {
        expect(seen.has(k)).toBe(false);
        seen.add(k);
      }
    }
    expect(seen.size).toBe(7);
    // the final snapshot decides: this graph is undirected
    expect(analyzeTrace(steps).graphDirected.get("adj")).toBe(false);
  });

  it("heap: a pop reports the old top; pushes are flagged", () => {
    const steps = load("t17_heap_kth");
    let pops = 0;
    let pushes = 0;
    for (let i = 1; i < steps.length; i++) {
      const a = steps[i - 1].structures.pq;
      const b = steps[i].structures.pq;
      if (!a.in_scope || !b.in_scope) continue;
      const ch = heapChanges(a.value as never, b.value as never);
      if (ch.popped !== undefined) {
        expect(ch.popped).toBe((a.value as { items: number[] }).items[0]);
        pops++;
      }
      if (ch.pushed) pushes++;
    }
    expect(pushes).toBe(7);
    expect(pops).toBe(4);
  });

  it("recursion tree: every call appears once and returns once", () => {
    const steps = load("t18_fib_tree");
    const added = new Set<number>();
    const returned = new Set<number>();
    for (let i = 1; i < steps.length; i++) {
      const ch = recursionChanges(steps[i - 1].structures.fib.value as RecursionTreeValue, steps[i].structures.fib.value as RecursionTreeValue);
      for (const id of ch.added) {
        expect(added.has(id)).toBe(false);
        added.add(id);
      }
      for (const id of ch.returned) returned.add(id);
    }
    // the first call is present from its first step (not "added" relative to a prior snapshot)
    expect(added.size).toBeGreaterThanOrEqual(8);
    expect(returned.size).toBe(9);
  });

  it("graph overlay reads a per-node companion array", () => {
    expect(graphOverlay("distance", 3, { dist: [0, 1, -1] })).toEqual({ source: "dist", values: [0, 1, -1] });
    expect(graphOverlay("visited", 3, {})).toMatchObject({ note: expect.stringContaining("vis") });
    expect(graphOverlay(undefined, 3, {})).toBeNull();
  });
});
