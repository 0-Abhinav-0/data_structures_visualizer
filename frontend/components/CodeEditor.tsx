"use client";

import Editor, { type BeforeMount, type OnMount } from "@monaco-editor/react";
import { Lock } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { useTraceLab } from "@/lib/store";
import { errorLines } from "@/lib/errors";
import { useTheme } from "@/lib/theme";
import { collectFrameNames, returnAtStep, shortValue, waitingLines } from "@/lib/views";

const FONT_KEY = "tracelab.editorFontSize";
const DEFAULT_FONT = 13;
const MIN_FONT = 10;
const MAX_FONT = 22;

type MonacoEditor = Parameters<OnMount>[0];
type Monaco = Parameters<OnMount>[1];

const defineTheme: BeforeMount = (monaco) => {
  monaco.editor.defineTheme("tracelab-dark", {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "comment", foreground: "71717a", fontStyle: "italic" },
      { token: "keyword", foreground: "c4b5fd" },
      { token: "number", foreground: "e4e4e7" },
      { token: "string", foreground: "a1a1aa" },
      { token: "type", foreground: "d4d4d8" },
    ],
    colors: {
      "editor.background": "#09090b",
      "editor.foreground": "#e4e4e7",
      "editorLineNumber.foreground": "#52525b",
      "editorLineNumber.activeForeground": "#a1a1aa",
      "editor.selectionBackground": "#8b5cf633",
      "editor.inactiveSelectionBackground": "#8b5cf61f",
      "editorCursor.foreground": "#a78bfa",
      "editor.lineHighlightBackground": "#00000000",
      "editor.lineHighlightBorder": "#00000000",
      "editorIndentGuide.background1": "#1f1f23",
      "editorGutter.background": "#09090b",
      "editorWidget.background": "#111113",
      "editorWidget.border": "#27272a",
      "scrollbarSlider.background": "#27272a88",
      "scrollbarSlider.hoverBackground": "#3f3f46aa",
      // monochrome brackets (Monaco colours them per nesting level by default)
      "editorBracketHighlight.foreground1": "#a1a1aa",
      "editorBracketHighlight.foreground2": "#a1a1aa",
      "editorBracketHighlight.foreground3": "#a1a1aa",
      "editorBracketHighlight.foreground4": "#a1a1aa",
      "editorBracketHighlight.foreground5": "#a1a1aa",
      "editorBracketHighlight.foreground6": "#a1a1aa",
      "editorBracketMatch.background": "#8b5cf622",
      "editorBracketMatch.border": "#8b5cf666",
    },
  });
  monaco.editor.defineTheme("tracelab-light", {
    base: "vs",
    inherit: true,
    rules: [
      { token: "comment", foreground: "71717a", fontStyle: "italic" },
      { token: "keyword", foreground: "6d28d9" },
      { token: "number", foreground: "18181b" },
      { token: "string", foreground: "52525b" },
      { token: "type", foreground: "27272a" },
    ],
    colors: {
      "editor.background": "#ffffff",
      "editor.foreground": "#18181b",
      "editorLineNumber.foreground": "#a1a1aa",
      "editorLineNumber.activeForeground": "#52525b",
      "editor.selectionBackground": "#7c3aed2e",
      "editor.inactiveSelectionBackground": "#7c3aed1a",
      "editorCursor.foreground": "#7c3aed",
      "editor.lineHighlightBackground": "#00000000",
      "editor.lineHighlightBorder": "#00000000",
      "editorIndentGuide.background1": "#e4e4e7",
      "editorGutter.background": "#ffffff",
      "editorWidget.background": "#f4f4f5",
      "editorWidget.border": "#e4e4e7",
      "scrollbarSlider.background": "#d4d4d888",
      "scrollbarSlider.hoverBackground": "#a1a1aaaa",
      "editorBracketHighlight.foreground1": "#52525b",
      "editorBracketHighlight.foreground2": "#52525b",
      "editorBracketHighlight.foreground3": "#52525b",
      "editorBracketHighlight.foreground4": "#52525b",
      "editorBracketHighlight.foreground5": "#52525b",
      "editorBracketHighlight.foreground6": "#52525b",
      "editorBracketMatch.background": "#7c3aed1a",
      "editorBracketMatch.border": "#7c3aed55",
    },
  });
};

