"use client";

import { ChevronLeft, ChevronRight, Keyboard, Pause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { describeTarget, shortcutAction, SHORTCUTS } from "@/lib/shortcuts";
import { useTraceLab } from "@/lib/store";

const SPEEDS = [
  { ms: 1000, label: "1 s / step" },
  { ms: 500, label: "0.5 s / step" },
  { ms: 250, label: "0.25 s / step" },
  { ms: 100, label: "0.1 s / step" },
];

const REASON: Record<string, string> = {
  max_steps: "max steps reached",
  timeout: "time limit",
  trace_budget: "trace budget",
};

/** Global player shortcuts; ignored while typing, in the editor, or with modifiers. */
function usePlayerShortcuts(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      const action = shortcutAction(e, describeTarget(e.target as Element | null));
      if (!action) return;
      e.preventDefault();
      const s = useTraceLab.getState();
      const last = (s.trace?.steps.length ?? 1) - 1;
      switch (action) {
        case "next":
          s.setPlaying(false);
          s.next();
          break;
        case "prev":
          s.prev();
          break;
        case "next10":
          s.setPlaying(false);
          s.setStep(s.step + 10);
          break;
        case "prev10":
          s.setPlaying(false);
          s.setStep(s.step - 10);
          break;
        case "toggle":
          s.setPlaying(!s.playing);
          break;
        case "first":
          s.setPlaying(false);
          s.setStep(0);
          break;
        case "last":
          s.setPlaying(false);
          s.setStep(last);
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);
}

/** "Step [ 4 ] / 15": type a number and press Enter to jump. */
function StepJump({ step, total, enabled }: { step: number; total: number; enabled: boolean }) {
  const setStep = useTraceLab((s) => s.setStep);
  const setPlaying = useTraceLab((s) => s.setPlaying);
  const [draft, setDraft] = useState<string | null>(null);
  // Escape blurs the field; blur must not commit the draft it just discarded
  // (the state update from setDraft(null) isn't visible yet inside onBlur).
  const cancelled = useRef(false);
  const shown = draft ?? (enabled ? String(step + 1) : "–");

  const commit = () => {
    if (cancelled.current) {
      cancelled.current = false;
      setDraft(null);
      return;
    }
    if (draft === null) return;
    const n = Number(draft);
    if (Number.isFinite(n) && n >= 1) {
      setPlaying(false);
      setStep(Math.round(n) - 1);
    }
    setDraft(null);
  };

  return (
    <label className="flex shrink-0 items-center gap-1.5 font-mono text-[12px] tabular-nums text-muted">
      <span className="hidden sm:inline">Step</span>
      <input
        type="text"
        inputMode="numeric"
        value={shown}
        disabled={!enabled}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setDraft(e.target.value.replace(/[^\d]/g, "").slice(0, 6))}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            commit();
            (e.target as HTMLInputElement).blur();
          } else if (e.key === "Escape") {
            cancelled.current = true;
            setDraft(null);
            (e.target as HTMLInputElement).blur();
          }
        }}
        onBlur={commit}
        aria-label={`Jump to step (1 to ${total || 1})`}
        title="Type a step number and press Enter"
        className="h-7 w-[3.75rem] rounded-md border border-border bg-bg px-1.5 text-center text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-50"
      />
      <span>/ {enabled ? total : "–"}</span>
    </label>
  );
}

function ShortcutHelp() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative hidden md:block">
      <Button
        variant="ghost"
        size="icon"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label="Keyboard shortcuts"
        title="Keyboard shortcuts"
      >
        <Keyboard className="!size-4" />
      </Button>
      {open && (
        <div
          role="dialog"
          aria-label="Keyboard shortcuts"
          className="absolute bottom-full right-0 mb-2 w-64 rounded-md border border-border bg-panel p-3 shadow-sm"
        >
          <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-muted">Keyboard</p>
          <dl className="space-y-1.5">
            {SHORTCUTS.map((s) => (
              <div key={s.keys} className="flex items-baseline justify-between gap-3 text-[12px]">
                <dt className="font-mono text-fg">{s.keys}</dt>
                <dd className="text-right text-muted">{s.action}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-[11px] text-subtle">Not active while typing or in the code editor.</p>
        </div>
      )}
    </div>
  );
}

export function Player() {
  const trace = useTraceLab((s) => s.trace);
  const step = useTraceLab((s) => s.step);
  const playing = useTraceLab((s) => s.playing);
  const speedMs = useTraceLab((s) => s.speedMs);
  const next = useTraceLab((s) => s.next);
  const prev = useTraceLab((s) => s.prev);
  const setStep = useTraceLab((s) => s.setStep);
  const setPlaying = useTraceLab((s) => s.setPlaying);

  const total = trace?.steps.length ?? 0;
  const enabled = total > 0;
  usePlayerShortcuts(enabled);

  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => useTraceLab.getState().next(), speedMs);
    return () => clearInterval(id);
  }, [playing, speedMs]);

  const line = enabled ? trace!.steps[step]?.line : undefined;

  return (
    <footer
      className="sticky bottom-0 z-10 flex h-14 shrink-0 items-center gap-2 border-t border-border bg-bg px-3 sm:gap-3 sm:px-4"
      data-step={enabled ? step + 1 : 0}
      data-total={total}
      data-line={line ?? ""}
    >
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="icon" onClick={prev} disabled={!enabled || step === 0} aria-label="Previous step" title="Previous step (←)">
          <ChevronLeft className="!size-4" />
        </Button>
        <Button
          variant="secondary"
          size="icon"
          onClick={() => setPlaying(!playing)}
          disabled={!enabled}
          aria-label={playing ? "Pause" : "Play"}
          title={playing ? "Pause (Space)" : "Play (Space)"}
        >
          {playing ? <Pause /> : <Play />}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => {
            setPlaying(false);
            next();
          }}
          disabled={!enabled || step >= total - 1}
          aria-label="Next step"
          title="Next step (→)"
        >
          <ChevronRight className="!size-4" />
        </Button>
      </div>

      <StepJump step={step} total={total} enabled={enabled} />
      {line ? <span className="hidden shrink-0 font-mono text-[12px] text-subtle sm:inline">L{line}</span> : null}

      <input
        type="range"
        className="tl-range min-w-0 flex-1"
        min={0}
        max={Math.max(0, total - 1)}
        value={enabled ? step : 0}
        onChange={(e) => {
          setPlaying(false);
          setStep(Number(e.target.value));
        }}
        disabled={!enabled}
        aria-label="Timeline"
      />

      {trace?.truncated && (
        <Badge variant="danger" className="hidden md:inline-flex" title="The trace stops before the program finished">
          truncated: {REASON[trace.truncation_reason ?? ""] ?? "limit"}
        </Badge>
      )}

      <Select value={String(speedMs)} onValueChange={(v) => useTraceLab.setState({ speedMs: Number(v) })}>
        <SelectTrigger className="hidden w-32 sm:flex" aria-label="Playback speed">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {SPEEDS.map((s) => (
            <SelectItem key={s.ms} value={String(s.ms)}>
              {s.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <ShortcutHelp />
    </footer>
  );
}
