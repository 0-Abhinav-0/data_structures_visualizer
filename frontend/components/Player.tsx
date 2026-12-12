"use client";

import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { useEffect } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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

  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => useTraceLab.getState().next(), speedMs);
    return () => clearInterval(id);
  }, [playing, speedMs]);

  const line = enabled ? trace!.steps[step]?.line : undefined;

  return (
    <footer className="sticky bottom-0 z-10 flex h-14 shrink-0 items-center gap-2 border-t border-border bg-bg px-3 sm:gap-3 sm:px-4">
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="icon" onClick={prev} disabled={!enabled || step === 0} aria-label="Previous step">
          <ChevronLeft className="!size-4" />
        </Button>
        <Button
          variant="secondary"
          size="icon"
          onClick={() => setPlaying(!playing)}
          disabled={!enabled}
          aria-label={playing ? "Pause" : "Play"}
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
        >
          <ChevronRight className="!size-4" />
        </Button>
      </div>

      <div className="w-36 shrink-0 font-mono text-[12px] tabular-nums text-muted">
        {enabled ? (
          <>
            Step <span className="text-fg">{step + 1}</span> / {total}
            {line ? <span className="ml-2 text-subtle">L{line}</span> : null}
          </>
        ) : (
          "Step – / –"
        )}
      </div>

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
    </footer>
  );
}
