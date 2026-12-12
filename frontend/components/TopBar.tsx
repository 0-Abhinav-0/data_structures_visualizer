"use client";

import { Download, Loader2, Moon, Pencil, Play, Sun } from "lucide-react";
import { useEffect } from "react";

import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EXAMPLES } from "@/lib/examples.generated";
import { downloadExport } from "@/lib/export";
import { useTraceLab } from "@/lib/store";
import { useTheme } from "@/lib/theme";

export function TopBar() {
  const exampleId = useTraceLab((s) => s.exampleId);
  const loadExample = useTraceLab((s) => s.loadExample);
  const std = useTraceLab((s) => s.std);
  const setStd = useTraceLab((s) => s.setStd);
  const status = useTraceLab((s) => s.status);
  const trace = useTraceLab((s) => s.trace);
  const run = useTraceLab((s) => s.run);
  const edit = useTraceLab((s) => s.edit);
  const buildRequest = useTraceLab((s) => s.buildRequest);
  const theme = useTheme((s) => s.theme);
  const toggleTheme = useTheme((s) => s.toggle);
  const syncTheme = useTheme((s) => s.sync);

  // pick up the theme the boot script applied before hydration
  useEffect(() => syncTheme(), [syncTheme]);

  const running = status === "running";
  const replaying = Boolean(trace?.steps.length);
  const nextTheme = theme === "dark" ? "light" : "dark";

  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-3 sm:px-4">
      <div className="mr-1 flex items-center gap-2 sm:mr-2">
        <span className="h-2.5 w-2.5 rounded-[3px] bg-accent" aria-hidden />
        <span className="text-[14px] font-semibold tracking-tight">TraceLab</span>
      </div>

      <Select
        value={exampleId ?? ""}
        onValueChange={(id) => {
          const ex = EXAMPLES.find((e) => e.id === id);
          if (ex) loadExample(ex);
        }}
        disabled={running}
      >
        <SelectTrigger className="hidden w-60 sm:flex" aria-label="Load example">
          <SelectValue placeholder="Examples" />
        </SelectTrigger>
        <SelectContent>
          {EXAMPLES.map((ex) => (
            <SelectItem key={ex.id} value={ex.id}>
              {ex.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
        <Select value="cpp" disabled>
          <SelectTrigger className="hidden w-20 sm:flex" aria-label="Language">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="cpp">C++</SelectItem>
          </SelectContent>
        </Select>
        <Select value={std} onValueChange={(v) => setStd(v as "c++17" | "c++20")} disabled={running || replaying}>
          <SelectTrigger className="w-[5.25rem] sm:w-24" aria-label="C++ standard">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="c++17">C++17</SelectItem>
            <SelectItem value="c++20">C++20</SelectItem>
          </SelectContent>
        </Select>

        {replaying && trace && (
          <Button
            variant="ghost"
            className="hidden sm:inline-flex"
            onClick={() => downloadExport(buildRequest(), trace)}
            title="Download this trace (request + every step) as JSON"
            aria-label="Export trace as JSON"
          >
            <Download />
            Export
          </Button>
        )}
        {replaying && (
          <Button variant="ghost" onClick={edit} title="Leave replay and edit the code" aria-label="Edit">
            <Pencil />
            <span className="hidden sm:inline">Edit</span>
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon"
          onClick={toggleTheme}
          title={`Switch to ${nextTheme} theme`}
          aria-label={`Switch to ${nextTheme} theme`}
        >
          {theme === "dark" ? <Sun /> : <Moon />}
        </Button>
        <Button variant="primary" onClick={() => void run()} disabled={running} className="min-w-[80px] sm:min-w-[84px]">
          {running ? <Loader2 className="animate-spin" /> : <Play />}
          {running ? "Tracing" : replaying ? "Re-run" : "Run"}
        </Button>
      </div>
    </header>
  );
}
