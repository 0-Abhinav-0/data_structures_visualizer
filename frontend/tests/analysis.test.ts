/**
 * Trace analysis against REAL traces (fixtures produced by the Docker sandbox
 * from /examples). Expected values come from the algorithms themselves.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { TraceStep } from "@tracelab/types";
import { describe, expect, it } from "vitest";

import { analyzeTrace, cellKey, nextSeqIds, resolveOverlay } from "@/lib/analysis";
import { describeStep } from "@/lib/describe";

const load = (name: string): TraceStep[] =>
  JSON.parse(readFileSync(join(__dirname, "fixtures", `${name}.json`), "utf8")).steps;

const writesOf = (steps: TraceStep[], name: string) =>
  steps.flatMap((s, i) =>
    s.events.filter((e) => e.kind === "structure_write" && e.name === name).map((e) => ({ step: i, e: e as Extract<typeof e, { kind: "structure_write" }> })),
  );

const sortKeys = (paths: number[][]) => paths.map(cellKey).sort();

describe("DP dependency arrows", () => {
  it("2-D tabulation (unique paths): dp[i][j] <- dp[i-1][j], dp[i][j-1]; first row/col are base", () => {
    const steps = load("t11_unique_paths");
    const a = analyzeTrace(steps);
    const writes = writesOf(steps, "dp");
    expect(writes.length).toBeGreaterThan(0);
    let computed = 0;
    for (const { step, e } of writes) {
      const [i, j] = e.path;
      const arrows = a.deps.get(step)?.get("dp")?.filter((x) => cellKey(x.to) === cellKey(e.path)) ?? [];
      if (i > 0 && j > 0) {
        computed++;
        expect(sortKeys(arrows.map((x) => x.from))).toEqual(sortKeys([[i - 1, j], [i, j - 1]]));
      } else {
        expect(arrows).toEqual([]);
      }
    }
    expect(computed).toBe(6); // (n-1)*(m-1) for 3x4
    const base = [...(a.base.get("dp")?.keys() ?? [])].sort();
    expect(base).toEqual(["0,0", "0,1", "0,2", "0,3", "1,0", "2,0"]);
  });

  it("1-D tabulation (climbing stairs): dp[i] <- dp[i-1], dp[i-2]; dp[0], dp[1] are base", () => {
    const steps = load("t10_climb_stairs");
    const a = analyzeTrace(steps);
    for (const { step, e } of writesOf(steps, "dp")) {
      const [i] = e.path;
      const arrows = a.deps.get(step)?.get("dp") ?? [];
      if (i >= 2) expect(sortKeys(arrows.map((x) => x.from))).toEqual(sortKeys([[i - 1], [i - 2]]));
      else expect(arrows).toEqual([]);
    }
    expect([...(a.base.get("dp")?.keys() ?? [])].sort()).toEqual(["0", "1"]);
  });

  it("memoised recursion (ninja training): dp[day][last] <- dp[day-1][t] for every t != last", () => {
    const steps = load("t2_dp");
    const a = analyzeTrace(steps);
    const writes = writesOf(steps, "dp");
    expect(writes.length).toBeGreaterThanOrEqual(6);
    for (const { step, e } of writes) {
      const [day, last] = e.path;
      const arrows = a.deps.get(step)?.get("dp") ?? [];
      if (day === 0) {
        expect(arrows).toEqual([]);
        expect(a.base.get("dp")?.has(cellKey(e.path))).toBe(true);
      } else {
        const expected = [0, 1, 2].filter((t) => t !== last).map((t) => [day - 1, t]);
        expect(sortKeys(arrows.map((x) => x.from))).toEqual(sortKeys(expected));
      }
    }
  });

  it("memo cache hits are reported as hit reads", () => {
    const steps = load("t2_dp");
    const hits = steps.flatMap((s) => s.events).filter((e) => e.kind === "structure_read" && e.name === "dp" && e.hit);
    expect(hits.length).toBeGreaterThan(0);
  });
});

describe("stable identities", () => {
  it("stack: the bottom item keeps its id through push/pop", () => {
    const steps = load("t3_stack");
    const a = analyzeTrace(steps);
    const ids = a.seqIds.get("st")!;
    const firstWithOne = steps.findIndex((s) => JSON.stringify(s.structures.st.value) === "[1]");
    const withTwo = steps.findIndex((s) => JSON.stringify(s.structures.st.value) === "[1,2]");
    const after = steps.findIndex((s, i) => i > withTwo && JSON.stringify(s.structures.st.value) === "[1]");
    expect(ids[withTwo]![0]).toBe(ids[firstWithOne]![0]);
    expect(ids[after]![0]).toBe(ids[firstWithOne]![0]);
    expect(ids[withTwo]![1]).not.toBe(ids[withTwo]![0]);
  });

  it("queue (BFS): exactly one new id per push", () => {
    const steps = load("t8_bfs_grid");
    const a = analyzeTrace(steps);
    const distinct = new Set(a.seqIds.get("q")!.flatMap((x) => x ?? []));
    const pushes = steps.flatMap((s) => s.events).filter((e) => e.kind === "queue_push" && e.name === "q").length;
    expect(pushes).toBeGreaterThan(0);
    expect(distinct.size).toBe(pushes);
  });

  it("nextSeqIds handles duplicates the way the backend diff does", () => {
    let n = 0;
    const fresh = () => `n${n++}`;
    expect(nextSeqIds("stack", [1, 1], ["a", "b"], [1, 1, 1], fresh)).toEqual(["a", "b", "n0"]);
    expect(nextSeqIds("queue", [1, 1], ["a", "b"], [1, 1, 1], fresh)).toEqual(["a", "b", "n1"]);
    expect(nextSeqIds("queue", [5, 6, 7], ["a", "b", "c"], [6, 7, 8], fresh)).toEqual(["b", "c", "n2"]);
    expect(nextSeqIds("deque", [5, 6, 7], ["a", "b", "c"], [4, 5, 6], fresh)).toEqual(["n3", "a", "b"]);
  });

  it("unordered set / ordered map: keys ranked by first appearance", () => {
    const set = analyzeTrace(load("t9_longest_substring")).keyOrder.get("seen")!;
    expect([...set.keys()].slice(0, 3)).toEqual(['"a"', '"b"', '"c"']);
    const map = analyzeTrace(load("t12_char_freq")).keyOrder.get("freq")!;
    expect([...map.keys()]).toEqual(['"b"', '"a"', '"n"']);
  });

  it("widest cell text is measured across the trace", () => {
    const a = analyzeTrace(load("t2_dp"));
    expect(a.maxText.get("dp")).toBe(3); // "210"
  });
});

describe("Array2D overlays", () => {
  const rows = [
    [".", "#"],
    [".", "."],
  ];
  it("distance/visited come from a same-shaped companion variable", () => {
    const locals = { dist: [[0, -1], [1, 2]], vis: [[true, false], [true, true]] };
    expect(resolveOverlay("distance", "grid", rows, locals)).toMatchObject({ source: "dist", grid: locals.dist });
    expect(resolveOverlay("visited", "grid", rows, locals)).toMatchObject({ source: "vis", grid: locals.vis });
  });
  it("a boolean grid is its own visited source", () => {
    const vis = [[true, false], [false, true]];
    expect(resolveOverlay("visited", "vis", vis, {})).toMatchObject({ source: "self", grid: vis });
  });
  it("window reads l/r (or left/right, lo/hi, start/end) from scope", () => {
    expect(resolveOverlay("window", "g", rows, { lo: 3, hi: 1 })).toMatchObject({ window: [1, 3], source: "lo, hi" });
  });
  it("missing data gives a note, never invented values", () => {
    const r = resolveOverlay("parent", "grid", rows, { parent: [[1]] /* wrong shape */ });
    expect(r.grid).toBeUndefined();
    expect(r.note).toMatch(/Watch/);
  });
});

describe("step story", () => {
  it("names the change caused by the previous line", () => {
    const steps = load("t3_stack");
    const i = steps.findIndex((s) => s.events.some((e) => e.kind === "stack_push"));
    expect(describeStep(steps[i], steps[i - 1]).changes).toContain("push 1 onto st");
  });
});
