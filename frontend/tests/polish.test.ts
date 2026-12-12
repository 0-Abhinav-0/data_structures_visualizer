/** Phase 5 logic: keyboard shortcuts, export format, error/truncation text. */
import type { TraceResponse } from "@tracelab/types";
import { describe, expect, it } from "vitest";

import { errorLines, errorRows, truncationNotice } from "@/lib/errors";
import { buildExport, exportFileName } from "@/lib/export";
import { shortcutAction } from "@/lib/shortcuts";

const body = { tag: "BODY" };

describe("keyboard shortcuts", () => {
  it("maps the spec's keys", () => {
    expect(shortcutAction({ key: "ArrowRight" }, body)).toBe("next");
    expect(shortcutAction({ key: "ArrowLeft" }, body)).toBe("prev");
    expect(shortcutAction({ key: " " }, body)).toBe("toggle");
    expect(shortcutAction({ key: "Home" }, body)).toBe("first");
    expect(shortcutAction({ key: "End" }, body)).toBe("last");
    expect(shortcutAction({ key: "ArrowRight", shiftKey: true }, body)).toBe("next10");
    expect(shortcutAction({ key: "ArrowLeft", shiftKey: true }, body)).toBe("prev10");
    expect(shortcutAction({ key: "a" }, body)).toBeNull();
  });

  it("never fires while typing, in the editor, or with modifiers", () => {
    for (const tag of ["INPUT", "TEXTAREA", "SELECT"]) expect(shortcutAction({ key: "ArrowRight" }, { tag })).toBeNull();
    expect(shortcutAction({ key: " " }, { tag: "DIV", editable: true })).toBeNull();
    expect(shortcutAction({ key: "ArrowRight" }, { tag: "TEXTAREA", inEditor: true })).toBeNull();
    expect(shortcutAction({ key: "ArrowRight" }, { tag: "DIV", inEditor: true })).toBeNull();
    expect(shortcutAction({ key: "ArrowRight", ctrlKey: true }, body)).toBeNull();
    expect(shortcutAction({ key: "End", metaKey: true }, body)).toBeNull();
    expect(shortcutAction({ key: "Home", altKey: true }, body)).toBeNull();
  });

  it("leaves keys to widgets that use them (menus, sliders, focused buttons)", () => {
    expect(shortcutAction({ key: "ArrowRight" }, { tag: "DIV", role: "option" })).toBeNull();
    expect(shortcutAction({ key: "ArrowLeft" }, { tag: "DIV", role: "slider" })).toBeNull();
    expect(shortcutAction({ key: "ArrowLeft" }, { tag: "DIV", role: "separator" })).toBeNull(); // resize divider
    expect(shortcutAction({ key: " " }, { tag: "BUTTON" })).toBeNull(); // Space presses the button itself
    expect(shortcutAction({ key: "ArrowRight" }, { tag: "BUTTON" })).toBe("next"); // arrows still step
  });
});

const response = (over: Partial<TraceResponse> = {}): TraceResponse => ({
  trace_id: "abcdef1234567890",
  steps: Array.from({ length: 3 }, (_, i) => ({
    step: i, line: 5, file: "main.cpp", stdout_so_far: "", stderr_so_far: "", locals: {}, structures: {}, views: {}, events: [],
  })),
  truncated: false,
  command: "g++ …",
  ...over,
});

describe("export", () => {
  it("wraps request + full response in a versioned envelope", () => {
    const req = { language: "cpp", std: "c++17", source: "int main(){}", stdin: "", structures: [], views: [], watch: [], limits: { time_ms: 2000, memory_mb: 256, max_steps: 5000 } } as const;
    const now = new Date("2026-12-12T10:20:30Z");
    const out = buildExport({ ...req, structures: [], views: [], watch: [] }, response(), now);
    expect(out.format).toBe("tracelab-trace");
    expect(out.version).toBe(1);
    expect(out.exported_at).toBe("2026-12-12T10:20:30.000Z");
    expect(out.response.steps).toHaveLength(3);
    expect(JSON.parse(JSON.stringify(out))).toEqual(out); // plain JSON, nothing lost
    expect(exportFileName(response(), now)).toBe("tracelab-2026-12-12-10-20-30-abcdef12.json");
  });
});

describe("errors", () => {
  it("splits compile diagnostics into linkable rows and marks every line", () => {
    const err = { phase: "compile" as const, line: 4, message: "line 4: expected ';' before 'return'\nline 9: 'x' was not declared in this scope" };
    expect(errorRows(err)).toEqual([
      { line: 4, text: "expected ';' before 'return'" },
      { line: 9, text: "'x' was not declared in this scope" },
    ]);
    expect(errorLines(err)).toEqual([4, 9]);
  });

  it("a runtime error links its single line", () => {
    const err = { phase: "run" as const, line: 7, message: "Runtime error: SIGSEGV — segmentation fault (invalid memory access) at line 7." };
    expect(errorRows(err)).toEqual([{ line: 7, text: err.message }]);
    expect(errorLines(err)).toEqual([7]);
    expect(errorLines(null)).toEqual([]);
  });

  it("truncation notice: plain words for max steps; no duplicate for a timeout", () => {
    const t = response({ truncated: true, truncation_reason: "max_steps" });
    expect(truncationNotice(t, 5000)).toMatch(/5,000-step limit.*first 3 steps.*Raise max steps/);
    const tle = response({ truncated: true, truncation_reason: "timeout", error: { phase: "run", message: "Time limit exceeded" } });
    expect(truncationNotice(tle, 5000)).toBeNull();
    expect(truncationNotice(response(), 5000)).toBeNull();
  });
});
