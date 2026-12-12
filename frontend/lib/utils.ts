import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Compact, stable text for any traced value (used in cells, chips, variables). */
export function formatValue(v: unknown, max = 48): string {
  let s: string;
  if (v === null || v === undefined) s = "null";
  else if (typeof v === "string") s = JSON.stringify(v);
  else if (typeof v === "number" || typeof v === "boolean") s = String(v);
  else {
    try {
      s = JSON.stringify(v);
    } catch {
      s = String(v);
    }
  }
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

/** A cell shows chars bare ('a' not "a"). */
export function formatCell(v: unknown): string {
  if (typeof v === "string") return v.length === 1 ? v : JSON.stringify(v);
  return formatValue(v, 64);
}

export function uid(): string {
  return Math.random().toString(36).slice(2, 10);
}
