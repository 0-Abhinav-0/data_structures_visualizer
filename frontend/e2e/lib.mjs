// Shared helpers for the TraceLab browser end-to-end suites.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].filter(Boolean);

export const config = {
  ui: process.env.TRACELAB_UI_URL ?? "http://127.0.0.1:3000",
  api: process.env.TRACELAB_API_URL ?? "http://127.0.0.1:8000",
  chrome: CHROME_CANDIDATES.find((p) => existsSync(p)),
  out: join(here, "out"),
};
mkdirSync(config.out, { recursive: true });

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const shotPath = (name) => join(config.out, `${name}.png`);

// The UI's own example list (generated from /examples), so suites test what users see.
const gen = readFileSync(join(here, "..", "lib", "examples.generated.ts"), "utf8");
export const EXAMPLES = JSON.parse(gen.slice(gen.indexOf("= [") + 2, gen.lastIndexOf("] as Example[]") + 1));
export const example = (id) => {
  const ex = EXAMPLES.find((e) => e.id === id);
  if (!ex) throw new Error(`unknown example ${id}`);
  return ex;
};

/** The same request the UI sends for an example, straight to the API (to find interesting steps). */
export async function apiTrace(ex) {
  const res = await fetch(`${config.api}/api/trace`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      language: "cpp",
      std: ex.std,
      source: ex.source,
      stdin: ex.stdin,
      structures: ex.structures.map((s, i) => ({ ...s, primary: s.primary ?? (i === 0 || undefined) })),
      views: ex.views.map((v) => (v.type === "call_stack" ? { ...v, max_depth: v.max_depth ?? 20 } : v)),
      watch: ex.watch,
      limits: ex.limits ?? undefined,
    }),
  });
  return res.json();
}

export const ev = (step, kind, name) => step.events.filter((e) => e.kind === kind && (!name || e.name === name));
export const stepWhere = (trace, pred) => trace.steps.findIndex(pred);

/** A fresh, isolated browser profile per suite. */
export async function openPage(browser, { width = 1527, height = 900 } = {}) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width, height });
  const problems = [];
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    // the T6 example is *meant* to return 422; anything else is a problem
    if (m.type() === "error" && !/status of 422/.test(m.text())) problems.push(`console: ${m.text()}`);
  });
  await page.goto(config.ui, { waitUntil: "networkidle0" });
  await page.waitForSelector(".monaco-editor .view-lines", { timeout: 30000 });
  return { page, context, problems };
}

/** Player state from the footer's data attributes. */
export const stepInfo = (page) =>
  page.evaluate(() => {
    const f = document.querySelector("footer");
    return { step: Number(f.dataset.step), total: Number(f.dataset.total), line: Number(f.dataset.line) || null };
  });

export async function clickByText(page, ...labels) {
  const ok = await page.evaluate((labels) => {
    const b = [...document.querySelectorAll("button")].find(
      (x) => labels.includes(x.textContent.trim()) || labels.includes(x.getAttribute("aria-label")),
    );
    if (!b || b.disabled) return false;
    b.click();
    return true;
  }, labels);
  if (!ok) throw new Error(`button not clickable: ${labels.join(" / ")}`);
}

export async function waitForTrace(page) {
  await page.waitForFunction(() => Number(document.querySelector("footer")?.dataset.total) > 0, { timeout: 90000 });
}

/**
 * Load an example from the menu and VERIFY it loaded before running. Under
 * load a click could land before the menu rendered, leaving the previous
 * example in place, and its trace would then be tested (learn.txt #71).
 */
export async function loadExample(page, ex, { run = true } = {}) {
  if (await page.$('button[aria-label="Edit"]')) await page.click('button[aria-label="Edit"]');
  const loaded = () =>
    page.evaluate((label) => document.querySelector('[aria-label="Load example"]')?.textContent.trim().startsWith(label), ex.label);
  for (let attempt = 0; attempt < 3 && !(await loaded()); attempt++) {
    await page.click('[aria-label="Load example"]');
    await page.waitForSelector('[role="option"]', { timeout: 10000 });
    await page.evaluate((label) => [...document.querySelectorAll('[role="option"]')].find((o) => o.textContent.trim().startsWith(label))?.click(), ex.label);
    await sleep(300);
  }
  if (!(await loaded())) throw new Error(`example "${ex.label}" did not load`);
  if (run) {
    await clickByText(page, "Run", "Re-run");
    await waitForTrace(page);
  }
}

/**
 * Move the timeline to step index n and WAIT until the player reports it
 * (a fixed sleep was flaky under load, learn.txt #70). Then give animations
 * a moment to settle.
 */
export async function gotoStep(page, n) {
  await page.waitForFunction((n) => Number(document.querySelector("footer")?.dataset.total) > n, { timeout: 30000 }, n);
  await page.evaluate((n) => {
    const r = document.querySelector('footer input[type="range"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(r, String(n));
    r.dispatchEvent(new Event("input", { bubbles: true }));
    r.dispatchEvent(new Event("change", { bubbles: true }));
  }, n);
  await page.waitForFunction((n) => Number(document.querySelector("footer")?.dataset.step) === n + 1, { timeout: 10000 }, n);
  await sleep(350);
}

/** A visualization panel by its own header title (scoped: never an outer section). */
export const panelHandle = (page, title) =>
  page.evaluateHandle(
    (title) => [...document.querySelectorAll("section")].find((s) => s.querySelector(":scope > header h3")?.textContent.trim() === title) ?? null,
    title,
  );
export async function inPanel(page, title, fn) {
  const el = await panelHandle(page, title);
  if (!(await el.evaluate((x) => Boolean(x)))) return { missing: true };
  return el.evaluate(fn);
}
export async function shootPanel(page, title, name) {
  const el = (await panelHandle(page, title)).asElement();
  if (el) await el.screenshot({ path: shotPath(name) });
}

/** Monaco's own decoration model: works for lines scrolled out of view too. */
export const decoLines = (page, cls) =>
  page.evaluate((cls) => {
    const m = window.monaco?.editor.getModels()[0];
    return m ? m.getAllDecorations().filter((d) => (d.options.className ?? "").split(" ").includes(cls)).map((d) => d.range.startLineNumber) : null;
  }, cls);
export const tagTexts = (page, cls) =>
  page.evaluate((cls) => {
    const m = window.monaco?.editor.getModels()[0];
    return m ? m.getAllDecorations().filter((d) => d.options.after?.inlineClassName === cls).map((d) => d.options.after.content.trim()) : null;
  }, cls);

/** Line number of the first on-screen element with this decoration class. */
export const renderedLineOf = (page, cls) =>
  page.evaluate((cls) => {
    const hl = document.querySelector(cls);
    if (!hl) return null;
    const r = hl.getBoundingClientRect();
    const n = [...document.querySelectorAll(".margin-view-overlays .line-numbers")].find((x) => Math.abs(x.getBoundingClientRect().top - r.top) < 3);
    return n ? Number(n.textContent) : null;
  }, cls);

export function reporter(suite) {
  const results = [];
  const check = (label, ok, detail = "") => {
    results.push({ suite, label, ok: Boolean(ok), detail });
    console.log(`  ${ok ? "PASS" : "FAIL"}  ${label}${detail ? `  — ${String(detail).slice(0, 160)}` : ""}`);
  };
  return { check, results };
}
