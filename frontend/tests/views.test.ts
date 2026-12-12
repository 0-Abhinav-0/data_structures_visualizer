/**
 * Call stack + backtracking path models against REAL traces
 * (fixtures produced by the Docker sandbox from /examples).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { TraceStep } from "@tracelab/types";
import { describe, expect, it } from "vitest";

import { buildCallStackModel, buildPathModel, collectFrameNames, returnAtStep, shortValue, waitingLines } from "@/lib/views";

const load = (name: string): TraceStep[] =>
  JSON.parse(readFileSync(join(__dirname, "fixtures", `${name}.json`), "utf8")).steps;

describe("call stack model", () => {
  const dp = load("t2_dp");
  const names = collectFrameNames(dp);

  it("every step: cards = visible frames, last card is the top, hidden = depth - shown", () => {
    for (const s of dp) {
      const m = buildCallStackModel(s, undefined, names)!;
      expect(m.cards.length).toBe(s.views.call_stack!.frames.length);
      expect(m.cards.filter((c) => c.isTop)).toHaveLength(1);
      expect(m.cards[m.cards.length - 1].isTop).toBe(true);
      expect(m.hidden).toBe(s.views.call_stack!.depth - m.cards.length);
    }
  });

  it("a call slides in: the pushed frame is the new top", () => {
    const i = dp.findIndex((s, k) => k > 0 && s.events.some((e) => e.kind === "frame_push"));
    const m = buildCallStackModel(dp[i], dp[i - 1], names)!;
    const top = m.cards[m.cards.length - 1];
    expect(top.isNew).toBe(true);
    expect(m.cards.filter((c) => c.isNew)).toHaveLength(1);
  });

  it("a return carries its value and the callee's name back to the caller", () => {
    for (let i = 1; i < dp.length; i++) {
      for (const e of dp[i].events) {
        if (e.kind !== "frame_pop") continue;
        const m = buildCallStackModel(dp[i], dp[i - 1], names)!;
        const p = m.popped.find((x) => x.frameId === e.frame_id)!;
        expect(p.returnValue).toEqual(e.return_value);
        expect(p.fnName).toMatch(/^(f|maximumPoints)$/);
        expect(p.wasVisible).toBe(true);
      }
    }
    // the outermost f returns the answer, 210
    const last = dp.findIndex((s) => s.events.some((e) => e.kind === "frame_pop" && e.return_value === 210));
    expect(returnAtStep(dp[last], names, dp[last - 1])?.value).toBe(210);
  });

  it("include filter: hidden helper frames (safe) return values without a card", () => {
    const q = load("t13_n_queens");
    const qn = collectFrameNames(q);
    const i = q.findIndex((s, k) => k > 0 && s.events.some((e) => e.kind === "frame_pop" && e.return_value === false));
    const m = buildCallStackModel(q[i], q[i - 1], qn)!;
    const p = m.popped.find((x) => x.returnValue === false)!;
    expect(p.fnName).toBe("safe");
    expect(p.wasVisible).toBe(false);
    expect(m.cards.every((c) => c.frame.fn_name !== "safe")).toBe(true);
  });

  it("'running' only for the frame actually executing", () => {
    // no filter: the top card is always the running one
    for (const s of dp) expect(buildCallStackModel(s, undefined, names)!.cards.at(-1)!.running).toBe(true);
    // include filter hides safe(): while safe() runs, solve's card waits "in hidden call"
    const q = load("t13_n_queens");
    const qn = collectFrameNames(q);
    let hiddenActive = 0;
    for (const s of q) {
      const m = buildCallStackModel(s, undefined, qn)!;
      expect(m.cards.filter((c) => c.running).length).toBeLessThanOrEqual(1);
      const inSafe = m.hidden > 0;
      if (inSafe) {
        hiddenActive++;
        expect(m.cards.at(-1)!.running).toBe(false);
      } else {
        expect(m.cards.at(-1)!.running).toBe(true);
      }
    }
    expect(hiddenActive).toBeGreaterThan(0);
  });

  it("a caller whose by-reference argument changes gets flagged (frame_update)", () => {
    const t4 = load("t4_subsets");
    const n4 = collectFrameNames(t4);
    const i = t4.findIndex((s, k) => k > 0 && s.events.some((e) => e.kind === "frame_update"));
    const m = buildCallStackModel(t4[i], t4[i - 1], n4)!;
    expect(m.cards.some((c) => !c.isTop && c.changed.has("path"))).toBe(true);
  });

  it("waiting lines: every caller's paused line, grouped", () => {
    const deep = dp.find((s) => (s.views.call_stack?.frames.length ?? 0) >= 4)!;
    const w = waitingLines(deep);
    const callers = deep.views.call_stack!.frames.slice(0, -1);
    expect([...w.values()].flat()).toHaveLength(callers.length);
    for (const f of callers) expect(w.has(f.line)).toBe(true);
  });
});

describe("backtracking path model", () => {
  it("subsets: push slides a chip in, pop flies the last value out", () => {
    const t4 = load("t4_subsets");
    const pushAt = t4.findIndex((s) => s.events.some((e) => e.kind === "path_push"));
    const pm = buildPathModel(t4[pushAt])!;
    expect(pm.lastAction).toBe("push");
    expect(pm.chips[pm.chips.length - 1].isNew).toBe(true);
    expect(pm.chips.filter((c) => c.isNew)).toHaveLength(1);

    const popAt = t4.findIndex((s) => s.events.some((e) => e.kind === "path_pop"));
    const pop = buildPathModel(t4[popAt])!;
    const ev = t4[popAt].events.find((e) => e.kind === "path_pop") as { value: unknown };
    expect(pop.popped).toEqual([ev.value]);
    expect(pop.lastAction).toBe("pop");
  });

  it("n-queens: placing/undoing a queen replaces in place, with the old value", () => {
    const q = load("t13_n_queens");
    const i = q.findIndex((s) => s.events.some((e) => e.kind === "path_replace"));
    const m = buildPathModel(q[i])!;
    const ev = q[i].events.find((e) => e.kind === "path_replace") as { index: number; old: unknown; new: unknown };
    expect(m.lastAction).toBe("replace");
    expect(m.chips[ev.index].replaced).toEqual({ old: ev.old });
    expect(m.chips[ev.index].value).toEqual(ev.new);
    expect(m.chips.some((c) => c.isNew)).toBe(false);
  });

  it("out of scope is reported, not shown as an empty path", () => {
    const t4 = load("t4_subsets");
    expect(buildPathModel(t4[0])!.inScope).toBe(false);
    expect(buildPathModel(t4[t4.length - 1])!.inScope).toBe(true);
  });
});

describe("shortValue", () => {
  it("summarises matrices and long vectors", () => {
    expect(shortValue([[1, 2, 3], [4, 5, 6]])).toBe("[2×3]");
    expect(shortValue([1, 2, 3])).toBe("[1,2,3]");
    expect(shortValue(Array.from({ length: 40 }, (_, i) => i))).toBe("[40]");
    expect(shortValue("abc")).toBe('"abc"');
    expect(shortValue(false)).toBe("false");
  });
});