export function CodeEditor() {
  const source = useTraceLab((s) => s.source);
  const setSource = useTraceLab((s) => s.setSource);
  const trace = useTraceLab((s) => s.trace);
  const step = useTraceLab((s) => s.step);
  const error = useTraceLab((s) => s.error);
  const status = useTraceLab((s) => s.status);

  const editorRef = useRef<MonacoEditor | null>(null);
  const monacoRef = useRef<Monaco | null>(null);
  const decoRef = useRef<ReturnType<MonacoEditor["createDecorationsCollection"]> | null>(null);

  const playing = useTraceLab((s) => s.playing);
  const hoverLine = useTraceLab((s) => s.hoverLine);
  const theme = useTheme((s) => s.theme);
  const focusLine = useTraceLab((s) => s.focusLine);
  const [fontSize, setFontSize] = useState(DEFAULT_FONT);
  const [mounted, setMounted] = useState(false);

  const replaying = Boolean(trace && trace.steps.length);
  const locked = replaying || status === "running";
  // `next`: the line about to run. `ran`: the line whose effects the picture shows now.
  const current = replaying ? trace!.steps[step] : undefined;
  const previous = replaying && step > 0 ? trace!.steps[step - 1] : undefined;
  const next = current?.line;
  const ran = previous?.line;
  const lastStep = replaying ? trace!.steps.length - 1 : -1;
  // compile errors mark every reported line; runtime errors mark the crash line at the last step
  const errorLineList = useMemo(() => errorLines(error), [error]);
  const showErrors = !replaying || step === lastStep;
  const errorLine = showErrors ? errorLineList[0] : undefined;
  const frameNames = useMemo(() => (trace?.steps.length ? collectFrameNames(trace.steps) : new Map<number, string>()), [trace]);

  useEffect(() => {
    try {
      const saved = Number(localStorage.getItem(FONT_KEY));
      if (saved >= MIN_FONT && saved <= MAX_FONT) setFontSize(saved);
    } catch {
      /* storage unavailable: keep default */
    }
  }, []);

  const changeFont = (delta: number) => {
    setFontSize((f) => {
      const n = Math.max(MIN_FONT, Math.min(MAX_FONT, f + delta));
      try {
        localStorage.setItem(FONT_KEY, String(n));
      } catch {
        /* ignore */
      }
      return n;
    });
  };

  const onMount: OnMount = (editor, monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;
    decoRef.current = editor.createDecorationsCollection();
    setMounted(true);
  };

  // "ran" + "next" markers + auto-scroll
  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    const model = editor?.getModel();
    if (!editor || !monaco || !model || !decoRef.current) return;
    const decos: NonNullable<Parameters<MonacoEditor["createDecorationsCollection"]>[0]> = [];
    const tag = (line: number, content: string, cls: string) => {
      const end = model.getLineMaxColumn(line);
      // an empty range is hidden by Monaco unless showIfCollapsed is set
      decos.push({
        range: new monaco.Range(line, end, line, end),
        options: { showIfCollapsed: true, after: { content, inlineClassName: cls } },
      });
    };
    const valid = (l?: number) => l !== undefined && l >= 1 && l <= model.getLineCount();
    if (valid(ran) && ran === next) {
      decos.push({
        range: new monaco.Range(ran!, 1, ran!, 1),
        options: { isWholeLine: true, className: "tl-line-ran tl-line-next", glyphMarginClassName: "tl-glyph-ran" },
      });
      tag(ran!, "   ◀ ran · runs next", "tl-tag-ran");
    } else {
      if (valid(ran)) {
        decos.push({
          range: new monaco.Range(ran!, 1, ran!, 1),
          options: { isWholeLine: true, className: "tl-line-ran", glyphMarginClassName: "tl-glyph-ran" },
        });
        tag(ran!, "   ◀ ran", "tl-tag-ran");
      }
      if (valid(next)) {
        decos.push({
          range: new monaco.Range(next!, 1, next!, 1),
          options: { isWholeLine: true, className: "tl-line-next", glyphMarginClassName: "tl-glyph-next" },
        });
        // a call just returned into this line: the value "lands" here
        const ret = current ? returnAtStep(current, frameNames, previous) : null;
        tag(next!, ret ? `   next · got ${shortValue(ret.value, 24)} from ${ret.fn}` : "   next", ret ? "tl-tag-ret" : "tl-tag-next");
      }
    }
    // callers waiting for a call to return (call stack view)
    if (current?.views.call_stack) {
      for (const [line, calls] of waitingLines(current)) {
        if (!valid(line) || line === next || line === ran) continue;
        decos.push({
          range: new monaco.Range(line, 1, line, 1),
          options: {
            isWholeLine: true,
            className: "tl-line-caller",
            glyphMarginClassName: "tl-glyph-caller",
            glyphMarginHoverMessage: { value: `waiting here for a call to return: ${calls.join(", ")}` },
          },
        });
      }
    }
    if (valid(hoverLine ?? undefined)) {
      decos.push({ range: new monaco.Range(hoverLine!, 1, hoverLine!, 1), options: { isWholeLine: true, className: "tl-line-hover" } });
    }
    if (showErrors) {
      for (const l of errorLineList) {
        if (!valid(l)) continue;
        decos.push({
          range: new monaco.Range(l, 1, l, 1),
          options: { isWholeLine: true, className: "tl-line-error", glyphMarginClassName: "tl-glyph-error" },
        });
      }
    }
    decoRef.current.set(decos);
    const target = next ?? errorLine;
    // jump instantly while playing so the marker never trails the picture
    if (valid(target)) editor.revealLineInCenterIfOutsideViewport(target!, playing ? 1 : 0);
  }, [current, previous, ran, next, errorLine, errorLineList, showErrors, playing, mounted, hoverLine, frameNames]);

  // a call stack card asked to show its line
  useEffect(() => {
    const editor = editorRef.current;
    const model = editor?.getModel();
    if (!editor || !model || !focusLine) return;
    if (focusLine.line >= 1 && focusLine.line <= model.getLineCount()) editor.revealLineInCenter(focusLine.line, 0);
  }, [focusLine]);

  return (
    <div className="flex h-full min-h-[240px] flex-col overflow-hidden rounded-md border border-border bg-[hsl(var(--editor))]">
      {/* header strip: never sits on top of code */}
      <div className="flex h-8 shrink-0 items-center gap-1.5 border-b border-border bg-panel px-2.5">
        <span className="font-mono text-[11.5px] text-muted">main.cpp</span>
        <span className="ml-auto" />
        {locked && (
          <span className="flex items-center gap-1 rounded-md border border-border bg-bg px-1.5 py-0.5 text-[11px] text-muted">
            <Lock className="h-3 w-3" />
            {status === "running" ? "tracing" : "read-only"}
          </span>
        )}
        <div className="flex items-center rounded-md border border-border bg-bg text-[11px] text-muted">
          <button
            className="px-1.5 py-0.5 hover:text-fg disabled:opacity-40"
            onClick={() => changeFont(-1)}
            disabled={fontSize <= MIN_FONT}
            aria-label="Smaller code text"
            title="Smaller code text"
          >
            A−
          </button>
          <span className="w-6 text-center font-mono tabular-nums">{fontSize}</span>
          <button
            className="px-1.5 py-0.5 hover:text-fg disabled:opacity-40"
            onClick={() => changeFont(1)}
            disabled={fontSize >= MAX_FONT}
            aria-label="Larger code text"
            title="Larger code text"
          >
            A+
          </button>
        </div>
      </div>
      <div className="min-h-0 flex-1">
        <Editor
          height="100%"
          language="cpp"
          theme={theme === "light" ? "tracelab-light" : "tracelab-dark"}
          value={source}
          onChange={(v) => !locked && setSource(v ?? "")}
          beforeMount={defineTheme}
          onMount={onMount}
          loading={<div className="p-4 font-mono text-[12px] text-subtle">loading editor…</div>}
          options={{
            readOnly: locked,
            domReadOnly: locked,
            minimap: { enabled: false },
            fontFamily: "var(--font-mono), ui-monospace, monospace",
            fontSize,
            lineHeight: Math.round(fontSize * 1.55),
            glyphMargin: true,
            lineNumbersMinChars: 3,
            lineDecorationsWidth: 6,
            scrollBeyondLastLine: false,
            renderLineHighlight: "none",
            padding: { top: 12, bottom: 12 },
            automaticLayout: true,
            tabSize: 4,
            smoothScrolling: true,
            overviewRulerLanes: 0,
            hideCursorInOverviewRuler: true,
            scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
            fixedOverflowWidgets: true,
            // one accent colour only: no rainbow brackets
            bracketPairColorization: { enabled: false },
            guides: { bracketPairs: false, indentation: true },
          }}
        />
      </div>
    </div>
  );
}
