import type { Config } from "tailwindcss";

/**
 * Monochrome zinc base + ONE accent (violet). Every colour is a CSS variable
 * (see app/globals.css) so the light theme in Phase 5 only swaps variables.
 */
const config: Config = {
  darkMode: ["class"],
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: "hsl(var(--bg))",
        panel: "hsl(var(--panel))",
        raised: "hsl(var(--raised))",
        border: "hsl(var(--border))",
        fg: "hsl(var(--fg))",
        muted: "hsl(var(--muted))",
        subtle: "hsl(var(--subtle))",
        accent: {
          DEFAULT: "hsl(var(--accent))",
          fg: "hsl(var(--accent-fg))",
          soft: "hsl(var(--accent) / 0.14)",
        },
        hit: "hsl(var(--hit))",
        danger: "hsl(var(--danger))",
      },
      fontFamily: {
        sans: ["var(--font-inter)", "ui-sans-serif", "system-ui"],
        mono: ["var(--font-mono)", "ui-monospace", "monospace"],
      },
      borderRadius: { md: "6px" },
    },
  },
  plugins: [],
};

export default config;
