"use client";

import { create } from "zustand";

import { THEME_KEY } from "./theme-boot";

export type Theme = "dark" | "light";

function apply(theme: Theme) {
  document.documentElement.classList.toggle("dark", theme === "dark");
}

interface ThemeState {
  theme: Theme;
  /** read what the boot script applied (call once on mount) */
  sync: () => void;
  setTheme: (t: Theme) => void;
  toggle: () => void;
}

export const useTheme = create<ThemeState>((set, get) => ({
  theme: "dark",
  sync: () => set({ theme: document.documentElement.classList.contains("dark") ? "dark" : "light" }),
  setTheme: (theme) => {
    apply(theme);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      /* storage unavailable: theme still applies for this visit */
    }
    set({ theme });
  },
  toggle: () => get().setTheme(get().theme === "dark" ? "light" : "dark"),
}));
